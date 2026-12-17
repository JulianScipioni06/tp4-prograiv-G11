# Bitácora de Uso de IA — `tp4-prograiv-G11`

## Entrada 1 — Implementación base de F4 (`crearPedido`) con validación Zod, servicio y DataLoaders
* **Qué se le pidió al agente:** Implementar la funcionalidad `crearPedido` (F4) siguiendo TDD en fase verde, respetando la arquitectura del proyecto (validación de entrada con Zod y `BAD_USER_INPUT`, reglas de negocio y cálculo de totales/subtotales en el servicio, carga por lotes con DataLoader para evitar consultas `N+1` y manejo genérico de errores `INTERNAL_SERVER_ERROR` sin exponer detalles internos) y sin modificar tests existentes.
* **Qué devolvió:** Generó/actualizó `src/graphql/resolvers/index.ts`, `src/services/pedidos.service.ts`, `src/graphql/loaders.ts`, `src/graphql/contexto.ts`, `src/inicializar.ts` y `package-lock.json`, además de los tests en `tests/graphql/crearPedido.test.ts`.
* **Qué estaba mal o era inseguro:** El resolver incluía casteos forzados (`as unknown as never` / `as unknown as PedidoGql`) y un valor provisorio (`numero: 0`) para `mesa` antes de delegar al resolver de campo `Pedido.mesa` mediante `loaders.mesasPorId`, lo que requiere revisión de tipado estricto y claridad en la separación de responsabilidades.
* **Cómo se detectó (con qué test o en qué revisión):** Durante la revisión del código y del `diff` de `src/graphql/resolvers/index.ts` y `src/services/pedidos.service.ts`, y al ejecutar `docker compose exec app npx vitest run -t "F4 crearPedido"`.
* **Cómo se corrigió:** Se verificó el flujo de validación con Zod y `ErrorPedidoNegocio`, se validó el funcionamiento de los casos válidos (`CA-1`, `CA-2`) y del error interno genérico (`CA-5`), y se dejó planificado el refactor posterior para limpiar casteos y mejorar el tipado sin alterar los tests.

## Entrada 2 — Permisos insuficientes en `schema public` al inicializar la base en pruebas
* **Qué se le pidió al agente:** Preparar la inicialización de base/entorno necesaria para que las pruebas de `F4 crearPedido` corrieran contra PostgreSQL dentro del contenedor.
* **Qué devolvió:** Incorporó lógica de preparación/creación de tablas (como `CREATE TABLE IF NOT EXISTS mesas`) en `src/inicializar.ts` invocada durante la preparación de pruebas.
* **Qué estaba mal o era inseguro:** Ejecutar sentencias DDL (`CREATE TABLE IF NOT EXISTS`) en tiempo de ejecución/prueba usando el rol de aplicación `origen_app` (que no es superusuario y no tiene permiso `CREATE` sobre el schema `public` por defecto en PostgreSQL 15+) expone a fallos de permisos o acopla el runtime de la app a privilegios de creación de esquema en vez de gestionar el esquema en la inicialización de la base (`docker/initdb`).
* **Cómo se detectó (con qué test o en qué revisión):** Al correr `docker compose exec app npx vitest run -t "F4 crearPedido"`, falló en `prepararBase` (`tests/helpers.ts`) → `inicializarBase` (`src/inicializar.ts`) con el error `permission denied for schema public`.
* **Cómo se corrigió:** Se otorgaron los permisos correspondientes sobre el schema `public` (y tablas/secuencias) al rol `origen_app` en la base `origen` desde el usuario `postgres` para destrabar las pruebas, quedando pendiente evaluar mover el DDL a los scripts de inicialización de la base.

## Entrada 3 — Aserción `data: null` vs `undefined` en rechazos `BAD_USER_INPUT` del resolver (`CA-3` y `CA-4`)
* **Qué se le pidió al agente:** Revisar y ajustar las aserciones de `res.body.data` en los casos de rechazo (`CA-3` y `CA-4`) de `tests/graphql/crearPedido.test.ts` donde el servidor responde con `BAD_USER_INPUT` tras ejecutarse el resolver.
* **Qué devolvió:** Cambió las aserciones `expect(res.body.data).toBeUndefined()` a `expect(res.body.data).toBeNull()` en los casos de rechazo de `CA-3` y `CA-4`.
* **Qué estaba mal o era inseguro:** El agente aplicó `toBeNull()` de forma general en `CA-3`, incluyendo el caso de cantidad decimal (`cantidad: 1.5`), donde GraphQL rechaza el valor antes de ejecutar el resolver por coerción/validación de tipo `Int!` y devuelve `undefined` en `res.body.data`.
* **Cómo se detectó (con qué test o en qué revisión):** Al volver a ejecutar `docker compose exec app npx vitest run -t "F4 crearPedido"`, falló únicamente `CA-3: rechaza cantidad decimal/no entera` (`tests/graphql/crearPedido.test.ts:208`) con `AssertionError: expected undefined to be null`.
* **Cómo se corrigió:** Se restauró `expect(res.body.data).toBeUndefined()` en el caso de cantidad decimal (`1.5`), conservando `expect(res.body.data).toBeNull()` en los casos que llegan al resolver y fallan con `BAD_USER_INPUT`. Tras ese ajuste, los 12 tests de `F4 crearPedido` pasaron en verde.

## Entrada 4 — [Completar con falla 25–32 / hallazgo de seguridad o validación]
* **Qué se le pidió al agente:** [Completar qué tarea o revisión se pidió.]
* **Qué devolvió:** [Completar qué propuso o generó el agente.]
* **Qué estaba mal o era inseguro:** [Completar qué riesgo de seguridad, bug o falla 25–32 se identificó.]
* **Cómo se detectó (con qué test o en qué revisión):** [Completar en qué test o revisión de código se detectó.]
* **Cómo se corrigió:** [Completar cómo se resolvió y verificó.]

## Entrada 5 — [Completar con falla 25–32 / hallazgo adicional]
* **Qué se le pidió al agente:** [Completar qué tarea o revisión se pidió.]
* **Qué devolvió:** [Completar qué propuso o generó el agente.]
* **Qué estaba mal o era inseguro:** [Completar qué riesgo de seguridad, bug o falla 25–32 se identificó.]
* **Cómo se detectó (con qué test o en qué revisión):** [Completar en qué test o revisión de código se detectó.]
* **Cómo se corrigió:** [Completar cómo se resolvió y verificó.]
