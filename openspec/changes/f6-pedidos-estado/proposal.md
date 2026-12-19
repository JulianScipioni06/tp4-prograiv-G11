# Propuesta: F6 — `pedidos` y `cambiarEstadoPedido`

## Objetivo
Implementar la consulta `pedidos(mesaId, estado, paginacion)` y la mutación `cambiarEstadoPedido(id, estado)` para operar el flujo de pedidos en GraphQL con control de acceso por rol, validación estricta, transiciones de estado seguras y respuestas de error consistentes.

## Alcance
- `Query.pedidos`: listar pedidos con filtros opcionales por `mesaId` y/o `estado`, incluyendo paginación validada.
- `Mutation.cambiarEstadoPedido`: cambiar estado de un pedido existente respetando transiciones permitidas.
- Validación de entrada con Zod en resolvers (IDs, estado, paginación/filtros).
- Autorización por sesión/rol en resolver (y coherente con reglas del proyecto).
- Delegación de lógica/SQL a `services/pedidos.service.ts` (consultas parametrizadas).
- Uso de DataLoaders para resolver `Pedido.mesa` e `ItemPedido.producto` sin N+1.
- Errores GraphQL con `extensions.code` controlado; sin filtrar detalles internos.

## Fuera de alcance
- Cambios de frontend/UI.
- Cambios de esquema DB (salvo que una tarea posterior lo justifique explícitamente; este spec asume esquema actual).
- Nuevas mutaciones/queries fuera de F6.
- Reglas de autorización por propietario de pedido.

## Contexto / dependencias observadas
- `schema.graphql` ya define `pedidos(...)`, `cambiarEstadoPedido(...)`, `EstadoPedido` y `PaginacionInput`.
- `src/graphql/resolvers/index.ts` ya tiene implementación parcial: exige sesión/roles, valida paginación, mapea estados y llama a `pedidos.listar/cambiarEstado`; usa `formatearPedido`.
- `src/services/pedidos.service.ts` ya expone `listar` (solo por mesa string) y `cambiarEstado` (actualiza estado sin validar transición de negocio GraphQL ni existencia con código específico).
- `src/graphql/loaders.ts` ya provee `mesasPorId` y `productosPorId` (batch por `ANY($1::int[])`).
- `src/graphql/seguridad.ts` ya provee `exigirSesion`, `validarPaginacion`, `formatearError` y helpers de errores.

## Riesgos / decisiones
- El servicio actual de `cambiarEstado` no valida transición (`PENDIENTE->EN_PREPARACION->LISTO->ENTREGADO`, `CANCELADO` solo desde `PENDIENTE`); F6 debe definir y aplicar esa regla.
- Pedido inexistente en `cambiarEstadoPedido` se resuelve como `NOT_FOUND` (alineado al resolver actual y a seguridad), no como `BAD_USER_INPUT`.
- `pedidos.listar` actual filtra en memoria por estado tras cargar por mesa; para F6 conviene soportar filtro por estado/mesa en servicio con SQL parametrizado manteniendo semántica.
- La forma de `items` en pedidos listados debe ser consistente con `Pedido.items` y loaders (evitar N+1 y shapes incompatibles).