# Diseño: Sesión GraphQL (`login`, `logout`, `yo`)

## Resumen
Implementar `Mutation.login`, `Mutation.logout` y completar `Query.yo` como resolvers delgados que delegan en `usuarios.autenticar()` y en `middleware/sesion.ts`. No se duplica lógica de sesión ni de hash: GraphQL es otra interfaz sobre las mismas garantías del TP4. La carga de sesión por request se hace en el contexto; `formatError` sigue siendo la única capa que oculta detalles internos.

## Componentes y responsabilidades

### 1. `src/graphql/contexto.ts` (modificar)
- Responsabilidad: construir el `ContextoGraphQL` por request, incluyendo el usuario autenticado.
- Cambio: además de leer `(req as any).usuario`, consultar `obtenerSesion(req)` de `src/middleware/sesion.ts` como fuente de verdad de la cookie `sid`.
- Mapeo de sesión a contexto:
  - `Sesion.usuario` (tipo `UsuarioSesion` del TP4: `{ id, username, rol, nombre }`) → `ContextoGraphQL.usuario` (`{ id, usuario: username, rol: rolEnMayusculas }`).
  - Mapa de rol: `admin→ADMIN`, `barista→BARISTA`, `mozo→MOZO`, `cliente→CLIENTE` (lista blanca explícita; valor desconocido => tratar como no autenticado, sin filtrar detalles).
- Si no hay sesión válida, `usuario` queda en `null`.
- No lanza errores de autenticación: una sesión ausente/inválida es estado normal.

### 2. `src/graphql/resolvers/sesion.resolver.ts` (nuevo)
Resolver delgado, sin SQL y sin `any`.

- `Mutation.login(_parent, args, context)`:
  1. Validar `args` con Zod (`safeParse`): `usuario` string no vacía (trim), `contrasena` string no vacía. Fallo => `GraphQLError` con `extensions.code = "BAD_USER_INPUT"` y mensaje en castellano.
  2. Llamar a `usuariosService.autenticar(usuario, contrasena)` (bcrypt + consulta parametrizada ya implementada).
  3. Si devuelve `null` => `GraphQLError('Usuario o contraseña incorrectos.', { extensions: { code: 'UNAUTHENTICATED' } })`. Mismo mensaje para usuario inexistente y contraseña incorrecta.
  4. Si autentica: llamar `crearSesion(context.req, context.res, { id: usuario.id, username: usuario.username, rol: usuario.rol, nombre: usuario.nombre ?? null })`. Esto regenera id, guarda sesión en memoria y setea cookie `sid` con opciones seguras.
  5. Devolver `{ id: String(usuario.id), usuario: usuario.username, rol: mapRol(usuario.rol) }`.
  6. No loguear `contrasena` ni incluirla en errores.

- `Mutation.logout(_parent, _args, context)`:
  1. Llamar `destruirSesion(context.req)` (borra en servidor; idempotente si no hay cookie).
  2. Limpiar cookie en respuesta: `context.res.clearCookie('sid', { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' })` (mismos atributos de alcance que la cookie emitida).
  3. Devolver `true`.

- `Query.yo(_parent, _args, context)`:
  1. Leer `context.usuario`.
  2. Si es `null` => devolver `null` (sin error).
  3. Si existe => devolver `{ id: String(context.usuario.id), usuario: context.usuario.usuario, rol: context.usuario.rol }`.

- No capturar excepciones internas: se propagan a `formatearError`.

### 3. `src/graphql/resolvers/index.ts` (modificar)
- Importar `sesionResolvers` y mergearlo: `Query.yo` pasa a usar el resolver de sesión (reemplazando el stub actual que lanza `error`); se agregan `Mutation.login` y `Mutation.logout`.
- Mantener el resto de resolvers (`catalogoResolvers`, `pedidosResolvers`, etc.) sin cambios.

### 4. Reutilización de código existente (sin cambios de lógica)
- `src/middleware/sesion.ts`: `crearSesion` (crypto.randomBytes, TTL inactividad/absoluta, cookie httpOnly/sameSite=lax/secure por entorno), `destruirSesion` (borra en `Map`), `obtenerSesion` (valida expiración y renueva inactividad). Se reutiliza tal cual.
- `src/services/usuarios.service.ts`: `autenticar` usa `buscarPorUsername` con SQL parametrizado (`WHERE username = $1`) y `bcrypt.compare`. Se reutiliza tal cual.
- `src/graphql/seguridad.ts`: `formatearError` ya permite `UNAUTHENTICATED` y `BAD_USER_INPUT` y enmascara el resto como `INTERNAL_SERVER_ERROR`. Se reutiliza tal cual.

## Flujo de datos

### Login
`cliente GraphQL -> Mutation.login -> Zod valida -> usuarios.autenticar(usuario, contrasena) -> [null: UNAUTHENTICATED genérico | Usuario: crearSesion(req,res,usuarioSesion) + mapear a Usuario GraphQL] -> respuesta + Set-Cookie sid`.

