# Propuesta: `seguridad-graphql-25-28`

**Estado:** propuesta lista para revisión/aprobación (SDD). No se escribió código ni tests.

> Nota de numeración: "fallas 25 a 28" se refiere a las protecciones propias de GraphQL listadas en `AGENTS.md`, **no** a los VUL-25..28 de `Informe-Vulnerabilidades.md` (que corresponden al TP4: cabeceras, base de datos, credenciales e IDOR).

## Resumen

Migrar y conservar en el endpoint único `POST /graphql` los controles ya corregidos del TP4 (CSRF, autorización por rol en resolvers raíz y anidados, consultas SQL parametrizadas hacia `services/` y `formatError` sin stack traces), y agregar las cuatro protecciones específicas de GraphQL:

- **Falla 25:** introspección y Sandbox/Playground desactivados cuando `NODE_ENV=production`.
- **Falla 26:** límite de alias por operación y rate limit de login contado **por intento de login** (no por request HTTP).
- **Falla 27:** profundidad máxima de 6 (`graphql-depth-limit`).
- **Falla 28:** costo/complejidad máxima por operación y tope de paginación.

## Motivación

`src/app.ts` ya tiene `csrfPrevention: true`, `introspection: !esProduccion`, `ApolloServerPluginLandingPageDisabled()` en producción, `formatError` y `express.json({ limit: '100kb' })`. Sin embargo, hoy no hay tests que demuestren que esos controles siguen vigentes después de la migración, y faltan los límites de alias, profundidad, costo y paginación. Un cliente puede hoy enviar una query arbitrariamente profunda o con cientos de alias en un solo `POST /graphql`, y el limitador de login actual vive en `POST /api/auth/login`, por lo que no protege la mutación `login` de GraphQL.

## Alcance

Incluye:

1. Verificación de los controles TP4 migrados a `/graphql`.
2. Configuración productiva de Apollo (introspección + landing page).
3. Reglas de validación y plugins de seguridad centralizados en `src/graphql/seguridad.ts`.
4. Limitador de intentos fallidos de `login` invocado desde el resolver, no desde middleware HTTP.
5. SDL de paginación y su validación con Zod en los resolvers.
6. Tests Vitest (unitarios sobre helpers de seguridad, `server.executeOperation` e integración HTTP con Supertest).

Fuera de alcance (se tratará en `29-32`): sugerencias de esquema (`hideSchemaDetailsFromClientErrors`), `DataLoader` para N+1, autorización completa de todos los resolvers de negocio aún no migrados y cobertura Playwright E2E.

## Criterios de aceptación

### Controles TP4 migrados

#### CA-1: CSRF y bloqueo de mutaciones por GET en `/graphql`

- **Dado** un cliente con cookie de sesión válida que envía una petición a `POST /graphql` sin `Content-Type: application/json` y sin `Apollo-Require-Preflight`, o que intenta ejecutar una mutación mediante `GET /graphql`.
- **Cuando** Apollo evalúa la petición.
- **Entonces** la operación **no se ejecuta**, la respuesta no contiene `data`, el estado es `400` y el mensaje indica la cabecera requerida; la respuesta no incluye `stack`, `exception` ni rutas de archivos.
- **Código esperado:** sin `extensions.code` garantizado (error de transporte propio de Apollo); el contrato verificable es HTTP 400 + mensaje controlado + ausencia de stack.

#### CA-2: Autorización en resolvers raíz

- **Dado** una petición sin sesión y otra con sesión de rol `CLIENTE`.
- **Cuando** se consulta `Query.usuarios` o se ejecuta `Mutation.cambiarRol`.
- **Entonces** la sin sesión recibe `UNAUTHENTICATED` con mensaje «Necesitás iniciar sesión.» y la de rol `CLIENTE` recibe `FORBIDDEN` con mensaje «No tenés permisos para esta operación.»; en ningún caso se devuelven datos de otros usuarios.
- **Código esperado:** `UNAUTHENTICATED` / `FORBIDDEN`.

#### CA-3: Autorización en campos anidados sensibles

