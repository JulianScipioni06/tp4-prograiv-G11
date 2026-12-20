# Propuesta: F4 — `crearPedido`

## Objetivo
Implementar la mutación GraphQL `crearPedido(input: NuevoPedidoInput!): Pedido!` para registrar pedidos desde la API GraphQL, reutilizando la lógica de negocio y persistencia existente en `services/`, con validación estricta, cálculo de precios en servidor y manejo seguro de errores.

## Alcance
- Definir/confirmar el contrato SDL de `ItemPedidoInput`, `NuevoPedidoInput` y `Mutation.crearPedido` (ya presente en `schema.graphql`; la implementación debe respetarlo).
- Agregar validación Zod en el resolver de mutación para la entrada (`mesaId`, `items`, `productoId`, `cantidad`).
- Crear pedido válido con `mesaId` (pedido de mesa) y sin `mesaId` (retiro en barra).
- Rechazar cantidades fuera de rango, listas de ítems vacías o demasiado grandes, y referencias inexistentes (`productoId` / `mesaId`).
- Calcular precio unitario, subtotales y total en servidor usando `calcularPrecio()`/servicios; nunca confiar en valores enviados por el cliente.
- Resolver relaciones (`Pedido.mesa`, `ItemPedido.producto`) sin N+1 mediante `DataLoader` por request.
- Mapear errores de validación de negocio a GraphQL con `extensions.code` controlado; no exponer detalles internos.

## Fuera de alcance
- Cambios de UI/frontend.
- Modificar la semántica de otras mutaciones/queries (salvo wiring mínimo necesario del resolver/contexto).
- Cambios de esquema de base de datos no requeridos por F4 (si se necesita soporte de `mesaId`, se documenta como dependencia técnica en `design.md`).
- Implementación de autenticación completa; se asume el `contexto`/sesión existente. La política de rol se define en diseño y se valida en el resolver.

## Contexto observado
- `src/graphql/schema.graphql` ya declara `crearPedido`, `NuevoPedidoInput` (`mesaId: Int`, `items: [ItemPedidoInput!]!`) e `ItemPedidoInput` (`productoId: ID!`, `cantidad: Int!`).
- `src/services/pedidos.service.ts` calcula precios con `calcularPrecio()` y usa consultas parametrizadas, pero su contrato REST actual (mesa/cliente/estado texto) no coincide 1:1 con el contrato GraphQL.
- No existe tabla `mesas` en `docker/initdb/01-esquema.sql`; la validación de `mesaId` inexistente requiere una estrategia explícita (ver `design.md`).
- El formateador de errores (`src/graphql/seguridad.ts`) ya oculta detalles internos y devuelve `INTERNAL_SERVER_ERROR` genérico por defecto.

## Riesgos / decisiones a confirmar en diseño
- Mapeo entre estados GraphQL (`PENDIENTE`, etc.) y estados persistidos (`abierto`, etc.).
- Representación de `mesaId` frente al modelo actual (`pedidos.mesa` texto) y fuente de verdad para existencia de mesa.
- Política de autorización de `crearPedido` (roles permitidos) alineada con AGENTS.md.