### Logout
`cliente GraphQL + cookie sid -> Mutation.logout -> destruirSesion(req) (borra Map) -> res.clearCookie('sid', attrs) -> true`.

### Yo
`cliente GraphQL + cookie sid -> crearContexto lee cookie -> obtenerSesion(req) valida TTL -> [válida: context.usuario mapeado | inválida/ausente: null] -> Query.yo devuelve context.usuario o null`.

## Validación y manejo de errores
- Zod en `login` (única mutación con input de este feature):
  - `usuario`: `z.string({ required_error/invalid_type_error en castellano }).trim().min(1, 'El usuario es obligatorio.')`
  - `contrasena`: `z.string(...).min(1, 'La contraseña es obligatoria.')`
  - `safeParse`; primer `issue.message` en `GraphQLError` con `BAD_USER_INPUT`.
- Credenciales inválidas: `UNAUTHENTICATED` con mensaje fijo `Usuario o contraseña incorrectos.` (sin distinguir causa).
- Ausencia de sesión en `yo`: no es error, es `null`.
- `logout` idempotente: sin sesión también devuelve `true` y limpia cookie.
- Errores inesperados (DB caída, excepción de bcrypt, etc.): se propagan; `formatearError` responde `INTERNAL_SERVER_ERROR` genérico y no expone stack/SQL.

## Seguridad
- **No enumeración de usuarios:** mismo código y mensaje para usuario inexistente y contraseña incorrecta (CA-2).
- **Cookie de sesión:** `HttpOnly` (no accesible por JS), `SameSite: 'lax'` (mitiga CSRF), `Secure` en producción, `Path=/`, `maxAge` alineado al TTL de inactividad; id aleatorio con `crypto.randomBytes(32)` (no predecible). Reutiliza `crearSesion` del TP4.
- **Regeneración/limpieza:** `crearSesion` destruye sesión previa del request antes de crear una nueva; `logout` destruye en servidor y borra cookie en cliente.
- **SQL seguro:** autenticación delegada a `usuarios.autenticar`/`buscarPorUsername` que usan parámetros (`$1`), nunca concatenación.
- **Exposición mínima:** el tipo `Usuario` GraphQL solo expone `id`, `usuario`, `rol`; nunca `password`, hash ni datos internos.
- **Errores internos:** ocultos por `formatearError`; sin `try/catch` que reenvíe el error original.
- **Transporte de secretos:** `contrasena` no se registra en logs ni en mensajes de error.

## Rate limiting (nota de diseño)
El login REST tiene `express-rate-limit` (5 intentos fallidos / 15 min). Para no reintroducir fuerza bruta por GraphQL, la implementación debe aplicar una protección equivalente a la mutación `login` (p. ej. rate limit a nivel ruta `/graphql` solo para operaciones `login`, o plugin/middleware específico). La prueba de este control se define en tasks como verificación de integración; si se implementa como middleware, no debe afectar otras operaciones GraphQL.

## Decisiones y trade-offs
- **Contexto lee sesión desde cookie (no confiar en req.usuario):** `crearContexto` usará `obtenerSesion(req)` para ser correcto aunque no haya middleware REST previo en `/graphql`; esto evita acoplar GraphQL al pipeline REST.
- **Logout idempotente:** simplifica al cliente y evita filtrar existencia de sesiones; coherente con "limpiar cookie".
- **Mapeo de rol explícito:** evita exponer valores inesperados de DB y mantiene el enum GraphQL como contrato.
- **Sin cambios de SDL/codegen:** el schema ya define las operaciones; se evita drift.

## Archivos previstos
- Crear: `src/graphql/resolvers/sesion.resolver.ts`.
- Modificar: `src/graphql/contexto.ts` (cargar sesión), `src/graphql/resolvers/index.ts` (registrar login/logout/yo).
- Reutilizar sin cambios: `src/middleware/sesion.ts`, `src/services/usuarios.service.ts`, `src/graphql/seguridad.ts`, `src/graphql/schema.graphql`.
- Tests (fase TDD posterior): `tests/graphql/sesion.test.ts` (unitario de resolvers con `server.executeOperation` + contexto mock) y/o integración HTTP con Supertest sobre `/graphql` para verificar `Set-Cookie`/cookie round-trip.

## Criterios de verificación (trazabilidad)
- CA-1: login válido => datos de usuario + Set-Cookie `sid` con atributos seguros + `yo` posterior autenticado.
- CA-2: credenciales inválidas => `UNAUTHENTICATED` genérico idéntico; input inválido => `BAD_USER_INPUT`; sin cookie de sesión.
- CA-3: logout => `true` + sesión destruida en servidor + cookie limpiada + `yo` pasa a `null`.
- CA-4: `yo` con sesión válida => usuario; sin sesión/inválida/expirada => `null` sin error.
- CA-5: fallo interno => `INTERNAL_SERVER_ERROR` genérico, sin fuga de detalles (validado forzando error de servicio/DB).
