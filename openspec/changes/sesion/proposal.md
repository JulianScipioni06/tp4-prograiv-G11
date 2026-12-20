# Propuesta: Sesión GraphQL (`login`, `logout`, `yo`)

## Objetivo
Implementar autenticación por sesión en GraphQL reutilizando la sesión por cookie del TP4 (`crearSesion`, `destruirSesion`, `obtenerSesion`) y el servicio de usuarios (`autenticar` con bcrypt y consultas parametrizadas), manteniendo el comportamiento de seguridad ya corregido: cookie segura, mensaje genérico ante credenciales inválidas y no exposición de errores internos.

## Alcance
- Mutación `login(usuario: String!, contrasena: String!): Usuario!`: valida entrada con Zod, autentica con `usuarios.autenticar`, crea sesión (regenerando id) con cookie `sid` `HttpOnly`/`SameSite=lax`/`Secure` en producción, y devuelve el `Usuario` autenticado.
- Mutación `logout: Boolean!`: destruye la sesión en el servidor y limpia la cookie `sid`; responde `true`.
- Query `yo: Usuario`: devuelve el usuario de la sesión actual o `null` si no hay sesión válida.
- Reutilización de `src/middleware/sesion.ts` (cookie + TTL + borrado en servidor) y `src/services/usuarios.service.ts` (bcrypt + SQL parametrizado) sin duplicar lógica.
- Resolvers delgados: validan input, leen/escriben sesión vía contexto/servicio y delegan autenticación al servicio.
- Errores de validación como `BAD_USER_INPUT`; credenciales inválidas como `UNAUTHENTICATED` con mensaje genérico; fallos internos normalizados por `formatearError`.

## Fuera de alcance
- Cambios de `src/graphql/schema.graphql` ni `npm run codegen` (el SDL y los tipos generados ya definen `login`, `logout`, `yo` y `Usuario`).
- Cambios de contrato de las rutas REST `/api/auth/login`, `/api/auth/logout`, `/api/auth/yo`.
- Registro de usuarios, recuperación de contraseña, refresh tokens, JWT o almacenamiento de sesión fuera de memoria.
- Rate limiting global de GraphQL (el limitador de login REST existente se mantiene; la protección equivalente para la mutación se detalla en `design.md`).
- Escritura de tests o código de implementación en esta etapa (especificación previa al ciclo SDD → TDD).

## Fragmento SDL (ya presente en `src/graphql/schema.graphql`)
```graphql
enum Rol {
  ADMIN
  BARISTA
  MOZO
  CLIENTE
}

type Usuario {
  id: ID!
  usuario: String!
  rol: Rol!
}

type Query {
  yo: Usuario
}

type Mutation {
  login(usuario: String!, contrasena: String!): Usuario!
  logout: Boolean!
}
```

## Mapeo con el modelo existente
| Fuente (TP4) | GraphQL / contexto |
|---|---|
| `usuarios.username` / `UsuarioSesion.username` | `Usuario.usuario` |
| `usuarios.password` (hash bcrypt) | nunca expuesto; solo se compara en `autenticar()` |
| `usuarios.rol` (`admin`/`barista`/`mozo`/`cliente`) | enum `Rol` (`ADMIN`/`BARISTA`/`MOZO`/`CLIENTE`) |
| cookie `sid` + `sesiones` en memoria | `contexto.usuario` cargado por request |
| `POST /api/auth/login` responde mensaje genérico | `login` lanza `UNAUTHENTICATED` genérico |

## Criterios de aceptación

### CA-1 — Login válido crea sesión y devuelve el usuario
- **Dado** un usuario existente con contraseña válida en la base (hash bcrypt) y sin sesión previa
- **Cuando** se ejecuta `mutation { login(usuario: "admin", contrasena: "<clave correcta>") { id usuario rol } }`
- **Entonces** la respuesta contiene `data.login` con `id`, `usuario` y `rol` del usuario autenticado, sin errores
- **Y** la respuesta incluye `Set-Cookie` para `sid` con un valor no predecible, `HttpOnly`, `SameSite=Lax`, `Path=/` y `Secure` cuando `NODE_ENV=production`
- **Y** la sesión queda registrada en el servidor asociada a ese `sid` (una petición posterior a `yo` con esa cookie devuelve el mismo usuario).