- **Dado** un usuario autenticado con rol `CLIENTE` y una query que pide `pedido(id: ...) { mesa { pedidos { id } } }` de un pedido ajeno.
- **Cuando** se resuelve el campo anidado `Mesa.pedidos`.
- **Entonces** el campo se rechaza con `FORBIDDEN` aunque el nodo `Pedido` haya sido accesible; un `ADMIN`, `BARISTA` o `MOZO` sí obtiene la lista.
- **Código esperado:** `FORBIDDEN`.

#### CA-4: SQL parametrizado desde GraphQL

- **Dado** los payloads `' OR '1'='1`, `Colombia' OR '1'='1` y `Brasil' UNION SELECT username, password, 1, 1 FROM usuarios--` enviados en `productos(filtro: ...)`, `reportePorOrigen` y filtros de pedidos.
- **Cuando** se ejecutan las queries.
- **Entonces** no aparecen filas ajenas al filtro, no se filtran contraseñas y no se produce un error `INTERNAL_SERVER_ERROR` por SQL inválido; los servicios siguen usando consultas con `$1`, `$2`, etc.
- **Código esperado:** ninguno en caso de éxito; `BAD_USER_INPUT` si el tipo del argumento no supera la validación de Zod.

#### CA-5: `formatError` sin filtraciones

- **Dado** un resolver que lanza un `Error` con `stack`, texto SQL y datos internos.
- **Cuando** se serializa la respuesta GraphQL.
- **Entonces** `errors[0].extensions.code` es `INTERNAL_SERVER_ERROR`, `message` es «Error interno del servidor» y no aparecen `stack`, `exception`, rutas `src/...` ni sentencias SQL. Los códigos de la lista blanca se conservan sin modificar.
- **Código esperado:** `INTERNAL_SERVER_ERROR`.

### Falla 25 — Introspección y Sandbox

#### CA-6: Introspección desactivada en producción

- **Dado** `NODE_ENV=production`.
- **Cuando** se envía `{ __schema { types { name } } }` o `{ __type(name: "Query") { fields { name } } }` a `POST /graphql`.
- **Entonces** la respuesta no contiene `data.__schema` ni `data.__type`, el estado es `400` y el error indica que la introspección está deshabilitada; además `introspection: false` está configurado en el `ApolloServer`.
- **Código esperado:** `FORBIDDEN` (regla propia de validación; no se depende del código interno de Apollo).

#### CA-7: Introspección disponible en desarrollo

- **Dado** `NODE_ENV=development`.
- **Cuando** se envía la misma query de `__schema`.
- **Entonces** la respuesta es `200` y lista los tipos del esquema.
- **Código esperado:** ninguno (éxito).

#### CA-8: Landing Page/Sandbox desactivada en producción

- **Dado** `NODE_ENV=production`.
- **Cuando** se hace `GET /graphql` con `Accept: text/html`.
- **Entonces** no se sirve el HTML de Apollo Sandbox/Playground (se responde `404` mediante `ApolloServerPluginLandingPageDisabled`), y el cuerpo no contiene «Apollo Sandbox».
- **Código esperado:** sin código GraphQL (HTTP 404).

### Falla 26 — Alias y rate limit por intento de login

#### CA-9: Límite de alias por operación

- **Dado** una operación con 11 campos con alias y otra con exactamente 10.
- **Cuando** se validan ambas.
- **Entonces** la de 11 se rechaza con mensaje «Demasiados alias en la operación (máximo 10).» y la de 10 se ejecuta. El conteo es **por operación**, incluyendo fragmentos usados, y no por request HTTP.
- **Código esperado:** `BAD_USER_INPUT`.

#### CA-10: Rate limit contado por intento de login

- **Dado** el mismo par IP/usuario, una ventana de 15 minutos y un máximo de 5 intentos fallidos.
- **Cuando** se envían 6 intentos fallidos de `Mutation.login` —incluso si los 6 van como alias dentro de un único `POST /graphql`—.
- **Entonces** los primeros 5 responden `UNAUTHENTICATED` y el sexto `TOO_MANY_REQUESTS` con mensaje «Demasiados intentos fallidos de inicio de sesión. Intentá nuevamente más tarde.»; un login correcto no consume el contador, y otra IP o usuario tiene su propio contador.
- **Código esperado:** `TOO_MANY_REQUESTS`.

