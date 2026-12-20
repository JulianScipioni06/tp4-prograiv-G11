# Sesión 03 — Spec y TDD: DataLoaders por request (F10)

- **Rama:** `feat/dataloader-graphql`
- **Objetivo:** Implementar `DataLoader` por request en `src/graphql/loaders.ts` para evitar consultas N+1 en `Pedido.mesa`, `Mesa.pedidos` y productos (`Query.producto`, `ItemPedido.producto`), sin modificar el SDL.
- **Spec:** `openspec/changes/dataloader/` (`proposal.md`, `design.md`, `tasks.md`).

## 1. Criterios de aceptación (CA-1 a CA-5)
- **CA-1:** Batching por request en `Pedido.mesa`, `Mesa.pedidos` y productos por id (`Query.producto` / `ItemPedido.producto`) usando SQL parametrizado (`ANY($1::int[])`).
- **CA-2:** Caché aislada por request (`crearContexto()` crea una instancia nueva de `loaders` en cada invocación).
- **CA-3:** Test de conteo de queries SQL (espía sobre `db.query`) demostrando que el número de consultas no escala N+1.
- **CA-4:** IDs inexistentes devuelven `null` (`Query.producto`, `Pedido.mesa`) o `[]` (`Mesa.pedidos`) sin errores internos.
- **CA-5:** Fallas internas en un batch del loader devuelven `INTERNAL_SERVER_ERROR` con mensaje genérico `"Error interno del servidor"`, sin exponer SQL ni stack.

## 2. Ciclo TDD (ejecutado en Docker)

### Paso 1 — Rojo
Comando:
```bash
docker compose exec app npx vitest run tests/graphql/loaders.test.ts
```

Resultado:
- **Test Files:** `1 failed (1)`
- **Tests:** `7 failed | 4 passed (11)`
- `Query.producto` con aliases ejecutaba 2 consultas a `from productos` en lugar de 1 batcheada; `Pedido.mesa`, `Mesa.pedidos`, `ItemPedido.producto`, `CA-3` y los casos `CA-4` de mesa/pedidos fallaban por falta de integración en resolvers.

### Paso 2 — Implementación mínima
- `src/graphql/loaders.ts`: agregado `pedidosPorMesa` (`{ mesaId, estado, first, offset }`) con `cacheKeyFn` estable por string, batching por grupo de filtros, SQL parametrizado (`ANY($1::int[])`) y `[]` cuando no hay pedidos. Se mantienen `productosPorId` y `mesasPorId` con batching y `null` para IDs inexistentes.
- `src/graphql/contexto.ts`: `crearContexto()` devuelve `loaders: crearLoaders()` nuevo por request.
- `src/graphql/resolvers/index.ts`: integración de `context.loaders` en `Query.producto`, `Pedido.mesa`, `Mesa.pedidos` e `ItemPedido.producto`, manteniendo validación Zod/paginación, autorización en `Mesa.pedidos`, sin `any` y sin `try/catch` que oculten errores internos.
- `tests/graphql/loaders.test.ts`: ajuste mínimo de tipado (`QueryResultRow` importado desde `'pg'` y remoción del type predicate redundante en `.filter`) para pasar `tsc --noEmit`.

### Paso 3 — Verde y typecheck
Comandos:
```bash
docker compose exec app npx vitest run tests/graphql/loaders.test.ts
docker compose exec app npm run typecheck
```

Resultado:
- `tests/graphql/loaders.test.ts` → **11 passed (11)**
- `npm run typecheck` (`tsc --noEmit`) → **OK**

## 3. Commits
- `spec: dataloader graphql (F10)`
- `test: dataloader graphql (rojo)`
- `feat: dataloader graphql (verde)`