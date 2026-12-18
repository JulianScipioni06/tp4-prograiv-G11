# Delta de especificación: `admin`

## Alcance
Operaciones GraphQL exclusivas para rol `ADMIN`: `usuarios`, `cambiarRol`, `reportePorOrigen`, `probarConexion`.

## Fragmento SDL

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

type ReporteOrigen {
  origen: String!
  unidades: Int!
  facturado: Int!
}

type Query {
  usuarios: [Usuario!]!
  reportePorOrigen(desde: String, hasta: String): [ReporteOrigen!]!
}

type Mutation {
  cambiarRol(usuarioId: ID!, rol: Rol!): Usuario!
  probarConexion(host: String!): Boolean!
}
```

## Criterios de aceptación

### CA-1: `usuarios` requiere sesión
- **DADO** una request GraphQL sin sesión autenticada.
- **CUANDO** ejecuta la query `usuarios`.
- **ENTONCES** la respuesta contiene un error con `extensions.code: "UNAUTHENTICATED"`, mensaje en castellano (ej. "Necesitás iniciar sesión.") y no expone datos de usuarios.

### CA-2: `usuarios` requiere rol ADMIN
- **DADO** una request GraphQL autenticada con rol distinto de `ADMIN` (por ejemplo `CLIENTE`, `MOZO` o `BARISTA`).
- **CUANDO** ejecuta la query `usuarios`.
- **ENTONCES** la respuesta contiene un error con `extensions.code: "FORBIDDEN"`, mensaje en castellano (ej. "No tenés permisos para esta operación.") y no expone datos de usuarios.

### CA-3: `usuarios` lista usuarios para ADMIN
- **DADO** una request GraphQL autenticada con rol `ADMIN`.
- **CUANDO** ejecuta `query { usuarios { id usuario rol } }`.
- **ENTONCES** la respuesta devuelve `data.usuarios` con la lista de usuarios, cada item con `id`, `usuario` y `rol`, sin campos sensibles como `password` ni hash.

### CA-4: `cambiarRol` requiere sesión y rol ADMIN
- **DADO** una request sin sesión o con sesión de rol distinto de `ADMIN`.
- **CUANDO** ejecuta la mutación `cambiarRol(usuarioId: "2", rol: MOZO)`.
- **ENTONCES** si no hay sesión responde con `extensions.code: "UNAUTHENTICATED"`; si hay sesión pero el rol no es `ADMIN` responde con `extensions.code: "FORBIDDEN"`. En ambos casos no modifica ningún rol.

### CA-5: `cambiarRol` valida input y rechaza auto-cambio
- **DADO** una request autenticada como `ADMIN`.
- **CUANDO** ejecuta `cambiarRol` con `usuarioId` inválido (vacío, no numérico o <= 0), con `rol` inválido, o con `usuarioId` igual al id del propio admin autenticado.
- **ENTONCES** la respuesta contiene `extensions.code: "BAD_USER_INPUT"` con mensaje claro en castellano. Para auto-cambio el mensaje indica que no puede cambiar su propio rol. No se realiza ningún cambio en la base.

### CA-6: `cambiarRol` cambia rol o devuelve NOT_FOUND
- **DADO** una request autenticada como `ADMIN`.
- **CUANDO** ejecuta `cambiarRol` con un `usuarioId` válido de otro usuario existente y un `rol` válido.
- **ENTONCES** actualiza solo el rol de ese usuario y devuelve `data.cambiarRol` con `{ id, usuario, rol }` reflejando el nuevo rol.
- **Y DADO** un `usuarioId` válido pero inexistente.
- **CUANDO** ejecuta `cambiarRol`.
- **ENTONCES** responde con `extensions.code: "NOT_FOUND"` y mensaje en castellano (ej. "El usuario indicado no existe.").

### CA-7: `reportePorOrigen` requiere sesión y rol ADMIN
- **DADO** una request sin sesión o con sesión de rol distinto de `ADMIN`.
- **CUANDO** ejecuta la query `reportePorOrigen(desde: "2026-01-01", hasta: "2026-01-31")`.
- **ENTONCES** si no hay sesión responde con `extensions.code: "UNAUTHENTICATED"`; si hay sesión pero el rol no es `ADMIN` responde con `extensions.code: "FORBIDDEN"`. No expone datos del reporte.

### CA-8: `reportePorOrigen` valida fechas ISO con Zod
- **DADO** una request autenticada como `ADMIN`.
- **CUANDO** ejecuta `reportePorOrigen` con `desde` o `hasta` con formato de fecha inválido/no ISO, o con un rango donde `desde` es posterior a `hasta`.
- **ENTONCES** la respuesta contiene `extensions.code: "BAD_USER_INPUT"` con mensaje claro en castellano indicando el problema de validación. No se ejecuta una consulta con fechas inválidas.

### CA-9: `reportePorOrigen` devuelve reporte para ADMIN
- **DADO** una request autenticada como `ADMIN`.
- **CUANDO** ejecuta `reportePorOrigen` sin fechas, o con `desde`/`hasta` ISO válidas.
- **ENTONCES** la respuesta devuelve `data.reportePorOrigen` como lista de `ReporteOrigen` con `origen`, `unidades` y `facturado`. Cuando hay rango, solo incluye datos dentro del rango solicitado. La consulta SQL usa parámetros (sin concatenación de input).

### CA-10: `probarConexion` requiere sesión y rol ADMIN
- **DADO** una request sin sesión o con sesión de rol distinto de `ADMIN`.
- **CUANDO** ejecuta la mutación `probarConexion(host: "localhost")`.
- **ENTONCES** si no hay sesión responde con `extensions.code: "UNAUTHENTICATED"`; si hay sesión pero el rol no es `ADMIN` responde con `extensions.code: "FORBIDDEN"`. No realiza la prueba de conexión.

### CA-11: `probarConexion` valida host contra lista blanca estricta
- **DADO** una request autenticada como `ADMIN`.
- **CUANDO** ejecuta `probarConexion` con un `host` vacío, con espacios maliciosos, con un host no incluido en la lista blanca (ej. `8.8.8.8`, `example.com`, `localhost; rm -rf /`, `db && whoami`).
- **ENTONCES** responde con `extensions.code: "BAD_USER_INPUT"` y mensaje en castellano (ej. "El host no está permitido."). No se intenta conectar al host rechazado.

### CA-12: `probarConexion` ejecuta solo hosts permitidos sin shell
- **DADO** una request autenticada como `ADMIN` y un `host` que pertenece a la lista blanca estricta (`localhost`, `127.0.0.1`, `db`).
- **CUANDO** ejecuta `probarConexion(host: "<host permitido>")`.
- **ENTONCES** devuelve `data.probarConexion` con un `Boolean` (`true` si la prueba de conexión es exitosa, `false` si falla de forma controlada). La implementación no usa `child_process`, no invoca shell, y no concatena el input del usuario en comandos.

### CA-13: errores inesperados no exponen detalles internos
- **DADO** una falla interna inesperada durante la resolución de `usuarios`, `cambiarRol`, `reportePorOrigen` o `probarConexion` (por ejemplo error de base de datos).
- **CUANDO** el cliente recibe la respuesta GraphQL.
- **ENTONCES** el error tiene `extensions.code: "INTERNAL_SERVER_ERROR"` y mensaje genérico (ej. "Error interno del servidor"), sin `stacktrace`, SQL, rutas internas ni detalles de librerías.

## Códigos de error (contrato)

| Caso | `extensions.code` |
|---|---|
| Sin sesión autenticada | `UNAUTHENTICATED` |
| Sesión con rol distinto de ADMIN | `FORBIDDEN` |
| Input inválido / Zod / host no permitido / auto-cambio | `BAD_USER_INPUT` |
| Usuario objetivo inexistente en `cambiarRol` | `NOT_FOUND` |
| Falla inesperada | `INTERNAL_SERVER_ERROR` |
