# Tareas: F10 — DataLoaders por request (N+1)

> Regla: SDD aprobado antes de código. Cada tarea de implementación va precedida por su test (rojo → verde). No modificar tests existentes para que pasen. Prohibido `any`.

## T0 - Verificación de spec y contrato existente
- **Objetivo:** Confirmar SDL actual (`Mesa.pedidos`, `Pedido.mesa`, `ItemPedido.producto`, `Query.producto`), estado de `src/graphql/loaders.ts`, `contexto.ts` y punto único de acceso SQL (`src/db.ts`).
- **Test que la cubre:** N/A (lectura/verificación).
- **Criterios:** CA-1..CA-5 (precondición).

## T1 - Loader de productos por id con batching y null seguro
- **Objetivo:** Ajustar/confirmar `productosPorId` en `src/graphql/loaders.ts` para batching por request con `ANY($1::int[])`, orden estable y `null` para IDs inexistentes.
- **Test que la cubre (primero, rojo):** `CA-1: producto por id usa DataLoader y agrupa consultas en un mismo request`; `CA-4: producto por id inexistente devuelve null`.
- **Criterios:** CA-1, CA-4.

## T2 - Loader de mesas por id con batching y null seguro
- **Objetivo:** Ajustar/confirmar `mesasPorId` en `src/graphql/loaders.ts` para batching por request y `null` para IDs inexistentes.
- **Test que la cubre (primero, rojo):** `CA-1: Pedido.mesa usa DataLoader y agrupa consultas por ids`; `CA-4: Pedido.mesa inexistente devuelve null`.
- **Criterios:** CA-1, CA-4.

## T3 - Loader de pedidos por mesa (args normalizados)
- **Objetivo:** Implementar `pedidosPorMesa` en `src/graphql/loaders.ts` con key normalizada (`mesaId`, `estado`, `first`, `offset`), batching por grupo de argumentos y resultado `[]` cuando no hay pedidos.
- **Test que la cubre (primero, rojo):** `CA-1: Mesa.pedidos usa DataLoader y no ejecuta una consulta por mesa`; `CA-4: Mesa.pedidos devuelve lista vacía cuando no hay pedidos`.
- **Criterios:** CA-1, CA-4.

## T4 - Aislamiento de caché por request
- **Objetivo:** Garantizar que `crearContexto` cree loaders nuevos por request y que los resolvers usen `context.loaders`.
- **Test que la cubre (primero, rojo):** `CA-2: dos requests no comparten caché de DataLoader`.
- **Criterios:** CA-2.

## T5 - Integrar resolvers de campo/queries con loaders
- **Objetivo:** Conectar `Query.producto`, `Pedido.mesa`, `Mesa.pedidos` e `ItemPedido.producto` para consumir `context.loaders` (resolvers delgados, sin N+1). Mantener validación de args/IDs con Zod/helpers existentes y autorización de `Mesa.pedidos`.
- **Test que la cubre (primero, rojo):** `CA-1: consulta con múltiples relaciones resuelve mesa/pedidos/productos con loaders`; `CA-4: ids inexistentes no rompen la respuesta`.
- **Criterios:** CA-1, CA-4.

## T6 - Conteo SQL anti N+1
- **Objetivo:** Agregar prueba que espíe `db.query` y verifique conteo batcheado/constante para múltiples padres en una sola operación GraphQL.
- **Test que la cubre (primero, rojo):** `CA-3: el conteo de queries SQL no escala N+1 al resolver relaciones`.
- **Criterios:** CA-3.

## T7 - Errores internos seguros
- **Objetivo:** Asegurar propagación de fallos internos del loader sin `try/catch` que filtre detalles; confirmar normalización por `formatearError`.
- **Test que la cubre (primero, rojo):** `CA-5: falla interna en loader devuelve INTERNAL_SERVER_ERROR genérico sin detalles`.
- **Criterios:** CA-5.

## T8 - Verificación final
- **Objetivo:** Ejecutar typecheck y tests del feature/suite afectada.
- **Comandos:** `npm run typecheck`, `npm test` (o Vitest focalizado durante TDD).
- **Test que la cubre:** N/A (confirmación verde).
- **Criterios:** CA-1..CA-5.

## Notas de trazabilidad
- Cada `it(...)`/`test(...)` debe incluir prefijo `CA-n:`.
- Orden TDD por tarea: test rojo → implementación mínima → verde.
- No modificar tests existentes para forzar verde.
- No usar `any`; SQL parametrizado; no exponer errores internos.
- No cambiar SDL ni correr `npm run codegen`.
