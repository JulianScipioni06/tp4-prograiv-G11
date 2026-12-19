# Diseño: F10 — DataLoaders por request (N+1)

## Resumen
Crear/ajustar `src/graphql/loaders.ts` para exponer loaders instanciados por request y usarlos desde el contexto en los resolvers de relaciones. El objetivo es batching por request para `Pedido.mesa`, `Mesa.pedidos` y productos por id, manteniendo SQL parametrizado, aislamiento de caché por request y errores internos normalizados por `formatError`.

## Contrato SDL relevante (ya existente, sin cambios)
```graphql
type Mesa {
  id: ID!
  numero: Int!
  pedidos(estado: EstadoPedido, paginacion: PaginacionInput): [Pedido!]!
}

type Pedido {
  id: ID!
  mesa: Mesa
  estado: EstadoPedido!
  items: [ItemPedido!]!
  total: Int!
  creadoEn: String!
}

type ItemPedido {
  producto: Producto!
  cantidad: Int!
  subtotal: Int!
}

type Query {
  producto(id: ID!): Producto
  # ...otras queries
}
```

No se modifica el SDL ni se ejecuta `npm run codegen`.

## Componentes y responsabilidades

### 1. `src/graphql/loaders.ts`
Responsabilidad: construir loaders DataLoader por request. No exponer caché global.

- `productosPorId: DataLoader<number, ProductoGql | null>`
  - Recibe IDs numéricos.
  - Normaliza/filtra IDs válidos (`entero > 0`).
  - Consulta en lote: `SELECT ... FROM productos WHERE id = ANY($1::int[])`.
  - Devuelve resultados en el mismo orden de keys; ID inexistente => `null`.
  - Mapea fila DB al shape GraphQL de producto (incluye `variedad` y `precio` con `calcularPrecio()`), reutilizando lógica existente.

- `mesasPorId: DataLoader<number, MesaGql | null>`
  - Consulta en lote: `SELECT id, numero FROM mesas WHERE id = ANY($1::int[])`.
  - Devuelve `null` para IDs inexistentes.
  - Reutiliza forma existente.

- `pedidosPorMesa: DataLoader<PedidosPorMesaKey, PedidoGql[]>` (nuevo)
  - Key serializable y estable: `{ mesaId: number; estado: EstadoPedido | null; first: number; offset: number }` (estado/paginación ya normalizados por el resolver).
  - La función batch recibe keys del mismo request; agrupa por firma de filtros (`estado`, `first`, `offset`) para ejecutar una consulta SQL parametrizada por grupo: `WHERE mesa_id/mesa IN (...) AND ...` según modelo real.
  - El resultado se reorganiza en un `Map` por `mesaId` y se devuelve en el mismo orden de keys; mesa sin pedidos => `[]`.
  - No mezcla resultados entre filtros/paginaciones distintos.
  - La consulta debe ser parametrizada (sin concatenar entrada del usuario). Los IDs del lote se pasan como array (`ANY($1::int[])`) y los filtros como parámetros tipados.

Nota de diseño sobre batching de `Mesa.pedidos`: DataLoader deduplica por key idéntica; para múltiples mesas con los mismos argumentos en la misma request, se espera una consulta batcheada por grupo de argumentos (no una por mesa). Si hay grupos de argumentos distintos, se permite una consulta por grupo (sigue siendo batching, no N+1 por mesa).

### 2. `src/graphql/contexto.ts`
- Responsabilidad: crear loaders por request.
- `crearContexto` debe devolver `loaders: crearLoaders()` nuevo en cada invocación (comportamiento actual a mantener).
- No compartir instancias entre requests.
- Exponer tipo `Loaders` desde `loaders.ts` (ya existente).

### 3. Resolvers (`src/graphql/resolvers/index.ts` o resolver dedicado)
Resolvers delgados; delegan carga de relaciones a loaders.

