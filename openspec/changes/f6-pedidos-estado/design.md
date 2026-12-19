# Diseño técnico: F6 — `pedidos` y `cambiarEstadoPedido`

## Fragmento SDL (contrato relevante)

```graphql
enum EstadoPedido {
  PENDIENTE
  EN_PREPARACION
  LISTO
  ENTREGADO
  CANCELADO
}

input PaginacionInput {
  first: Int
  offset: Int
}

type Pedido {
  id: ID!
  mesa: Mesa
  estado: EstadoPedido!
  items: [ItemPedido!]!
  total: Int!
  creadoEn: String!
}

type Query {
  pedidos(mesaId: Int, estado: EstadoPedido, paginacion: PaginacionInput): [Pedido!]!
}

type Mutation {
  cambiarEstadoPedido(id: ID!, estado: EstadoPedido!): Pedido!
}
```

No se propone cambio de SDL. Se mantiene compatibilidad con el esquema actual.

## Criterios de aceptación

### CA-1 — Listado de pedidos con autenticación y rol autorizado
- **Dado** un usuario autenticado con rol `ADMIN`, `BARISTA` o `MOZO`.
- **Cuando** ejecuta `pedidos` sin filtros.
- **Entonces** la API responde con `data.pedidos` como lista (posiblemente vacía) de pedidos con campos solicitados (`id`, `estado`, `total`, `creadoEn`, etc.).
- **Y** la respuesta no expone detalles internos.

### CA-2 — Filtrado por `mesaId` y/o `estado` (incluye activos)
- **Dado** pedidos existentes en distintos estados y mesas.
- **Cuando** ejecuta `pedidos(mesaId: <id>)`, `pedidos(estado: PENDIENTE)` / `EN_PREPARACION` o ambos filtros combinados.
- **Entonces** la API devuelve solo pedidos que cumplen los filtros.
- **Y** `mesaId` omitido o `null` significa "sin filtro por mesa"; `mesaId > 0` filtra por esa mesa.
- **Y** el filtrado por estado acepta estados válidos del enum (`PENDIENTE`, `EN_PREPARACION`, `LISTO`, `ENTREGADO`, `CANCELADO`) y respeta paginación.

### CA-3 — Transiciones válidas de estado
- **Dado** un usuario autenticado con rol autorizado (`ADMIN`, `BARISTA` o `MOZO`) y un pedido existente.
- **Cuando** ejecuta `cambiarEstadoPedido` con una transición válida:
  - `PENDIENTE -> EN_PREPARACION`
  - `EN_PREPARACION -> LISTO`
  - `LISTO -> ENTREGADO`
  - `PENDIENTE -> CANCELADO`
- **Entonces** la mutación persiste el nuevo estado y devuelve el pedido actualizado con `estado` reflejando el cambio.

### CA-4 — Rechazo de transiciones inválidas o entradas inválidas (`BAD_USER_INPUT`)
- **Dado** una solicitud de `cambiarEstadoPedido` o `pedidos`.
- **Cuando** ocurre alguna de estas condiciones:
  - `id` de pedido inválido (no entero positivo / formato inválido)
  - transición de estado no permitida por negocio, incluyendo:
    - cualquier transición fuera de la tabla permitida (ej. `PENDIENTE -> LISTO`, `ENTREGADO -> PENDIENTE`)
    - `EN_PREPARACION -> CANCELADO`, `LISTO -> CANCELADO`, `ENTREGADO -> CANCELADO` (CANCELADO solo desde `PENDIENTE`)
    - `CANCELADO -> *` (no se permite salir de CANCELADO)
    - transición al mismo estado (`X -> X`)
  - `mesaId` inválido en `pedidos` (`<= 0` o no entero); `mesaId` omitido/`null` no es error (sin filtro)
  - paginación inválida (`first`/`offset` fuera de rango o tipo inválido)
  - input Zod inválido en campos controlados por resolver
- **Entonces** la API responde con `extensions.code: "BAD_USER_INPUT"` y mensaje claro en castellano cuando el error lo genera el resolver/validación propia.
- **Y** no modifica estado cuando la transición/entrada es inválida.
- **Nota:** errores de tipo/enum GraphQL detectados antes del resolver se mapean a `BAD_USER_INPUT` por `formatearError` sin exigir mensaje custom.

