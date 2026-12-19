# Tareas: F6 — `pedidos` y `cambiarEstadoPedido` (SDD + TDD)

> Regla: primero tests (rojo), luego implementación mínima (verde). No modificar tests existentes.

## 1. Contrato y preparación
- [ ] **T1.1** Confirmar contrato SDL existente para `Query.pedidos` y `Mutation.cambiarEstadoPedido` (sin cambios de schema) y regenerar tipos si hace falta (`npm run codegen`).
  - Test asociado (rojo): `tests/graphql/pedidos.test.ts` — `CA-1: lista pedidos para rol autorizado` (falla si resolver/shape no cumple contrato).

## 2. Query `pedidos` (filtros + auth)
- [ ] **T2.1** Agregar esquema Zod/validación de args para `pedidos` (`mesaId` null/omitido = sin filtro; si se informa int > 0; `<=0` inválido), `estado` enum opcional, paginación válida.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-4: rechaza mesaId <= 0 con BAD_USER_INPUT`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-4: rechaza paginación inválida con BAD_USER_INPUT`.
- [ ] **T2.2** Implementar/ajustar resolver `Query.pedidos` como delgado: auth/rol (`ADMIN`,`BARISTA`,`MOZO`) + validación + delegación a servicio.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-1: usuario autenticado ADMIN puede listar pedidos`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-6: sin sesión devuelve UNAUTHENTICATED`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-6: rol CLIENTE devuelve FORBIDDEN`.
- [ ] **T2.3** Implementar filtrado por `mesaId` y/o `estado` en servicio con SQL parametrizado.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-2: filtra por mesaId`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-2: mesaId null/omitido no filtra`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-2: filtra por estado PENDIENTE`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-2: filtra por estado EN_PREPARACION`.
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-2: combina mesaId y estado`.

## 3. Mutation `cambiarEstadoPedido` (transiciones)
- [ ] **T3.1** Crear validación Zod para input (`id` entero positivo estricto, `estado` enum GraphQL).
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-4: rechaza id inválido con BAD_USER_INPUT`.
- [ ] **T3.2** Implementar servicio de cambio de estado con lectura de estado actual, validación de transición y `UPDATE` parametrizado.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-3: permite PENDIENTE -> EN_PREPARACION`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-3: permite EN_PREPARACION -> LISTO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-3: permite LISTO -> ENTREGADO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-3: permite PENDIENTE -> CANCELADO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-4: rechaza EN_PREPARACION -> CANCELADO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-4: rechaza LISTO -> CANCELADO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-4: rechaza ENTREGADO -> CANCELADO`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-4: rechaza CANCELADO -> *`.
  - Test asociado: `tests/unit/pedidos.estado.test.ts` — `CA-4: rechaza transición al mismo estado (X -> X)`.
- [ ] **T3.3** Conectar resolver `Mutation.cambiarEstadoPedido` (auth/rol + Zod + servicio + mapeo de errores de negocio).
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-3: transición válida actualiza y devuelve pedido`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-5: pedido inexistente devuelve NOT_FOUND`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-4: transición inválida devuelve BAD_USER_INPUT`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-4: mismo estado devuelve BAD_USER_INPUT`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-6: sin sesión devuelve UNAUTHENTICATED`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-6: rol no autorizado devuelve FORBIDDEN`.

## 4. Mapeo, shape y DataLoader (sin N+1)
- [ ] **T4.1** Centralizar mapeo DB<->GraphQL de estados y shape de pedido (`mesaId`, `items` con `productoId`, `subtotal`, `creadoEn` ISO).
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-1/CA-2: shape de pedido compatible con schema`.
- [ ] **T4.2** Asegurar que `Pedido.mesa` e `ItemPedido.producto` se resuelvan con loaders por request (sin fetch por item).
  - Test asociado: `tests/graphql/pedidos.loaders.test.ts` — `CA-8: consulta pedidos con mesa e items.producto no produce N+1`.

## 5. Errores seguros e integración
- [ ] **T5.1** Verificar manejo de errores inesperados en `pedidos` y `cambiarEstadoPedido` (sin filtrar detalles).
  - Test asociado: `tests/graphql/pedidos.test.ts` — `CA-7: error inesperado devuelve INTERNAL_SERVER_ERROR genérico`.
  - Test asociado: `tests/graphql/cambiarEstadoPedido.test.ts` — `CA-7: error inesperado devuelve INTERNAL_SERVER_ERROR genérico`.
- [ ] **T5.2** Agregar integración HTTP `POST /graphql` para listado/filtrado y cambio de estado.
  - Test asociado: `tests/integration/pedidos.integration.test.ts` — `CA-1/CA-2/CA-3`.

## 6. Verificación final
- [ ] **T6.1** Ejecutar tests nuevos F6 y luego regresión relevante (F4/F5/pedidos GraphQL).
  - Cubre: `CA-1` a `CA-8`.
- [ ] **T6.2** Ejecutar `npm run typecheck` y `npm run lint`.
  - Cubre: calidad/tipado estricto.
- [ ] **T6.3** Verificación manual con queries/mutations usando variables (sin interpolación).
  - Cubre: `CA-2`, `CA-3`, seguridad operativa.

## Definición de terminado (F6)
- `CA-1` a `CA-8` cubiertos por tests automatizados nuevos en verde.
- Sin `any`, sin SQL concatenado, sin N+1 en relaciones de pedido.
- `UNAUTHENTICATED`/`FORBIDDEN`/`BAD_USER_INPUT`/`NOT_FOUND`/`INTERNAL_SERVER_ERROR` aplicados según corresponda.
- Sin regresiones en F4/F5.