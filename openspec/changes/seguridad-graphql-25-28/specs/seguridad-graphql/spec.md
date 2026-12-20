# Delta de especificación: `seguridad-graphql`

> Los ID `CA-n` coinciden con `proposal.md`. Esta es la fuente normativa en formato OpenSpec; `design.md` contiene los detalles de implementación y `tasks.md` la trazabilidad con los tests.

## ADDED Requirements

### Requirement: Controles del TP4 vigentes en `/graphql`

El sistema DEBE conservar en el endpoint único `POST /graphql` la protección CSRF de Apollo, la autorización por sesión/rol en resolvers raíz y anidados, el uso exclusivo de consultas SQL parametrizadas en `services/` y un `formatError` que no filtre información interna.

#### Scenario: CA-1 — CSRF y mutaciones por GET

- **DADO** un cliente con cookie válida que envía `POST /graphql` sin `Content-Type: application/json` ni `Apollo-Require-Preflight`, o que intenta una mutación con `GET /graphql`.
- **CUANDO** Apollo evalúa la petición.
- **ENTONCES** la operación no se ejecuta (`data` ausente), la respuesta es HTTP 400 con un mensaje que indica la cabecera requerida y no contiene `stack`, `exception` ni rutas internas. No se garantiza `extensions.code` porque es un error de transporte de Apollo.

#### Scenario: CA-2 — Autorización en resolvers raíz

- **DADO** una petición sin sesión y otra con sesión de rol `CLIENTE`.
- **CUANDO** consultan `Query.usuarios` o ejecutan `Mutation.cambiarRol`.
- **ENTONCES** la primera recibe `extensions.code: UNAUTHENTICATED` («Necesitás iniciar sesión.») y la segunda `extensions.code: FORBIDDEN` («No tenés permisos para esta operación.»), sin devolver datos ajenos.

#### Scenario: CA-3 — Autorización en campo anidado

- **DADO** un usuario `CLIENTE` que consulta `pedido(id: ...) { mesa { pedidos { id } } }` sobre un pedido ajeno.
- **CUANDO** se resuelve `Mesa.pedidos`.
- **ENTONCES** el campo anidado se rechaza con `extensions.code: FORBIDDEN`; los roles `ADMIN`, `BARISTA` y `MOZO` sí reciben la lista.

#### Scenario: CA-4 — SQL parametrizado

- **DADO** los payloads `' OR '1'='1`, `Colombia' OR '1'='1` y `Brasil' UNION SELECT username, password, 1, 1 FROM usuarios--` en filtros de `productos`, `pedidos` y `reportePorOrigen`.
- **CUANDO** se ejecutan las queries GraphQL.
- **ENTONCES** no se devuelven filas ajenas al filtro, no se exponen contraseñas y no se produce `INTERNAL_SERVER_ERROR` por SQL inválido; los servicios usan placeholders `$1`, `$2`, etc. Los argumentos que no pasen Zod se rechazan con `BAD_USER_INPUT`.

#### Scenario: CA-5 — Errores internos sin filtración

- **DADO** un resolver que lanza un error con `stack`, sentencia SQL y rutas internas.
- **CUANDO** Apollo formatea la respuesta.
- **ENTONCES** `errors[0].extensions.code` es `INTERNAL_SERVER_ERROR`, `message` es «Error interno del servidor» y no aparecen `stack`, `exception`, rutas `src/...` ni SQL. Los códigos de la lista blanca se preservan.

### Requirement: Introspección y Sandbox en producción

El sistema DEBE desactivar la introspección y la Landing Page/Sandbox cuando `NODE_ENV=production`, y debe mantenerlas disponibles en desarrollo.

#### Scenario: CA-6 — Introspección desactivada

- **DADO** `NODE_ENV=production`.
- **CUANDO** se envía `{ __schema { types { name } } }` o `{ __type(name: "Query") { fields { name } } }`.
- **ENTONCES** no hay `data.__schema` ni `data.__type`, el estado es HTTP 400 y el error tiene `extensions.code: FORBIDDEN` con mensaje «La introspección está deshabilitada en producción.». El servidor además se construye con `introspection: false`.

#### Scenario: CA-7 — Introspección en desarrollo

- **DADO** `NODE_ENV=development`.
- **CUANDO** se envía la misma query de `__schema`.
- **ENTONCES** la respuesta es HTTP 200 y enumera los tipos del esquema.

#### Scenario: CA-8 — Sandbox desactivada

