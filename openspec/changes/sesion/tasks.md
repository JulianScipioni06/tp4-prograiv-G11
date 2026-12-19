# Tareas: Sesión GraphQL (`login`, `logout`, `yo`)

> Regla: SDD aprobado antes de código. Cada tarea de implementación va precedida por su test (rojo → verde). No modificar tests existentes para que pasen. Prohibido `any`.

## T0 — Verificación de especificación y contrato existente
- **Objetivo:** Confirmar que el SDL y los tipos generados ya exponen `login`, `logout`, `yo` y `Usuario`; confirmar reutilización de `sesion.ts`, `usuarios.service.ts` y `formatearError`.
- **Test que la cubre:** N/A (solo lectura/verificación de spec y contrato).
- **Criterios:** CA-1..CA-5 (precondición).

## T1 — Cargar sesión real en el contexto GraphQL
- **Objetivo:** Modificar `src/graphql/contexto.ts` para resolver `context.usuario` desde `obtenerSesion(req)` (cookie `sid`), mapeando `username -> usuario` y rol minúscula -> enum (`ADMIN|BARISTA|MOZO|CLIENTE`) con lista blanca; sesión ausente/inválida => `null`.
- **Test que la cubre (primero, rojo):** `CA-4: yo devuelve null sin sesión`; `CA-4: yo devuelve el usuario autenticado cuando el contexto tiene sesión válida` (vía contexto/resolver).
- **Criterios:** CA-4.

## T2 — Implementar `Query.yo`
- **Objetivo:** Crear/ajustar `src/graphql/resolvers/sesion.resolver.ts` con `Query.yo` que devuelve `context.usuario` o `null` (sin error cuando no hay sesión). Reemplazar el stub actual en `src/graphql/resolvers/index.ts`.
- **Test que la cubre (primero, rojo):** `CA-4: yo con sesión válida devuelve id, usuario y rol`; `CA-4: yo con sid inválido/expirado devuelve null sin errores`.
- **Criterios:** CA-4.

## T3 — Validación de entrada y login inválido genérico
- **Objetivo:** Implementar `Mutation.login` con validación Zod (`usuario` y `contrasena` obligatorios, strings no vacíos) y llamada a `usuarios.autenticar()`. Devolver `UNAUTHENTICATED` con mensaje `Usuario o contraseña incorrectos.` cuando autenticar retorna `null` (usuario inexistente o contraseña errónea); devolver `BAD_USER_INPUT` para formato inválido. Sin loguear contraseña.
- **Test que la cubre (primero, rojo):** `CA-2: login con usuario inexistente devuelve UNAUTHENTICATED con mensaje genérico`; `CA-2: login con contraseña incorrecta devuelve el mismo UNAUTHENTICATED genérico`; `CA-2: login con campos vacíos/faltantes devuelve BAD_USER_INPUT en castellano`.
- **Criterios:** CA-2.

## T4 — Login válido crea sesión y setea cookie
- **Objetivo:** En login exitoso, llamar `crearSesion(req, res, usuarioSesion)` para regenerar id y setear cookie `sid` segura; devolver `Usuario` GraphQL (`id` string, `usuario`, `rol` enum). Verificar atributos de cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` según `NODE_ENV`).
- **Test que la cubre (primero, rojo):** `CA-1: login válido devuelve usuario y setea cookie sid con atributos seguros`; `CA-1: tras login válido, yo con la cookie devuelta retorna el mismo usuario`.
- **Criterios:** CA-1, CA-4.

## T5 — Logout destruye sesión y limpia cookie
- **Objetivo:** Implementar `Mutation.logout` llamando `destruirSesion(req)` y `res.clearCookie('sid', { path:'/', httpOnly:true, secure: segun entorno, sameSite:'lax' })`; devolver `true`. Idempotente si no hay sesión.
- **Test que la cubre (primero, rojo):** `CA-3: logout con sesión válida devuelve true, borra sesión en servidor y limpia cookie`; `CA-3: después de logout la query yo con la misma cookie devuelve null`.
- **Criterios:** CA-3.

## T6 — No exposición de errores internos
- **Objetivo:** Asegurar que los resolvers no envuelven errores internos en `try/catch` que los reenvíen crudos; los fallos de DB/servicio deben propagarse y ser normalizados por `formatearError` a `INTERNAL_SERVER_ERROR` genérico sin stack/SQL/detalles.
- **Test que la cubre (primero, rojo):** `CA-5: error interno en login no expone stack ni detalles`; `CA-5: error interno en yo/logout no expone detalles internos`.
- **Criterios:** CA-5.

## T7 — Protección contra fuerza bruta en login GraphQL (verificación)
- **Objetivo:** Aplicar/verificar una protección equivalente al rate limit del login REST para la mutación `login` sobre `/graphql` (sin afectar otras operaciones). Documentar en el PR/commit la decisión tomada.
- **Test que la cubre:** verificación de integración/manual según implementación (p. ej. límite de intentos fallidos devuelve error controlado) y revisión de configuración.
- **Criterios:** CA-2 (defensa en profundidad, coherente con TP4).

## T8 — Verificación final
- **Objetivo:** Ejecutar la suite del feature y los chequeos del repo sin tocar tests existentes.
- **Comandos:** `npm test`, `npm run typecheck`.
- **Test que la cubre:** N/A (confirmación de verde de CA-1..CA-5).
- **Criterios:** CA-1..CA-5.

## Notas de trazabilidad
- Todo `it(...)` en Vitest debe incluir el prefijo `CA-n:` en la descripción.
- Orden TDD por tarea: escribir test → ver rojo → implementar mínimo → ver verde.
- No se modifica `src/graphql/schema.graphql`, no se corre `npm run codegen` y no se cambia el contrato REST.
- Nunca modificar un test existente para forzar el verde; si hay conflicto con spec, detenerse y corregir la spec en commit separado.
- No usar `any`; mantener resolvers delgados.