### CA-5 — Pedido inexistente al cambiar estado (`NOT_FOUND`)
- **Dado** un usuario autenticado y autorizado.
- **Cuando** ejecuta `cambiarEstadoPedido` con un `id` válido pero inexistente.
- **Entonces** la API responde con `extensions.code: "NOT_FOUND"` y mensaje claro en castellano (ej. `"Pedido no encontrado."`).
- **Y** no realiza ninguna actualización.

### CA-6 — Control de autenticación y autorización
- **Dado** una solicitud a `pedidos` o `cambiarEstadoPedido`.
- **Cuando** no hay sesión autenticada.
- **Entonces** responde `extensions.code: "UNAUTHENTICATED"` con mensaje claro.
- **Y cuando** hay sesión pero el rol no está autorizado para la operación.
- **Entonces** responde `extensions.code: "FORBIDDEN"` con mensaje claro.
- **Roles autorizados (F6):** `ADMIN`, `BARISTA`, `MOZO` para `pedidos` y `cambiarEstadoPedido` (alineado con `seguridad.ts` / `exigirSesion`).

### CA-7 — Errores inesperados y seguridad de salida
- **Dado** una falla inesperada de DB/servicio.
- **Cuando** se ejecuta `pedidos` o `cambiarEstadoPedido`.
- **Entonces** responde `extensions.code: "INTERNAL_SERVER_ERROR"` y mensaje genérico `"Error interno del servidor"`.
- **Y** no expone stack trace, SQL, nombres de tablas/rutas internas.

### CA-8 — Sin N+1 y sin regresiones
- **Dado** pedidos con items y mesa.
- **Cuando** se consultan campos anidados (`mesa`, `items.producto`).
- **Entonces** la resolución usa DataLoaders por request (`context.loaders`) sin consultas por item/pedido en field resolvers.
- **Y** no se rompe F4/F5 ni otras operaciones existentes.

## Diseño de implementación

### 1) Resolvers delgados
**`Query.pedidos`**
- `exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO')`.
- Validar input con Zod: `mesaId` opcional/nullable (`null` u omitido = sin filtro; si se informa debe ser int > 0), `estado` enum GraphQL opcional, `paginacion` via `validarPaginacion`/esquema compatible.
- Delegar a servicio `listarPedidosGraphQL` (nuevo) o ampliar `listar` para aceptar `{ mesaId?, estado? }` con IDs numéricos.
- Mapear resultados a shape GraphQL común (`mesaId`, `estado` enum, `creadoEn` ISO, `items` con `productoId/cantidad/subtotal`).

**`Mutation.cambiarEstadoPedido`**
- `exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO')`.
- Validar con Zod: `id` entero positivo string/ID, `estado` enum.
- Delegar a servicio `cambiarEstadoPedidoGraphQL` que:
  - obtiene pedido actual
  - valida transición permitida
  - actualiza con SQL parametrizado
  - retorna pedido actualizado con items
- Convertir errores de negocio esperados a GraphQL: pedido inexistente -> `NOT_FOUND`; transición inválida/mismo estado -> `BAD_USER_INPUT`.

### 2) Validación Zod (mensajes en castellano)
- `id`: regex `/^[1-9]\d*$/` (`"El id debe ser un entero positivo."`)
- `estado`: `z.enum(['PENDIENTE','EN_PREPARACION','LISTO','ENTREGADO','CANCELADO'])`
- `mesaId` (query): `z.number().int().positive().optional().nullable()`; `null`/ausente = sin filtro, `<= 0` = `BAD_USER_INPUT`
- `paginacion`: reutilizar `validarPaginacion` (ya existente)

### 3) Servicio (`src/services/pedidos.service.ts`)
Agregar funciones específicas GraphQL (sin romper REST):
- `listarPedidosGraphQL(filtro: { mesaId?: number; estado?: EstadoPedidoGql }): Promise<PedidoDbGraphQL[]>`
  - SQL parametrizado con filtros dinámicos (`WHERE` condicional, parámetros `$n`).
  - Orden estable (`ORDER BY id DESC`).
  - Incluye items por pedido (batch) o estructura que permita mapear sin N+1 en resolvers de campo.
