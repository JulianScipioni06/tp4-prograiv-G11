# Diseño técnico: F4 — `crearPedido`

## Fragmento SDL (contrato)

```graphql
input ItemPedidoInput {
  productoId: ID!
  cantidad: Int!
}

input NuevoPedidoInput {
  mesaId: Int
  items: [ItemPedidoInput!]!
}

type Mutation {
  crearPedido(input: NuevoPedidoInput!): Pedido!
}
```

El contrato anterior ya existe en `src/graphql/schema.graphql` y se mantiene sin cambios. Los tipos relacionados usados por la respuesta (`Pedido`, `ItemPedido`, `Mesa`, `Producto`, `EstadoPedido`) también se mantienen.

## Criterios de aceptación

### CA-1 — Pedido válido con `mesaId`
- **Dado** un usuario autenticado con rol autorizado para crear pedidos, un `mesaId` existente y una lista de items válida con productos existentes.
- **Cuando** ejecuta la mutación `crearPedido` con `input.mesaId` y `input.items` válidos (cantidad entre 1 y 20).
- **Entonces** la API crea el pedido, calcula cada `subtotal` y el `total` en el servidor usando `calcularPrecio()`, persiste el pedido y responde `200` GraphQL con `data.crearPedido` conteniendo `id`, `estado` inicial, `mesa` (la mesa solicitada), `items` con `producto` y `subtotal` correctos, y `total` correcto. No se expone SQL ni detalles internos.

### CA-2 — Pedido válido sin `mesaId` (retirar en barra)
- **Dado** un usuario autenticado con rol autorizado y una lista de items válida con productos existentes.
- **Cuando** ejecuta la mutación `crearPedido` con `input.items` válidos y sin `mesaId` (o `mesaId: null`).
- **Entonces** la API crea el pedido para retiro en barra, responde con `data.crearPedido.mesa == null`, `estado` inicial válido y `total`/`subtotales` calculados en servidor.

### CA-3 — Rechazo por cantidades/items inválidos
- **Dado** una solicitud de `crearPedido`.
- **Cuando** `items` está vacío, tiene más de 20 elementos, algún `cantidad` no es entero, es menor a 1 o mayor a 20, o falta `productoId`.
- **Entonces** la mutación no crea el pedido y responde con error GraphQL `extensions.code: "BAD_USER_INPUT"` y un mensaje claro en castellano (sin stack trace ni detalles SQL). Ejemplos: cantidad 0, cantidad 21, items vacío, más de 20 items.

### CA-4 — Rechazo por `productoId` o `mesaId` inexistente
- **Dado** una solicitud de `crearPedido` con formato válido.
- **Cuando** algún `productoId` no corresponde a un producto existente/activo, o se informa un `mesaId` que no existe.
- **Entonces** la mutación no crea el pedido y responde con `extensions.code: "BAD_USER_INPUT"` y mensaje claro en castellano indicando el recurso inexistente (sin filtrar detalles internos). No se crea pedido parcial ni items huérfanos.

### CA-5 — Errores internos no exponen detalles
- **Dado** una falla inesperada de infraestructura/DB durante la creación.
- **Cuando** se ejecuta `crearPedido`.
- **Entonces** la respuesta GraphQL contiene `extensions.code: "INTERNAL_SERVER_ERROR"` y mensaje genérico (`"Error interno del servidor"`), sin stack trace, SQL ni rutas internas.

## Diseño de implementación

### 1) Resolver delgado (`Mutation.crearPedido`)
Responsabilidades del resolver (solo orquestación):
- Verificar autenticación/rol desde `context.usuario` (autorización de capa GraphQL). Política propuesta: roles permitidos `ADMIN`, `MOZO`, `BARISTA`, `CLIENTE` (o el subconjunto que defina el producto; por defecto se exige usuario autenticado y se rechaza con `UNAUTHENTICATED`/`FORBIDDEN` según corresponda). La verificación es explícita y no depende solo del frontend.
- Validar `args.input` con Zod (`safeParse`).
- Convertir errores Zod a `GraphQLError` con `extensions.code = "BAD_USER_INPUT"` y mensaje en castellano legible (primer issue o mensaje agregado).
- Delegar la creación al servicio (`pedidos.service` / función nueva específica GraphQL) pasando datos ya validados.
- Devolver el pedido creado; las relaciones se resuelven por field resolvers/loaders.

No habrá SQL, cálculo de precios ni lógica de negocio en el resolver.

### 2) Validación Zod (entrada)
Esquema propuesto (tipado estricto, sin `any`):
- `productoId`: string/ID requerido, dígitos positivos (`z.coerce.number().int().positive()` o `z.string().regex(/^\d+$/)` + transformación) para obtener entero > 0.
- `cantidad`: `z.number().int().min(1).max(20)`.
- `items`: `z.array(itemSchema).min(1).max(20)`.
- `mesaId`: `z.number().int().positive().optional().nullable()` (acepta ausente/null para retiro en barra).

Mensajes en castellano, por ejemplo:
- `"El pedido debe incluir al menos 1 ítem."`
- `"No se permiten más de 20 ítems."`
- `"La cantidad debe ser un entero entre 1 y 20."`
- `"El id de producto es inválido."`
- `"El id de mesa es inválido."`

Los errores de "recurso inexistente" detectados por el servicio se transforman a `BAD_USER_INPUT` (error de entrada/referencia inválida) con mensaje claro: `"El producto indicado no existe."` / `"La mesa indicada no existe."`.

