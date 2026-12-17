# Tareas: `seguridad-graphql-25-28`

Orden obligatorio: **spec aprobada → test en rojo → código mínimo en verde → typecheck → siguiente tarea**. No modificar tests existentes (`AGENTS.md`, regla de oro).

## 0. Preparación (sin código de producción)

- [ ] 0.1 Confirmar que `openspec/changes/seguridad-graphql-25-28/` está aprobado antes de pasar a 1.
- [ ] 0.2 Verificar dependencias: `graphql-depth-limit`, `graphql-query-complexity` y sus tipos instalados con `npm install` (sin `any`).
- [ ] 0.3 Ejecutar línea base: `npm run typecheck`, `npm test`, `npm run test:seguridad`, `npm run check:security`. Registrar el resultado para distinguir fallos nuevos de preexistentes.

## 1. Controles TP4 migrados (CA-1..CA-5)

- [ ] 1.1 **CA-1** — Test `tests/graphql/seguridad-base.test.ts`: `it('CA-1: rechaza POST /graphql sin preflight y bloquea mutación por GET')`. Verificar HTTP 400, sin `data`, sin `stack` y que la mutación no crea datos.
  - [ ] 1.1.1 Verificar rojo (si el control ya existe por configuración, el test debe pasar en verde y se documenta como "control migrado, no nuevo").
  - [ ] 1.1.2 Si hace falta, normalizar el error de transporte en `formatearError` sin inventar un `extensions.code`.

- [ ] 1.2 **CA-2** — Test `tests/graphql/seguridad-base.test.ts`: `it('CA-2: sin sesión devuelve UNAUTHENTICATED y CLIENTE devuelve FORBIDDEN en Query.usuarios y Mutation.cambiarRol')`.
  - [ ] 1.2.1 Rojo: hoy `Query.usuarios` y `Mutation.cambiarRol` están declarados en el SDL pero aún no tienen resolver con control.
  - [ ] 1.2.2 Verde: helpers `exigirSesion(ctx)` y `exigirRol(ctx, ...roles)` en `seguridad.ts`, usados por resolvers delgados.

- [ ] 1.3 **CA-3** — Test `tests/graphql/seguridad-base.test.ts`: `it('CA-3: Mesa.pedidos rechaza a CLIENTE y permite a ADMIN/MOZO en campo anidado')`.
  - [ ] 1.3.1 Rojo antes del resolver anidado.
  - [ ] 1.3.2 Verde: verificación de rol dentro del resolver de `Mesa.pedidos`, no sólo en la query raíz.

- [ ] 1.4 **CA-4** — Test `tests/graphql/seguridad-base.test.ts`: `it('CA-4: payloads de inyección SQL en filtros de GraphQL no devuelven filas ajenas ni filtran contraseñas')`.
  - [ ] 1.4.1 Rojo/verde según el estado real de los resolvers de catálogo, pedidos y reportes.
  - [ ] 1.4.2 Confirmar con lectura de `src/services/*.service.ts` que no se concatenó entrada del usuario; los tests no sustituyen la revisión de consultas parametrizadas.

- [ ] 1.5 **CA-5** — Test `tests/graphql/seguridad-base.test.ts`: `it('CA-5: error interno se serializa como INTERNAL_SERVER_ERROR sin stack ni SQL')`, usando `server.executeOperation` con un resolver temporal que lanza un error con `stack` y texto SQL.
  - [ ] 1.5.1 Rojo: `formatearError` actual ya oculta el stack, pero el test debe demostrarlo también para errores con `extensions` arbitrarias.
  - [ ] 1.5.2 Verde: `formatearError` recorta a `{ message, path, extensions: { code } }` y aplica la lista blanca ampliada.

## 2. Falla 25 — Introspección y Sandbox (CA-6..CA-8)

- [ ] 2.1 **CA-6** — Test `tests/graphql/seguridad-produccion.test.ts`: `it('CA-6: NODE_ENV=production rechaza __schema y __type con FORBIDDEN')`. Usar `crearApp({ nodeEnv: 'production' })`.
  - [ ] 2.1.1 Rojo.
  - [ ] 2.1.2 Verde: `introspection: false` + `reglaSinIntrospeccion()` en `crearReglasValidacion({ esProduccion: true })`.

- [ ] 2.2 **CA-7** — Test `tests/graphql/seguridad-produccion.test.ts`: `it('CA-7: NODE_ENV=development permite introspección')`.
  - [ ] 2.2.1 Verificar que la regla no se activa fuera de producción y que `introspection: !esProduccion` sigue siendo `true`.

- [ ] 2.3 **CA-8** — Test `tests/graphql/seguridad-produccion.test.ts`: `it('CA-8: GET /graphql con Accept text/html no sirve Apollo Sandbox en producción')`.
  - [ ] 2.3.1 Rojo si se quita el plugin; verde con `ApolloServerPluginLandingPageDisabled()`.

## 3. Falla 26 — Alias y rate limit (CA-9..CA-11)

- [ ] 3.1 **CA-9** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-9: 11 alias dan BAD_USER_INPUT y 10 alias se ejecutan')`, incluyendo un caso con fragmento para probar conteo por operación.
  - [ ] 3.1.1 Rojo.
  - [ ] 3.1.2 Verde: `reglaLimiteAlias(MAX_ALIAS)` en `crearReglasValidacion`.

