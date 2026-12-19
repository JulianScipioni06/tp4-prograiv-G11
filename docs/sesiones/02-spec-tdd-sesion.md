# Sesión 02 — Spec y TDD: Sesión GraphQL (F8)

- **Rama:** `feat/sesion-graphql`
- **Objetivo:** Implementar autenticación por sesión en GraphQL (`login`, `logout` y `yo`) reutilizando la cookie `sid` y el servicio de usuarios existente, siguiendo **SDD + TDD**.
- **Spec:** `openspec/changes/sesion/` (`proposal.md`, `design.md`, `tasks.md`).

## 1. Criterios de aceptación (CA-1 a CA-5)
- **CA-1:** `login` válido devuelve usuario (`id`, `usuario`, `rol`) y setea cookie `sid` con atributos seguros (`HttpOnly`, `SameSite=Lax`, `Secure` en producción); `yo` con esa cookie devuelve el mismo usuario.
- **CA-2:** `login` con usuario inexistente o contraseña incorrecta devuelve el mismo `UNAUTHENTICATED` genérico (`"Usuario o contraseña incorrectos."`); campos vacíos o faltantes devuelven `BAD_USER_INPUT` en castellano.
- **CA-3:** `logout` con sesión válida devuelve `true`, borra la sesión en servidor y limpia la cookie `sid`; una query `yo` posterior con esa cookie devuelve `null`.
- **CA-4:** `yo` devuelve `null` sin sesión o con `sid` inválido/expirado, y `{ id, usuario, rol }` con sesión válida.
- **CA-5:** errores internos en `login`, `logout` o `yo` devuelven `INTERNAL_SERVER_ERROR` con mensaje genérico `"Error interno del servidor"`, sin exponer stack ni detalles.

## 2. Ciclo TDD (ejecutado en Docker)

### Paso 1 — Rojo
Comando:
```bash
docker compose exec app npx vitest run tests/graphql/sesion.test.ts
```

Resultado:
- **Test Files:** `1 failed (1)`
- **Tests:** `9 failed | 3 passed (12)`
- Fallaron los casos de `login`, `logout` y `yo` con sesión válida (`INTERNAL_SERVER_ERROR` por falta de implementación), mientras pasaron los 3 casos ya cubiertos por el stub (`yo` sin sesión / `sid` inválido y error interno en `login`).

### Paso 2 — Implementación mínima
- `src/graphql/contexto.ts`: carga real de sesión usando `obtenerSesion(req)` y mapeo de rol por lista blanca explícita.
- `src/graphql/resolvers/sesion.resolver.ts`:
  - `Query.yo`
  - `Mutation.login` (Zod + `usuarios.autenticar` + `crearSesion`)
  - `Mutation.logout` (idempotente, `destruirSesion` + `res.clearCookie`)
- `src/graphql/resolvers/index.ts`: conexión de `sesionResolvers`.
- Sin `any` y sin `try/catch` que oculten errores internos.

### Paso 3 — Verde y typecheck
Comandos:
```bash
docker compose exec app npx vitest run tests/graphql/sesion.test.ts
docker compose exec app npm run typecheck
```

Resultado:
- `tests/graphql/sesion.test.ts` → **12 passed (12)**
- `npm run typecheck` (`tsc --noEmit`) → **OK**
- Regresión verificada: `catalogo.test.ts` (**11 passed**) y `salud.test.ts` (**1 passed**).

## 3. Commits
- `test: sesion graphql (rojo)`
- `feat: sesion graphql (verde)`