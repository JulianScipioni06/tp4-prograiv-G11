# Diseño técnico: F5 — `pedido(id)`

## Fragmento SDL (contrato existente)

```graphql
type Query {
  pedido(id: ID!): Pedido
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
```

No se propone cambio de SDL. El tipo de retorno permanece nullable (`Pedido`) para representar "no encontrado" con `null` (CA-2).

## Criterios de aceptación

### CA-1 — Consulta exitosa pública por `id` válido existente
- **Dado** un pedido existente en la base de datos (con o sin mesa) y sus ítems asociados.
- **Cuando** un cliente (sin autenticación) ejecuta la query `pedido(id: ID!)` con un `id` entero válido y existente.
- **Entonces** la API responde `200` GraphQL con `data.pedido` no nulo, incluyendo campos base (`id`, `estado`, `total`, `creadoEn`), `mesa` resuelta cuando corresponda (o `null` si es retiro en barra) e `items` con `cantidad`, `subtotal` y `producto` resuelto.
- **Y** la resolución de `mesa` e `items.producto` usa DataLoaders del contexto por request (sin consultas N+1 por ítem/pedido).

### CA-2 — `id` válido inexistente devuelve `null`
- **Dado** que no existe un pedido con el `id` solicitado.
- **Cuando** se ejecuta `pedido(id)` con un `id` entero válido (por ejemplo `999999`).
- **Entonces** la respuesta GraphQL es exitosa a nivel de transporte/GraphQL (`data.pedido: null`) y no contiene `errors`.

### CA-3 — `id` inválido devuelve `BAD_USER_INPUT`
- **Dado** una solicitud de consulta `pedido`.
- **Cuando** el `id` es inválido (no numérico, vacío, decimal, negativo, `0` o formato incorrecto como `"1.2"`, `"abc"`, `"1e2"`).
- **Entonces** la API rechaza la consulta con error GraphQL `extensions.code: "BAD_USER_INPUT"` y un mensaje claro en castellano (ej. `"El id debe ser un entero positivo."`).
- **Y** no se expone SQL, stack trace ni detalles internos.

### CA-4 — Error inesperado devuelve `INTERNAL_SERVER_ERROR` genérico
- **Dado** una falla inesperada en DB/servicio durante la consulta.
- **Cuando** se ejecuta `pedido(id)` con un `id` válido.
- **Entonces** la respuesta contiene `extensions.code: "INTERNAL_SERVER_ERROR"` y mensaje genérico (`"Error interno del servidor"`), sin stack trace, SQL ni rutas internas.

### CA-5 — Sin regresiones
- **Dado** la suite existente y la funcionalidad F4 (`crearPedido`).
- **Cuando** se implementa F5.
- **Entonces** los tests existentes de F4 y del resto del esquema siguen pasando sin modificaciones (salvo que una especificación aprobada indique lo contrario; no aplica en este cambio).
- **Y** no se cambia el contrato SDL existente ni el comportamiento público de otras operaciones.

## Diseño de implementación (para fase TDD/código)

### Resolver delgado (`Query.pedido`)
- No llamar `exigirSesion` (query pública).
- Validar `args.id` con Zod o helper estricto existente, pero manteniendo semántica: entero positivo.
- Delegar en `pedidos.obtenerConItems(id)` (o función equivalente para GraphQL) y devolver `null` si no existe.
- Mapear el resultado al shape GraphQL esperado por field resolvers:
  - `mesaId` (number|null) para que `Pedido.mesa` use `loaders.mesasPorId`.
  - `items` con `productoId`, `cantidad`, `subtotal` para que `ItemPedido.producto` use `loaders.productosPorId`.
  - `estado` mapeado a enum GraphQL (`abierto` -> `PENDIENTE`, etc.).
  - `creadoEn` ISO string.
- No capturar errores inesperados para "normalizarlos" manualmente; dejar que `formatError` aplique el enmascarado seguro.

### Servicio / datos
- Reutilizar SQL parametrizado existente (`SELECT ... WHERE id = $1`).
- Si se adapta el servicio, mantener compatibilidad con REST o separar función GraphQL específica.
- No concatenar input en SQL.

### DataLoaders / N+1
- `Pedido.mesa`: ya resuelto por field resolver con `context.loaders.mesasPorId`; el parent debe exponer `mesaId`/`mesa.id` numérico.
- `ItemPedido.producto`: ya resuelto por field resolver con `context.loaders.productosPorId`; el item debe exponer `productoId`.
- No agregar consultas por ítem dentro del resolver de lista de items.

## Códigos de error esperados (`extensions.code`)

| Situación | `extensions.code` | Mensaje esperado |
|---|---|---|
| `id` no numérico / formato inválido / `<= 0` | `BAD_USER_INPUT` | `"El id debe ser un entero positivo."` (o equivalente claro en castellano) |
| Pedido inexistente con `id` válido | *(sin error)* | `data.pedido = null` |
| Falla inesperada DB/servicio | `INTERNAL_SERVER_ERROR` | `"Error interno del servidor"` |

## Notas de seguridad
- Query pública: no expone datos que requieran rol según el contrato actual; si en el futuro se restringe, se hará en spec separada.
- Se mantienen límites globales GraphQL (profundidad, complejidad, aliases, body 100KB, POST-only para mutaciones; query por POST según configuración del servidor).
- Errores internos enmascarados por `src/graphql/seguridad.ts`.