# Propuesta: F5 — `pedido(id)`

## Objetivo
Implementar la query GraphQL pública `pedido(id: ID!): Pedido` para consultar un pedido por su identificador, reutilizando la arquitectura actual (resolver delgado, servicios con SQL parametrizado, DataLoaders por request y manejo centralizado de errores) sin modificar el comportamiento existente.

## Alcance
- Definir el comportamiento funcional y de errores de `Query.pedido` (contrato ya presente en `schema.graphql`).
- Permitir acceso público (sin autenticación) a la consulta por `id`.
- Validar `id` como entero positivo (`> 0`) antes de consultar el servicio.
- Devolver `null` cuando el `id` es válido pero no existe.
- Reutilizar DataLoaders para resolver `Pedido.mesa` e `ItemPedido.producto` (sin N+1).
- Mantener respuestas de error seguras: `BAD_USER_INPUT` para input inválido e `INTERNAL_SERVER_ERROR` genérico ante fallas inesperadas.

## Fuera de alcance
- Cambios de frontend/UI.
- Cambios en `crearPedido` (F4), otras queries/mutaciones o reglas de negocio no relacionadas.
- Cambios de esquema DB.
- Paginación, filtros adicionales o autorización por dueño del pedido (la query se define como pública según requerimiento).

## Dependencias / supuestos
- `schema.graphql` ya expone `pedido(id: ID!): Pedido` (nullable) y no requiere cambio de SDL.
- Existe `pedidos.obtenerConItems(id)` en `services/` con SQL parametrizado; se puede reutilizar o adaptar mínimamente su forma de retorno para GraphQL sin romper REST.
- Existen DataLoaders por request (`productosPorId`, `mesasPorId`) en `src/graphql/loaders.ts` y field resolvers en `src/graphql/resolvers/index.ts`.
- El formateador global (`formatError`) ya convierte errores no controlados en `INTERNAL_SERVER_ERROR` genérico.

## Riesgos
- El resolver actual exige sesión (`exigirSesion`) y el formateo actual descarta `items`; hay que alinear implementación con este spec en la fase de código/tests (TDD), sin tocar código ahora.
- El mapeo de estado/mesa entre DB (`abierto`, `mesa` texto) y GraphQL (`PENDIENTE`, `Mesa`) debe mantenerse consistente con F4.