- `ItemPedido.producto`:
  - Lee `productoId` del parent.
  - Valida que sea entero positivo; ID inválido => `BAD_USER_INPUT` claro en castellano.
  - Usa `context.loaders.productosPorId.load(productoId)`.
  - Si no existe => `null`/error de contrato según SDL: como `ItemPedido.producto` es `Producto!`, un producto inexistente representa inconsistencia de datos; el resolver debe devolver `BAD_USER_INPUT`/`NOT_FOUND` de dominio solo si el caso es alcanzable por entrada; preferentemente la inconsistencia se trata como error controlado de dominio (`NOT_FOUND` o `BAD_USER_INPUT`) sin filtrar SQL. (La implementación elegirá el código coherente con el contrato actual y los tests del spec; el mensaje será en castellano).

- `Pedido.mesa`:
  - Obtiene `mesaId` del parent (numérico o null).
  - Si `mesaId` es null/ausente => `null`.
  - Usa `context.loaders.mesasPorId.load(mesaId)`.
  - Mesa inexistente => `null` (CA-4).

- `Mesa.pedidos`:
  - Exige sesión/rol según reglas ya definidas para pedidos (coherente con resolvers actuales: roles autenticados permitidos por política del proyecto).
  - Valida/normaliza `estado` y `paginacion` con Zod/helpers existentes (`validarPaginacion`), manteniendo `BAD_USER_INPUT`.
  - Usa `context.loaders.pedidosPorMesa.load({ mesaId, estado, first, offset })`.
  - Sin pedidos => `[]`.

- `Query.producto` (integración de producto por id):
  - Mantiene validación Zod del id.
  - Puede resolver vía `context.loaders.productosPorId.load(id)` para reutilizar batching/caché de request; si no existe => `null`.

## Flujo de datos
`request -> crearContexto() crea loaders nuevos -> resolver padre devuelve IDs/parents -> resolvers de campo llaman context.loaders.*.load(key) -> DataLoader agrupa keys del mismo tick/request -> 1 consulta SQL parametrizada por lote/grupo -> resultados reordenados -> GraphQL responde; siguiente request crea nuevos loaders (sin caché compartida)`.

## Manejo de errores
- `BAD_USER_INPUT`: IDs/args inválidos detectados por Zod/resolver (mensajes en castellano). No se consulta DB con IDs inválidos.
- Inexistentes: `null` o `[]` según nullability/campo (CA-4). No se inventan registros.
- Errores internos (DB/red/timeout/excepción): se propagan; `src/graphql/seguridad.ts` (`formatearError`) responde `INTERNAL_SERVER_ERROR` con mensaje genérico. Prohibido `try/catch` que oculte o reformatee a mensaje crudo.
- No exponer SQL, stack traces, nombres de tablas/columnas ni mensajes originales.

## Seguridad
- SQL parametrizado (`$1`, `ANY($1::int[])`), sin concatenación.
- Sin `any`.
- Resolvers delgados; sin lógica SQL inline en resolvers salvo delegación mínima ya establecida.
- `Mesa.pedidos` mantiene control de acceso por sesión/rol.
- Carga por request evita fugas de datos entre usuarios/requests (aislamiento de caché).

## Consideraciones de implementación (para fase TDD)
- Los tests de conteo SQL deben espiar `db.query` (o el punto único de acceso a DB) y afirmar cantidad de llamadas y/o forma batcheada.
- Para `pedidosPorMesa`, usar una key estable (objeto con propiedades normalizadas; DataLoader usa identidad por defecto, por lo que el resolver debe construir la key de forma consistente o el loader debe proveer `cacheKeyFn`).
- La forma final del row de pedido debe ser compatible con el resolver `Pedido` existente (`formatearPedido`/shape actual).
- No modificar tests existentes.

## Trazabilidad
- CA-1: batching por request en `Pedido.mesa`, `Mesa.pedidos`, productos por id.
- CA-2: loader nuevo por request / sin caché compartida.
- CA-3: test de conteo de queries SQL que detecta N+1.
- CA-4: inexistentes => `null` / `[]`.
- CA-5: error interno => `INTERNAL_SERVER_ERROR` genérico sin detalles.
