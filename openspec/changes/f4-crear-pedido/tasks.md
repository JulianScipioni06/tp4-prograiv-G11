# Tareas: F4 — `crearPedido` (SDD + TDD)

> Regla: cada tarea de implementación se hace después de su test correspondiente (rojo -> verde). No modificar tests existentes para que pasen.

## 1. Preparación de contrato y tipos
- [ ] **T1.1** Verificar alineación del SDL de `crearPedido` con `schema.graphql` y regenerar tipos (`npm run codegen`) si hiciera falta.
  - Test asociado: `CA-1` / smoke de tipos — `tests/graphql/crearPedido.schema.test.ts` (o integración) valida que la mutación existe en el schema y acepta `NuevoPedidoInput`.
- [ ] **T1.2** Definir tipos internos de entrada/salida para el servicio GraphQL de pedidos (sin `any`), incluyendo mapeo de estado DB <-> GraphQL.
  - Test asociado: `CA-1` — `tests/unit/pedidos.mapeo.test.ts` cubre mapeo de estado inicial y forma de respuesta.

## 2. Validación Zod (resolver)
- [ ] **T2.1** Crear esquema Zod para `NuevoPedidoInput` (`mesaId` opcional/nullable entero positivo, `items` min 1 max 20).
  - Test asociado: `CA-3` — `tests/graphql/crearPedido.validation.test.ts`: rechaza `items` vacío con `BAD_USER_INPUT`.
- [ ] **T2.2** Agregar validación Zod de cada item (`productoId` entero positivo, `cantidad` entero 1..20).
  - Test asociado: `CA-3` — `tests/graphql/crearPedido.validation.test.ts`: rechaza `cantidad: 0` con `BAD_USER_INPUT`.
  - Test asociado: `CA-3` — `tests/graphql/crearPedido.validation.test.ts`: rechaza `cantidad: 21` con `BAD_USER_INPUT`.
  - Test asociado: `CA-3` — `tests/graphql/crearPedido.validation.test.ts`: rechaza más de 20 items con `BAD_USER_INPUT`.
- [ ] **T2.3** Mapear errores Zod a `GraphQLError` con `extensions.code = "BAD_USER_INPUT"` y mensaje claro en castellano.
  - Test asociado: `CA-3` — `tests/graphql/crearPedido.validation.test.ts`: verifica `extensions.code` y ausencia de stack trace/detalles internos.

## 3. Servicio de creación de pedido
- [ ] **T3.1** Implementar/adaptar función de servicio para crear pedido GraphQL recibiendo datos validados; cargar productos en batch por IDs parametrizados.
  - Test asociado: `CA-4` — `tests/unit/pedidos.crear.test.ts`: `productoId` inexistente lanza/retorna error de negocio mapeable a `BAD_USER_INPUT`.
- [ ] **T3.2** Validar existencia de `mesaId` cuando se informa (servicio/consulta dedicada; fuente de verdad de mesas).
  - Test asociado: `CA-4` — `tests/unit/pedidos.crear.test.ts`: `mesaId` inexistente produce rechazo de negocio.
- [ ] **T3.3** Calcular `precioUnitario` con `calcularPrecio()`, `subtotal` por ítem y `total` en servidor.
  - Test asociado: `CA-1` — `tests/unit/pedidos.crear.test.ts`: calcula total/subtotales correctamente desde precios de catálogo.
- [ ] **T3.4** Persistir pedido e items en transacción (rollback ante error) con consultas parametrizadas.
  - Test asociado: `CA-5` (integridad) — `tests/unit/pedidos.crear.test.ts`: ante fallo al insertar item no queda pedido parcial.
- [ ] **T3.5** Soportar creación sin `mesaId` (retiro en barra) con `mesa = null`.
  - Test asociado: `CA-2` — `tests/unit/pedidos.crear.test.ts`: crea pedido válido con `mesaId` null/undefined.