### CA-2 — Login inválido devuelve error genérico sin enumerar usuarios
- **Dado** un intento de login
- **Cuando** se ejecuta `login` con usuario inexistente, o con usuario existente y contraseña incorrecta, o con `usuario`/`contrasena` vacíos o inválidos según validación
- **Entonces** para credenciales incorrectas (usuario inexistente o contraseña errónea) la respuesta contiene un error GraphQL con `extensions.code = "UNAUTHENTICATED"` y el mensaje genérico `Usuario o contraseña incorrectos.`
- **Y** el mensaje y el código son idénticos en ambos casos (no se revela si el usuario existe)
- **Y** no se setea cookie `sid` de sesión válida ni se crea sesión en el servidor
- **Y** para entrada con formato inválido (campos faltantes/vacíos/tipo incorrecto) la respuesta contiene `extensions.code = "BAD_USER_INPUT"` con mensaje claro en castellano, sin consultar credenciales de forma insegura.

### CA-3 — Logout limpia la cookie y destruye la sesión en servidor
- **Dado** un usuario con sesión válida (cookie `sid` activa)
- **Cuando** se ejecuta `mutation { logout }` enviando esa cookie
- **Entonces** la respuesta contiene `data.logout = true`
- **Y** la sesión se elimina del almacenamiento del servidor (el `sid` deja de ser válido)
- **Y** la respuesta indica el borrado de la cookie `sid` (`Set-Cookie` con expiración/vaciamiento) con los mismos atributos de alcance (`Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` en producción)
- **Y** una petición posterior a `yo` con esa misma cookie devuelve `data.yo = null`.

### CA-4 — `yo` refleja el estado de sesión
- **Dado** una petición GraphQL
- **Cuando** se ejecuta `query { yo { id usuario rol } }` con una cookie `sid` de sesión válida
- **Entonces** `data.yo` contiene el `id`, `usuario` y `rol` del usuario autenticado, sin errores
- **Y** cuando la misma query se ejecuta sin cookie de sesión, con cookie ausente, o con un `sid` inválido/expirado/destruido, `data.yo` es `null` y la respuesta no contiene errores.

### CA-5 — No exposición de errores internos
- **Dado** un fallo interno durante `login`, `logout` o `yo` (por ejemplo error de base de datos, excepción inesperada del servicio o fallo al leer sesión)
- **Cuando** se ejecuta cualquiera de esas operaciones
- **Entonces** el cliente recibe un error GraphQL con `extensions.code = "INTERNAL_SERVER_ERROR"` y mensaje genérico `Error interno del servidor`
- **Y** la respuesta no incluye stack trace, SQL, parámetros, nombres de tablas/columnas, valores de cookie/sesión ni mensajes originales de la excepción
- **Y** la normalización la realiza `formatearError` (`src/graphql/seguridad.ts`); los resolvers no reenvían errores crudos con `try/catch`.

## Códigos de error esperados
| Caso | `extensions.code` | Mensaje / resultado |
|---|---|---|
| `login` con credenciales inválidas (usuario inexistente o contraseña incorrecta) | `UNAUTHENTICATED` | `Usuario o contraseña incorrectos.` (idéntico en ambos casos) |
| `login` con entrada inválida (vacío, tipo incorrecto, formato no admitido) | `BAD_USER_INPUT` | Mensaje claro en castellano (p. ej. `El usuario es obligatorio.` / `La contraseña es obligatoria.`) |
| `yo` sin sesión válida | Sin error | `data.yo: null` |
| `logout` sin sesión previa | Sin error | `data.logout: true` (idempotente) |
| Falla interna (DB/excepción inesperada) | `INTERNAL_SERVER_ERROR` | `Error interno del servidor`, sin detalles |

## Riesgos / notas
- El limitador de login REST (`express-rate-limit` en `auth.routes.ts`) protege `/api/auth/login`; la mutación `login` en `/graphql` debe recibir una protección equivalente (ver `design.md`) para no reintroducir fuerza bruta por el endpoint GraphQL.
- La sesión se almacena en memoria (`Map`); esto es coherente con el TP4 pero implica pérdida de sesiones al reiniciar el proceso (aceptado para el alcance del TP).
- `Secure` en cookie depende de `NODE_ENV=production` (igual que `sesion.ts`); en desarrollo permite HTTP local.
- `contrasena` viaja como argumento GraphQL: se debe evitar loguearla y no incluirla en errores.