### 3) Servicio (`services/`)
Se agrega una función de creación para el contrato GraphQL (o se adapta la existente sin romper REST) con estas reglas:
- Recibe datos ya validados (IDs numéricos, cantidades seguras).
- Dentro de una transacción (`BEGIN`/`COMMIT`/`ROLLBACK`) usando el `pool`/cliente de DB:
  - Verifica existencia de `mesaId` cuando viene informado. Fuente de verdad propuesta: tabla `mesas` (si se incorpora) o validación por servicio `mesas.service`/consulta `SELECT id FROM mesas WHERE id = $1`. *Dependencia técnica*: hoy no existe `mesas`; para cumplir CA-4 se debe agregar soporte mínimo de mesas (tabla/seed/servicio) o, en su defecto temporal, una validación explícita documentada. La spec recomienda tabla `mesas` mínima (`id`, `numero`) para alinear con el tipo GraphQL `Mesa`.
  - Carga productos por IDs en una sola consulta parametrizada (`WHERE id = ANY($1::int[])`), verifica que todos existan y estén activos.
  - Calcula `precioUnitario` con `calcularPrecio(producto)` por cada ítem.
  - Calcula `subtotal = precioUnitario * cantidad` y `total = suma(subtotales)` en servidor.
  - Inserta pedido (estado inicial `PENDIENTE` en GraphQL / mapeo a valor persistido consistente) y sus items con `precio_unitario`/subtotal según esquema actual.
  - Devuelve el pedido creado con items.
- No concatena entrada de usuario en SQL; solo parámetros (`$1`, `$2`, ...).
- No loguea datos sensibles.

### 4) Mapeo de estados y modelo
- GraphQL `EstadoPedido.PENDIENTE` corresponde al estado inicial de creación.
- Si la DB persiste `abierto`, el servicio/resolver mapea DB<->GraphQL de forma centralizada (función de mapeo pura) para no filtrar valores internos inconsistentes.
- `creadoEn` se devuelve como string ISO (`Date#toISOString()`).
- `mesaId` GraphQL (Int) se mapea a la mesa real. Diseño recomendado: persistir `mesa_id` FK nullable en pedidos (migración) y mantener compatibilidad; alternativa mínima: resolver `mesaId` a representación de `Mesa` por tabla `mesas` y guardar referencia. La elección final se implementa en la tarea de servicio, manteniendo el contrato SDL.

### 5) DataLoader (sin N+1)
Se agregarán/usar loaders por request en `contexto.ts` (instancias nuevas por request):
- `productosPorId`: `DataLoader<number, Producto | null>` con batch por `IN/ANY` (1 query por lote).
- `mesasPorId`: `DataLoader<number, Mesa | null>` con batch por `IN/ANY`.
- (Opcional para F4) `itemsPorPedidoId` para consultas de pedidos; para `crearPedido` no es necesario si el servicio devuelve items.

Uso:
- `Pedido.mesa` usa `context.loaders.mesasPorId.load(mesaId)`; retorna `null` si no hay mesa.
- `ItemPedido.producto` usa `context.loaders.productosPorId.load(productoId)`.
- Los resolvers de campo no ejecutan SQL directo.

### 6) Manejo de errores y seguridad
- Zod / input inválido / referencia inexistente: `GraphQLError` con `extensions.code = "BAD_USER_INPUT"`.
- No autenticado: `UNAUTHENTICATED`. Sin permiso: `FORBIDDEN` (códigos ya contemplados por `formatearError`).
- Cualquier error no controlado: cae al `formatError` existente → `INTERNAL_SERVER_ERROR` genérico, sin detalles internos.
- No usar `any`. Tipos de resolvers desde `src/graphql/generated/types.ts`.
- No interpolar strings en SQL.
- Mutación solo por `POST /graphql` (ya garantizado por Apollo/Express). Variables GraphQL usadas por clientes; no se construyen queries por concatenación en cliente.
- No exponer stack traces, mensajes SQL, ni nombres de tablas/columnas al cliente.

## Casos borde cubiertos por tests
- `mesaId` omitido/null.
- `mesaId` inexistente.
- `productoId` inexistente.
- cantidad 0, negativa, decimal, 21.
- items vacío y > 20.
- producto duplicado en items (se acepta si la regla de negocio lo permite; se define en test/servicio: sumar cantidades o rechazar; por defecto se acepta y se procesa como ítems separados o consolidados, pero sin romper total). *Decisión por defecto*: aceptar duplicados y calcular por línea recibida, documentado en test.
- pedido no se persiste parcialmente ante error (transacción).

## Códigos de error esperados (`extensions.code`)

| Situación | `extensions.code` | Mensaje (ejemplo) |
|---|---|---|
| Input Zod inválido (cantidad, items, ids con formato inválido) | `BAD_USER_INPUT` | `"La cantidad debe ser un entero entre 1 y 20."` |
| `productoId` inexistente/inactivo | `BAD_USER_INPUT` | `"El producto indicado no existe."` |
| `mesaId` inexistente | `BAD_USER_INPUT` | `"La mesa indicada no existe."` |
| No autenticado (si aplica política) | `UNAUTHENTICATED` | `"Debe iniciar sesión."` |
| Rol sin permiso (si aplica política) | `FORBIDDEN` | `"No tiene permisos para realizar esta acción."` |
| Falla inesperada DB/infra | `INTERNAL_SERVER_ERROR` | `"Error interno del servidor"` |
