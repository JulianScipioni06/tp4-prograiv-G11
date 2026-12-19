# Propuesta: F10 — DataLoaders por request (N+1)

## Objetivo
Agregar `src/graphql/loaders.ts` con DataLoaders instanciados por request para eliminar consultas N+1 al resolver relaciones GraphQL, reutilizando SQL parametrizado existente y manteniendo el contrato/seguridad actual.

## Alcance
- Definir loaders por request para:
  - `Producto` por `id` (usado por `Query.producto` y `ItemPedido.producto`).
  - `Mesa` por `id` (usado por `Pedido.mesa`).
  - `Pedido`s por `mesaId` considerando argumentos de `Mesa.pedidos(estado, paginacion)` (usado por `Mesa.pedidos`).
- Integrar los loaders en `crearContexto` (`src/graphql/contexto.ts`) para que cada request reciba una instancia nueva (caché aislada por request).
- Integrar el uso de loaders en resolvers de campo/queries correspondientes (`Pedido.mesa`, `Mesa.pedidos`, `ItemPedido.producto` y `Query.producto` donde aplique) sin cambiar el SDL.
- Mantener consultas SQL parametrizadas (`$1` / `ANY($1::int[])`) y delegación a `services/`/db existente.
- Manejo seguro de errores: IDs inexistentes resuelven a `null` o lista vacía según el tipo GraphQL; fallas internas no exponen detalles.

## Fuera de alcance
- Cambios de esquema GraphQL (SDL) y `npm run codegen`.
- Cambios de frontend/UI.
- Paginación global nueva fuera de la ya definida en SDL (`PaginacionInput` existente).
- Cache compartida entre requests, cache persistente o invalidación distribuida.
- Refactors no relacionados en servicios REST.

## Contexto observado
- `src/graphql/loaders.ts` ya existe con `productosPorId` y `mesasPorId` usando `DataLoader` y SQL batcheado (`ANY($1::int[])`), pero no incluye pedidos por mesa.
- `src/graphql/contexto.ts` ya instancia `crearLoaders()` por request y lo expone en el contexto.
- `src/graphql/resolvers/index.ts` actualmente no registra resolvers de campo para `Pedido.mesa`, `Mesa.pedidos` ni `ItemPedido.producto`; la integración de uso de loaders forma parte de este cambio.
- El esquema expone `Mesa.pedidos(estado: EstadoPedido, paginacion: PaginacionInput): [Pedido!]!`, `Pedido.mesa: Mesa` e `ItemPedido.producto: Producto!`.

## Riesgos / decisiones
- `Mesa.pedidos` recibe argumentos (`estado`, `paginacion`): la clave del loader debe incluir estos argumentos normalizados para no mezclar resultados; el batching agrupa cargas del mismo campo/argumentos dentro del mismo request.
- El modelo de datos de pedidos/mesa debe mapearse de forma consistente con resolvers existentes (IDs numéricos en DB, IDs string en GraphQL).
- Los loaders no deben ocultar errores internos: si la consulta falla, el error se propaga y `formatError` lo normaliza a `INTERNAL_SERVER_ERROR` genérico.

## Criterios de aceptación

### CA-1 - Batching por request en relaciones N+1
- **Dado** una operación GraphQL que solicita `Pedido.mesa` para N pedidos, o `Mesa.pedidos(...)` para N mesas, o `ItemPedido.producto`/producto por id para N ítems/productos en el mismo request
- **Cuando** se ejecuta la operación
- **Entonces** el resolver usa el DataLoader correspondiente desde `context.loaders` (no consultas directas por elemento)
- **Y** las consultas SQL de cada relación se agrupan en lote por request (por ejemplo una consulta con `ANY($1::int[])` o una consulta agrupada por ids de mesa para el mismo conjunto de argumentos), evitando el patrón N+1.

### CA-2 - Caché aislada por request
- **Dado** dos requests GraphQL independientes que consultan el mismo producto/mesa/pedidos de mesa
- **Cuando** se ejecuta el primer request y luego el segundo
- **Entonces** cada request obtiene su propia instancia de loaders desde `crearContexto`
- **Y** la caché de DataLoader del primer request no se reutiliza en el segundo (el segundo request vuelve a consultar la fuente de datos).

### CA-3 - Prueba de conteo de queries SQL (N+1)
- **Dado** un set de datos con múltiples pedidos/mesas/productos relacionados y un spy/mock del ejecutor SQL (`db.query`/pool)
- **Cuando** se ejecuta una query GraphQL que dispara la resolución de `Pedido.mesa`, `Mesa.pedidos` y productos por id para múltiples padres
- **Entonces** el conteo de consultas SQL para cada relación batcheada es constante/batcheado (no proporcional a N por elemento)
- **Y** el test falla si se vuelve al patrón N+1 (una query por id/por mesa).

### CA-4 - IDs inexistentes devuelven valor nulo/vacío seguro
- **Dado** IDs válidos en formato pero inexistentes en la base (producto, mesa o mesa sin pedidos)
- **Cuando** se resuelven `Pedido.mesa`, `Mesa.pedidos` o `producto` por id mediante loaders
- **Entonces** `Pedido.mesa` devuelve `null` si la mesa referenciada no existe
- **Y** `Mesa.pedidos` devuelve `[]` cuando la mesa no tiene pedidos para el filtro/paginación solicitados
- **Y** la resolución de producto por id inexistente devuelve `null` (o el comportamiento nulo definido por el campo) sin lanzar error interno ni devolver datos inventados.

### CA-5 - Errores internos no expuestos
- **Dado** una falla interna al ejecutar un batch del loader (por ejemplo error de base de datos)
- **Cuando** se ejecuta una operación GraphQL que usa el loader afectado
- **Entonces** la respuesta GraphQL contiene `extensions.code = "INTERNAL_SERVER_ERROR"` y mensaje genérico `Error interno del servidor`
- **Y** la respuesta no incluye SQL, stack trace, nombres de tablas/columnas ni mensajes internos originales
- **Y** la normalización la realiza `formatError`/`formatearError` global, sin `try/catch` que reenvíe el error crudo.

## Códigos de error esperados
| Caso | `extensions.code` | Mensaje / resultado |
|---|---|---|
| Carga batch exitosa con entidad inexistente | (sin error) | `null` o `[]` según el campo (CA-4) |
| Entrada/ID inválido manejado por resolver/validación existente | `BAD_USER_INPUT` | Mensaje claro en castellano (sin cambios de contrato) |
| Falla interna en loader/DB | `INTERNAL_SERVER_ERROR` | `Error interno del servidor`, sin detalles internos |