## 4. Resolver y contexto GraphQL
- [ ] **T4.1** Implementar resolver `Mutation.crearPedido` delgado: auth/rol -> Zod -> servicio -> respuesta.
  - Test asociado: `CA-1` — `tests/graphql/crearPedido.resolver.test.ts`: pedido válido con `mesaId` retorna `Pedido` con datos esperados.
  - Test asociado: `CA-2` — `tests/graphql/crearPedido.resolver.test.ts`: pedido válido sin `mesaId` retorna `mesa: null`.
- [ ] **T4.2** Mapear errores de negocio "no existe" a `GraphQLError` `BAD_USER_INPUT` en el resolver/capa GraphQL.
  - Test asociado: `CA-4` — `tests/graphql/crearPedido.resolver.test.ts`: producto inexistente => `BAD_USER_INPUT`.
  - Test asociado: `CA-4` — `tests/graphql/crearPedido.resolver.test.ts`: mesa inexistente => `BAD_USER_INPUT`.
- [ ] **T4.3** Asegurar que errores inesperados no se filtran (formateador global) y que el resolver no captura/expone internos.
  - Test asociado: `CA-5` — `tests/graphql/crearPedido.resolver.test.ts`: error inesperado => `INTERNAL_SERVER_ERROR` genérico sin detalle.

## 5. DataLoaders (sin N+1)
- [ ] **T5.1** Agregar `loaders` al `ContextoGraphQL` e instanciarlos por request en `crearContexto`.
  - Test asociado: `CA-1` — `tests/graphql/loaders.context.test.ts`: el contexto crea loaders nuevos por request.
- [ ] **T5.2** Implementar `productosPorId` DataLoader con consulta batch parametrizada.
  - Test asociado: `CA-1` — `tests/graphql/pedido.loaders.test.ts`: resolver de `ItemPedido.producto` usa loader (sin N+1).
- [ ] **T5.3** Implementar `mesasPorId` DataLoader con consulta batch parametrizada.
  - Test asociado: `CA-1` — `tests/graphql/pedido.loaders.test.ts`: resolver de `Pedido.mesa` usa loader y devuelve null cuando no hay mesa (`CA-2`).
- [ ] **T5.4** Conectar field resolvers `Pedido.mesa` e `ItemPedido.producto` al loader.
  - Test asociado: `CA-1` — `tests/integration/crearPedido.integration.test.ts`: consulta de creación + selección de campos anidados no dispara N+1 (assert por cantidad de queries/spies).

## 6. Integración HTTP/GraphQL
- [ ] **T6.1** Test de integración HTTP `POST /graphql` para creación válida con mesa.
  - Test asociado: `CA-1` — `tests/integration/crearPedido.integration.test.ts`.
- [ ] **T6.2** Test de integración HTTP para retiro en barra (sin mesa).
  - Test asociado: `CA-2` — `tests/integration/crearPedido.integration.test.ts`.
- [ ] **T6.3** Test de integración para validación/recurso inexistente.
  - Test asociado: `CA-3`, `CA-4` — `tests/integration/crearPedido.integration.test.ts`.

## 7. Verificación final
- [ ] **T7.1** Ejecutar tests relevantes (unitarios/integración GraphQL) y luego suite completa.
  - Cubre: `CA-1` a `CA-5`.
- [ ] **T7.2** Ejecutar `npm run lint` y `npm run typecheck` (o comandos equivalentes del repo) y corregir issues.
  - Cubre: calidad/regresión general.
- [ ] **T7.3** Verificación manual con operación GraphQL usando variables (sin interpolación de input en la query).
  - Cubre: `CA-1`, `CA-2`, seguridad de uso de variables.

## Definición de terminado (F4)
- Criterios `CA-1` a `CA-5` cubiertos por tests automatizados que pasan.
- Sin uso de `any`.
- Sin N+1 en resolución de `Pedido.mesa` e `ItemPedido.producto`.
- Errores de cliente con `BAD_USER_INPUT`; fallas inesperadas como `INTERNAL_SERVER_ERROR` genérico.
- SQL parametrizado y cálculos de precio/total solo en servidor/servicios.