- `cambiarEstadoPedidoGraphQL(id: number, estadoObjetivo: EstadoPedidoGql): Promise<PedidoDbGraphQL>`
  - Lee estado actual (`SELECT ... WHERE id=$1`).
  - Si no existe: error de negocio mapeado a `NOT_FOUND` (`"Pedido no encontrado."`).
  - Valida transición con tabla de transición pura.
  - Rechaza transición al mismo estado (`X -> X`) como inválida.
  - `UPDATE pedidos SET estado=$1 WHERE id=$2 RETURNING ...` parametrizado.
  - Devuelve pedido con items para mantener shape consistente.

**Tabla de transiciones permitidas**
- `PENDIENTE -> EN_PREPARACION`
- `PENDIENTE -> CANCELADO`
- `EN_PREPARACION -> LISTO`
- `LISTO -> ENTREGADO`

**Transiciones inválidas (BAD_USER_INPUT)**
- Cualquier transición no listada arriba.
- `EN_PREPARACION -> CANCELADO`
- `LISTO -> CANCELADO`
- `ENTREGADO -> CANCELADO`
- `CANCELADO -> *` (cualquier destino desde CANCELADO)
- `X -> X` (mismo estado)

### 4) Mapeo de estados DB <-> GraphQL
- DB actual: `abierto`, `preparando`, `listo`, `entregado`, `cancelado`.
- GraphQL: `PENDIENTE`, `EN_PREPARACION`, `LISTO`, `ENTREGADO`, `CANCELADO`.
- Centralizar mapeo en funciones puras (evitar duplicación y divergencias entre F4/F5/F6).

### 5) DataLoader / N+1
- Reutilizar `context.loaders.mesasPorId` y `context.loaders.productosPorId`.
- `Pedido.items` debe devolver items con `productoId` (sin fetch individual).
- `ItemPedido.producto` y `Pedido.mesa` siguen resolviendo por loader (ya implementado).
- Evitar fetch por pedido para mesa/productos; solo batch/joins controlados en servicio.

### 6) Errores y seguridad
- `UNAUTHENTICATED`: sin sesión.
- `FORBIDDEN`: sesión sin rol permitido.
- `BAD_USER_INPUT`: Zod inválido, transición inválida (incluye mismo estado), ids/filtros inválidos; errores de tipo/enum GraphQL mapeados por `formatearError`.
- `NOT_FOUND`: pedido inexistente al cambiar estado.
- `INTERNAL_SERVER_ERROR`: cualquier error no controlado (formateado por `formatearError`).
- Nunca exponer stack/SQL/rutas.

## Códigos de error esperados (`extensions.code`)

| Caso | `extensions.code` | Mensaje esperado |
|---|---|---|
| Sin sesión en `pedidos` / `cambiarEstadoPedido` | `UNAUTHENTICATED` | `"Necesitás iniciar sesión."` |
| Rol no autorizado | `FORBIDDEN` | `"No tenés permiso para realizar esta acción."` |
| `id` inválido | `BAD_USER_INPUT` | `"El id debe ser un entero positivo."` |
| `mesaId` inválido (`<= 0` o no entero) | `BAD_USER_INPUT` | `"El id de mesa es inválido."` (o equivalente claro) |
| `estado`/input inválido (Zod) | `BAD_USER_INPUT` | Mensaje claro en castellano |
| Tipo/enum GraphQL inválido (antes del resolver) | `BAD_USER_INPUT` | Mensaje de validación GraphQL mapeado por `formatearError` (sin exigir custom) |
| Paginación inválida | `BAD_USER_INPUT` | Mensaje claro de paginación |
| Pedido inexistente al cambiar estado | `NOT_FOUND` | `"Pedido no encontrado."` |
| Transición de estado inválida / mismo estado | `BAD_USER_INPUT` | `"La transición de estado no es válida."` |
| Error inesperado DB/servicio | `INTERNAL_SERVER_ERROR` | `"Error interno del servidor"` |

## Notas de compatibilidad
- Mantener `crearPedido` y `pedido(id)` funcionando (F4/F5).
- No modificar tests existentes; agregar tests nuevos de F6.
- Resolver/servicio deben mantener mensajes claros en castellano para errores propios; errores de tipo/enum detectados por GraphQL pueden conservar mensaje de validación GraphQL pero con `extensions.code` `BAD_USER_INPUT` (vía `formatearError`).