#### CA-11: Batching deshabilitado

- **Dado** un `POST /graphql` cuyo body es un array de 6 operaciones.
- **Cuando** Apollo procesa el body.
- **Entonces** se rechaza con `Operation batching disabled` y no se ejecuta ninguna operación (`allowBatchedHttpRequests: false`, valor por defecto de Apollo 4).
- **Código esperado:** sin `extensions.code` garantizado (error de transporte Apollo); HTTP 400.

### Falla 27 — Profundidad

#### CA-12: Profundidad máxima 6

- **Dado** una query anidada de profundidad 7 y una equivalente de profundidad 6.
- **Cuando** se validan con `graphql-depth-limit`.
- **Entonces** la de 7 se rechaza con «La consulta supera la profundidad máxima permitida (6).» y la de 6 se ejecuta. La profundidad se mide en campos, contando el campo raíz.
- **Código esperado:** `BAD_USER_INPUT`.

### Falla 28 — Costo y paginación

#### CA-13: Costo por operación

- **Dado** una query con costo estimado 101 y otra con costo 100, calculadas con el estimador de `seguridad.ts` (listas paginadas multiplican el costo de sus hijos).
- **Cuando** se resuelve la operación.
- **Entonces** la primera se rechaza con «La consulta supera el costo máximo permitido (100).» y la segunda se ejecuta. El límite se aplica **por operación**, no por request.
- **Código esperado:** `BAD_USER_INPUT`.

#### CA-14: Tope de paginación

- **Dado** `productos(paginacion: { first: 100 })`, `productos(paginacion: { first: 50 })` y `productos` sin argumento de paginación.
- **Cuando** Zod valida los argumentos en el resolver.
- **Entonces** `first: 100` se rechaza con «El tamaño de página debe estar entre 1 y 50.», `first: 50` se acepta y la omisión usa `first: 20` por defecto; lo mismo aplica a `pedidos`, `resenas`, `usuarios` y `Mesa.pedidos`.
- **Código esperado:** `BAD_USER_INPUT`.

#### CA-15: Límite de body

- **Dado** un `POST /graphql` con un body mayor a 100 KB.
- **Cuando** `express.json` procesa la petición.
- **Entonces** la respuesta es HTTP 413 con un mensaje genérico, sin stack traces y sin ejecutar la operación.
- **Código esperado:** sin código GraphQL (HTTP 413).

## Matriz rápida de códigos

| Criterio | `extensions.code` | Estado HTTP observado |
| --- | --- | --- |
| CA-1, CA-11 | N/A (transporte Apollo) | 400 |
| CA-2 | `UNAUTHENTICATED`, `FORBIDDEN` | 200 con `errors` |
| CA-3 | `FORBIDDEN` | 200 con `errors` |
| CA-4 | `BAD_USER_INPUT` si falla el tipo | 200 / 400 |
| CA-5 | `INTERNAL_SERVER_ERROR` | 200 con `errors` |
| CA-6 | `FORBIDDEN` | 400 |
| CA-7 | N/A | 200 |
| CA-8 | N/A | 404 |
| CA-9, CA-12, CA-13, CA-14 | `BAD_USER_INPUT` | 400 en validación / 200 con `errors` en plugin-resolver |
| CA-10 | `TOO_MANY_REQUESTS` | 200 con `errors` |
| CA-15 | N/A | 413 |

## Riesgos / decisiones pendientes de aprobación

- El rate limit es en memoria por proceso (igual que el TP4). Si se despliega con múltiples réplicas, requiere un store compartido; queda documentado como limitación conocida.
- Se adoptan los umbrales `MAX_ALIAS=10`, `MAX_PROFUNDIDAD=6`, `MAX_COSTO=100`, `MAX_PAGINA=50`, `LOGIN_MAX_INTENTOS=5` y ventana de 15 min. Son configurables desde `seguridad.ts`, pero los tests fijan estos valores.
- La adición de `PaginacionInput` al SDL es un cambio compatible (argumentos opcionales con valor por defecto) pero obliga a regenerar `src/graphql/generated/types.ts` con `npm run codegen`.
