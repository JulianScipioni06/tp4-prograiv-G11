# Spec: F5 — Consulta pública `pedido(id)`

## Resumen
Define el comportamiento de la query GraphQL `pedido(id: ID!): Pedido` como consulta **pública** (sin autenticación), alineada con la arquitectura actual del proyecto: resolver delgado, validación de entrada, servicios con SQL parametrizado, DataLoaders por request para relaciones y manejo seguro de errores.

## Contrato SDL (existente, sin cambios)

```graphql
type Query {
  pedido(id: ID!): Pedido
}
```

Tipos relevantes (existentes): `Pedido`, `ItemPedido`, `Mesa`, `Producto`, `EstadoPedido`.

## Criterios de aceptación

### CA-1 — Consulta exitosa pública por `id` válido existente
- **Dado** un pedido existente (con mesa o de retiro en barra) con ítems persistidos.
- **Cuando** un cliente no autenticado ejecuta:
  ```graphql
  query ($id: ID!) {
    pedido(id: $id) {
      id
      estado
      total
      creadoEn
      mesa { id numero }
      items { cantidad subtotal producto { id nombre precio } }
    }
  }
  ```
  con `id` entero válido existente.
- **Entonces** la respuesta es `200` con `data.pedido` no nulo.
- **Y** incluye campos base (`id`, `estado`, `total`, `creadoEn`).
- **Y** `mesa` es el objeto mesa cuando aplica, o `null` cuando el pedido es de retiro en barra.
- **Y** cada item incluye `cantidad`, `subtotal` y `producto` resuelto.
- **Y** las relaciones `Pedido.mesa` e `ItemPedido.producto` se resuelven mediante DataLoaders del contexto (sin N+1).

### CA-2 — `id` entero válido inexistente devuelve `null`
- **Dado** que no existe un pedido para el `id` solicitado.
- **Cuando** se consulta `pedido(id)` con un entero válido inexistente (ej. `999999`).
- **Entonces** la respuesta no contiene errores y `data.pedido` es `null`.

### CA-3 — `id` inválido devuelve `BAD_USER_INPUT`
- **Dado** una consulta `pedido(id)`.
- **Cuando** `id` es inválido: no numérico (`"abc"`), vacío, decimal (`"1.5"`), negativo (`"-1"`), cero (`"0"`), o formato incorrecto (`"1e2"`, espacios).
- **Entonces** responde con error GraphQL:
  - `extensions.code = "BAD_USER_INPUT"`
  - mensaje claro en castellano (ej. `"El id debe ser un entero positivo."`)
- **Y** no se consulta/crea estado parcial ni se exponen detalles internos.

### CA-4 — Error inesperado de DB/servicio devuelve `INTERNAL_SERVER_ERROR` genérico
- **Dado** una falla inesperada (DB caída, excepción no controlada del servicio).
- **Cuando** se ejecuta `pedido(id)` con un `id` válido.
- **Entonces** responde con error GraphQL:
  - `extensions.code = "INTERNAL_SERVER_ERROR"`
  - mensaje genérico `"Error interno del servidor"`
- **Y** no incluye stack trace, SQL, nombres de tablas/columnas ni rutas internas.

### CA-5 — Sin regresiones sobre F4 ni sobre el resto del esquema/tests
- **Dado** la implementación actual de `crearPedido` (F4) y el resto de operaciones.
- **Cuando** se implemente F5.
- **Entonces** `crearPedido` mantiene su contrato y comportamiento esperado por sus tests.
- **Y** no hay cambios de SDL ni regresiones en queries/mutaciones existentes.
- **Y** la suite de tests existente sigue pasando.

## Reglas de implementación (obligatorias en la fase de código)
- Resolver delgado: validar/parsear `id`, llamar servicio, devolver resultado.
- Sin `any`; usar tipos generados por GraphQL Codegen.
- SQL parametrizado (`$1`) en servicios; nunca concatenar input.
- Reutilizar `context.loaders.productosPorId` y `context.loaders.mesasPorId`.
- No exponer detalles internos en errores; usar `GraphQLError` con `extensions.code` para errores de input.
- No modificar tests existentes para "hacer pasar" la implementación.

## Mapeo de errores

| Caso | code | Mensaje |
|---|---|---|
| `id` inválido | `BAD_USER_INPUT` | `El id debe ser un entero positivo.` |
| pedido inexistente | *(sin error)* | `data.pedido = null` |
| excepción inesperada | `INTERNAL_SERVER_ERROR` | `Error interno del servidor` |

## Dependencias / supuestos detectados
- `src/graphql/schema.graphql` ya define `pedido(id: ID!): Pedido` (nullable) — compatible con CA-2.
- `src/graphql/resolvers/index.ts` ya tiene resolver `Query.pedido`, pero actualmente **exige sesión** (`exigirSesion(context)`), lo que contradice el alcance público de F5.
- `src/graphql/resolvers/index.ts` valida `id` con `aEntero()` (lanza `BAD_USER_INPUT`) — alineado en intención con CA-3, pero debe verificarse cobertura de formatos (`1e2`, decimal, espacios).
- `src/services/pedidos.service.ts` expone `obtenerConItems(id)` con SQL parametrizado y retorna `null` si no existe — base adecuada para CA-2/seguridad SQL.
- `src/graphql/loaders.ts` ya implementa `productosPorId` y `mesasPorId` con `DataLoader` + `ANY($1::int[])` — reutilizable para CA-1.
- Los field resolvers `Pedido.mesa` e `ItemPedido.producto` ya usan loaders; `Pedido.items` lee `parent.items`.
- `formatearPedido()` actual devuelve `items: []` y construye `mesa` desde string sin `mesaId` numérico explícito; además los items de DB (`producto_id`) no coinciden con la forma esperada por `leerProductoId` (`productoId`/`producto.id`). Esto es una discrepancia a resolver en implementación para cumplir CA-1.
- La query `pedido` no está en la allowlist pública de `crearContexto` (`OPERACIONES_PUBLICAS` solo incluye IntrospectionQuery/__schema); la "publicidad" GraphQL debe resolverse en la capa de auth/resolver (no en schema). 

## Fuera de alcance
- Autorización por propietario/rol para ver pedidos.
- Filtros/paginación de pedidos.
- Cambios de persistencia/DB.
- Exponer `Mesa.pedidos` públicamente.