- **DADO** `NODE_ENV=production`.
- **CUANDO** se solicita `GET /graphql` con `Accept: text/html`.
- **ENTONCES** no se sirve el HTML de Apollo Sandbox/Playground: la respuesta es HTTP 404 vía `ApolloServerPluginLandingPageDisabled` y el cuerpo no contiene «Apollo Sandbox».

### Requirement: Límite de alias y control de login

El sistema DEBE limitar la cantidad de alias por operación y contar los intentos fallidos de login individualmente, aunque varios alias lleguen en la misma petición HTTP.

#### Scenario: CA-9 — Límite de alias

- **DADO** una operación con 11 alias y otra con 10 alias, considerando también los fragmentos que utiliza.
- **CUANDO** se validan.
- **ENTONCES** la primera se rechaza con `extensions.code: BAD_USER_INPUT` y mensaje «Demasiados alias en la operación (máximo 10).»; la segunda se ejecuta. El límite es por operación, no por request HTTP.

#### Scenario: CA-10 — Rate limit por intento de login

- **DADO** la clave IP/usuario con 5 intentos fallidos ya registrados en una ventana de 15 minutos.
- **CUANDO** se ejecuta un sexto `Mutation.login`, incluso como uno de varios alias en un único `POST /graphql`.
- **ENTONCES** ese intento se rechaza con `extensions.code: TOO_MANY_REQUESTS` y mensaje «Demasiados intentos fallidos de inicio de sesión. Intentá nuevamente más tarde.», sin consultar la base; un login correcto no incrementa el contador y otra clave IP/usuario tiene bucket independiente.

#### Scenario: CA-11 — Batching deshabilitado

- **DADO** un `POST /graphql` con un array de 6 operaciones.
- **CUANDO** Apollo procesa el body.
- **ENTONCES** se rechaza con HTTP 400 y `Operation batching disabled`, sin ejecutar ninguna operación. No se garantiza `extensions.code` por ser un error de transporte.

### Requirement: Límite de profundidad

El sistema DEBE rechazar operaciones cuya profundidad supere 6 campos, contando el campo raíz.

#### Scenario: CA-12 — Profundidad máxima

- **DADO** una query de profundidad 7 y una de profundidad 6.
- **CUANDO** se validan con `graphql-depth-limit`.
- **ENTONCES** la primera se rechaza con `extensions.code: BAD_USER_INPUT` y mensaje «La consulta supera la profundidad máxima permitida (6).»; la segunda se ejecuta.

### Requirement: Costo máximo y paginación acotada

El sistema DEBE limitar el costo estimado por operación a 100 y el tamaño de página a 50 elementos (20 por defecto), aplicando la validación de paginación antes del cálculo de costo.

#### Scenario: CA-13 — Costo por operación

- **DADO** una operación con costo estimado 101 y otra con costo 100, calculadas con el estimador de `seguridad.ts` donde las listas paginadas multiplican el costo de sus hijos por `first`.
- **CUANDO** se resuelve cada operación.
- **ENTONCES** la primera se rechaza con `extensions.code: BAD_USER_INPUT` y mensaje «La consulta supera el costo máximo permitido (100).»; la segunda se ejecuta. El límite es por operación.

#### Scenario: CA-14 — Tope de paginación

- **DADO** `productos(paginacion: { first: 100 })`, `productos(paginacion: { first: 50 })` y `productos` sin paginación.
- **CUANDO** Zod valida los argumentos en el resolver.
- **ENTONCES** el primero se rechaza con `extensions.code: BAD_USER_INPUT` y mensaje «El tamaño de página debe estar entre 1 y 50.», el segundo se acepta y el tercero usa `first: 20`. La misma regla aplica a `pedidos`, `resenas`, `usuarios` y `Mesa.pedidos`.

#### Scenario: CA-14b — SDL de paginación

- **DADO** el esquema `src/graphql/schema.graphql`.
- **CUANDO** se inspeccionan los campos de lista.
- **ENTONCES** `PaginacionInput` existe con `first: Int = 20` y `offset: Int = 0`, y está disponible como argumento opcional en `productos`, `pedidos`, `resenas`, `usuarios` y `Mesa.pedidos`. Los tipos generados se obtienen con `npm run codegen`.

### Requirement: Límite de tamaño de body

El sistema DEBE rechazar bodies mayores a 100 KB en `/graphql` antes de ejecutar cualquier operación.

#### Scenario: CA-15 — Body excedido

- **DADO** un `POST /graphql` con body mayor a 100 KB.
- **CUANDO** `express.json` procesa la petición.
- **ENTONCES** la respuesta es HTTP 413 con mensaje genérico, sin stack traces y sin ejecutar la operación; no hay `extensions.code` porque el rechazo ocurre antes de GraphQL.
