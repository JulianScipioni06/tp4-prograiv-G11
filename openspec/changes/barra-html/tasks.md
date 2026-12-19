# Tareas: `barra.html` (SDD + TDD)

> Regla: primero tests (rojo), luego implementación mínima (verde). No modificar tests existentes.

## 1. Base de vista y transporte GraphQL
- [ ] **T1.1** Crear `public/js/graphql.js` con helper `graphqlRequest(query, variables, options)` que use `fetch('/graphql')` (POST JSON, credentials incluidas) y normalice errores GraphQL/red.
  - Test asociado: `tests/frontend/graphql.client.test.ts` — `CA-1/CA-3: envía query y variables a /graphql y retorna data`.
  - Test asociado: `tests/frontend/graphql.client.test.ts` — `CA-5: propaga código GraphQL para manejo de UI`.
- [ ] **T1.2** Crear estructura mínima `public/barra.html` (contenedor de error, contenedor de lista, estado vacío) y `public/js/barra.js`.
  - Test asociado: `tests/frontend/barra.render.test.ts` — `CA-2: renderiza estructura base de la vista`.

## 2. Carga inicial y render (CA-1, CA-2, CA-6)
- [ ] **T2.1** Implementar query única de pedidos activos (`PENDIENTE` y `EN_PREPARACION` con alias en una sola operación) incluyendo `mesa` e `items.producto`.
  - Test asociado: `tests/frontend/barra.carga.test.ts` — `CA-1: carga inicial realiza una sola request GraphQL`.
- [ ] **T2.2** Renderizar pedidos activos con mesa e ítems (cantidad + nombre producto) usando DOM seguro (`textContent`).
  - Test asociado: `tests/frontend/barra.render.test.ts` — `CA-1: muestra items y mesa en la carga inicial`.
  - Test asociado: `tests/frontend/barra.render.test.ts` — `CA-6: no usa innerHTML para datos dinámicos`.
- [ ] **T2.3** Renderizar acciones por estado (`PENDIENTE`: Preparar/Cancelar; `EN_PREPARACION`: Marcar listo).
  - Test asociado: `tests/frontend/barra.render.test.ts` — `CA-2: botones correctos según estado`.

## 3. Mutaciones de estado (CA-3)
- [ ] **T3.1** Implementar acción "Preparar" (`PENDIENTE -> EN_PREPARACION`) y "Marcar listo" (`EN_PREPARACION -> LISTO`) con `cambiarEstadoPedido`.
  - Test asociado: `tests/frontend/barra.acciones.test.ts` — `CA-3: click en Preparar envía mutation con variables correctas`.
  - Test asociado: `tests/frontend/barra.acciones.test.ts` — `CA-3: click en Marcar listo envía mutation con variables correctas`.
- [ ] **T3.2** Implementar acción "Cancelar" (`PENDIENTE -> CANCELADO`) y refresco/actualización de UI tras éxito.
  - Test asociado: `tests/frontend/barra.acciones.test.ts` — `CA-3: cancelar pedido pendiente actualiza la UI`.
- [ ] **T3.3** Deshabilitar botones durante la mutación para evitar doble envío.
  - Test asociado: `tests/frontend/barra.acciones.test.ts` — `CA-3: deshabilita acciones mientras la mutation está en curso`.

## 4. Polling y errores (CA-4, CA-5)
- [ ] **T4.1** Implementar polling cada 10s reutilizando la función de carga.
  - Test asociado: `tests/frontend/barra.polling.test.ts` — `CA-4: refresca cada 10 segundos`.
- [ ] **T4.2** Manejar errores de carga/mutación mostrando mensaje con `textContent` y preservando lista previa.
  - Test asociado: `tests/frontend/barra.errores.test.ts` — `CA-5: error en polling muestra mensaje y conserva pedidos renderizados`.
  - Test asociado: `tests/frontend/barra.errores.test.ts` — `CA-5: error en mutation muestra mensaje y re-habilita controles`.
- [ ] **T4.3** Mapear errores GraphQL comunes (`UNAUTHENTICATED`, `FORBIDDEN`, `INTERNAL_SERVER_ERROR`) a mensajes claros.
  - Test asociado: `tests/frontend/barra.errores.test.ts` — `CA-5: muestra mensaje claro según código de error`.

## 5. Verificación
- [ ] **T5.1** Ejecutar tests frontend de F6-barra y regresión relevante.
  - Cubre: `CA-1` a `CA-6`.
- [ ] **T5.2** Verificación manual en navegador: carga inicial, acciones, polling 10s, desconexión/errores.
  - Cubre: `CA-1` a `CA-5`.

## Definición de terminado
- `CA-1` a `CA-6` cubiertos por tests automatizados nuevos en verde.
- `barra.html` usa `public/js/graphql.js` para todas las operaciones GraphQL.
- Sin `innerHTML` para datos/mensajes dinámicos.
- Polling cada 10s activo y manejo de errores sin perder estado visible.