- [ ] 3.2 **CA-10** — Test **aislado** `tests/graphql/seguridad-login-limite.test.ts`: `it('CA-10: sexto intento fallido de Mutation.login devuelve TOO_MANY_REQUESTS aunque venga como alias en la misma request')`.
  - [ ] 3.2.1 Rojo: hoy no hay limitador en GraphQL.
  - [ ] 3.2.2 Verde: `registrarIntentoLogin(clave, exito)` invocado una vez por resolución del campo `login`.
  - [ ] 3.2.3 Comprobar que un login correcto no suma intentos y que otra clave IP/usuario no comparte contador.
  - [ ] 3.2.4 No fusionar este archivo con otras suites: el `Map` en memoria se compartiría y bloquearía sus logins.

- [ ] 3.3 **CA-11** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-11: body con 6 operaciones en batch se rechaza y no ejecuta ninguna')`.
  - [ ] 3.3.1 Verificar `allowBatchedHttpRequests: false` explícito en `ApolloServer` para que el comportamiento no dependa de un default de versión.

## 4. Falla 27 — Profundidad (CA-12)

- [ ] 4.1 **CA-12** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-12: profundidad 7 da BAD_USER_INPUT y profundidad 6 se ejecuta')`.
  - [ ] 4.1.1 Rojo.
  - [ ] 4.1.2 Verde: `depthLimit(MAX_PROFUNDIDAD, {}, callback)` con `graphql-depth-limit` y mensaje en castellano.

## 5. Falla 28 — Costo y paginación (CA-13..CA-14)

- [ ] 5.1 **CA-13** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-13: costo 101 da BAD_USER_INPUT y costo 100 se ejecuta')`.
  - [ ] 5.1.1 Rojo.
  - [ ] 5.1.2 Verde: `crearPluginSeguridad` + `getComplexity` con `estimadorCosto`; el estimador multiplica por `first` en campos de lista paginada.

- [ ] 5.2 **CA-14** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-14: first > 50 da BAD_USER_INPUT, first = 50 pasa y la omisión usa 20')` para `productos`, `pedidos`, `resenas`, `usuarios` y `Mesa.pedidos`.
  - [ ] 5.2.1 Rojo.
  - [ ] 5.2.2 Verde: `esquemaPaginacion` de Zod en los resolvers + SDL de `PaginacionInput`.
  - [ ] 5.2.3 Ejecutar `npm run codegen` y confirmar que los tipos generados quedan sin `any`.

## 6. Cierre transversal (CA-15 y regresión)

- [ ] 6.1 **CA-15** — Test `tests/graphql/seguridad-limites.test.ts`: `it('CA-15: body mayor a 100 KB responde 413 sin ejecutar la operación')`. Confirmar que `express.json({ limit: '100kb' })` ya cubre el caso; no modificar el test si el control preexistente funciona.
- [ ] 6.2 Ejecutar `npm run typecheck` con `strict: true` y buscar explícitamente la palabra `any` en los archivos tocados: debe aparecer 0 veces.
- [ ] 6.3 Ejecutar `npm test` (Vitest completo), `npm run test:seguridad` (batería TP4 sin cambios) y `npm run check:security`.
- [ ] 6.4 Verificar que `GET /api/salud` y `POST /api/admin/imagenes` siguen funcionando y que no reaparecieron rutas REST de la API migrada.
- [ ] 6.5 Actualizar el informe de vulnerabilidades con las cuatro fallas nuevas, usando los mismos ID `25-28` de `AGENTS.md` y aclarando la diferencia con los VUL-25..28 del TP4.

## Trazabilidad

| Criterio | Test que lo cubre |
| --- | --- |
| CA-1 | `seguridad-base.test.ts` → `CA-1: rechaza POST /graphql sin preflight y bloquea mutación por GET` |
| CA-2 | `seguridad-base.test.ts` → `CA-2: sin sesión devuelve UNAUTHENTICATED y CLIENTE devuelve FORBIDDEN ...` |
| CA-3 | `seguridad-base.test.ts` → `CA-3: Mesa.pedidos rechaza a CLIENTE ...` |
| CA-4 | `seguridad-base.test.ts` → `CA-4: payloads de inyección SQL ...` |
| CA-5 | `seguridad-base.test.ts` → `CA-5: error interno se serializa como INTERNAL_SERVER_ERROR ...` |
| CA-6 | `seguridad-produccion.test.ts` → `CA-6: NODE_ENV=production rechaza __schema y __type con FORBIDDEN` |
| CA-7 | `seguridad-produccion.test.ts` → `CA-7: NODE_ENV=development permite introspección` |
| CA-8 | `seguridad-produccion.test.ts` → `CA-8: GET /graphql ... no sirve Apollo Sandbox ...` |
| CA-9 | `seguridad-limites.test.ts` → `CA-9: 11 alias dan BAD_USER_INPUT y 10 alias se ejecutan` |
| CA-10 | `seguridad-login-limite.test.ts` → `CA-10: sexto intento fallido ... TOO_MANY_REQUESTS ...` |
| CA-11 | `seguridad-limites.test.ts` → `CA-11: body con 6 operaciones en batch se rechaza ...` |
| CA-12 | `seguridad-limites.test.ts` → `CA-12: profundidad 7 da BAD_USER_INPUT ...` |
| CA-13 | `seguridad-limites.test.ts` → `CA-13: costo 101 da BAD_USER_INPUT ...` |
| CA-14 | `seguridad-limites.test.ts` → `CA-14: first > 50 da BAD_USER_INPUT ...` |
| CA-15 | `seguridad-limites.test.ts` → `CA-15: body mayor a 100 KB responde 413 ...` |
