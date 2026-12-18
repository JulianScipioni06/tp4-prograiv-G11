# Propuesta: F9 - Administración (operaciones ADMIN)

## Objetivo
Definir e implementar (en fases TDD posteriores) las operaciones GraphQL exclusivas de administración: `usuarios`, `cambiarRol`, `reportePorOrigen` y `probarConexion`, con autorización por rol `ADMIN`, validación Zod y manejo de errores GraphQL consistente con la infraestructura existente.

## Alcance
- `Query.usuarios: [Usuario!]!` — lista usuarios para administración.
- `Mutation.cambiarRol(usuarioId: ID!, rol: Rol!): Usuario!` — cambia el rol de un usuario.
- `Query.reportePorOrigen(desde: String, hasta: String): [ReporteOrigen!]!` — reporte agregado por origen de café, con filtro opcional por rango de fechas.
- `Mutation.probarConexion(host: String!): Boolean!` — prueba de conectividad limitada a una lista blanca estricta de hosts.
- Controles de acceso: `UNAUTHENTICATED` sin sesión, `FORBIDDEN` para cualquier rol distinto de `ADMIN`.
- Validación Zod en resolvers para inputs de mutación/query donde aplique.
- Errores de negocio/validación con `extensions.code` controlado (`BAD_USER_INPUT`, `NOT_FOUND`) y mensajes en castellano.
- Errores inesperados normalizados por `formatError` como `INTERNAL_SERVER_ERROR` sin detalles internos.

## Fuera de alcance
- ABM completo de usuarios, alta/baja, reset de contraseña o edición de perfil.
- Cambios de UI/frontend.
- Cambios de esquema de base de datos no necesarios.
- Modificar resolvers/queries/mutaciones fuera de F9, salvo wiring mínimo en `src/graphql/resolvers/index.ts`.
- Exponer contraseñas, hashes o datos sensibles de usuarios.
- Ejecución de comandos del sistema operativo para `probarConexion`.

## Contexto observado
- `src/graphql/schema.graphql` ya declara las 4 operaciones objetivo; la implementación debe respetar ese SDL.
- `src/graphql/seguridad.ts` ya formatea errores y preserva códigos esperados (`BAD_USER_INPUT`, `NOT_FOUND`, `UNAUTHENTICATED`, `FORBIDDEN`, `INTERNAL_SERVER_ERROR`).
- `src/services/usuarios.service.ts` expone `listar()` y `actualizar()` (actualización genérica); `cambiarRol` debe limitarse a cambiar solo el rol.
- `src/services/reportes.service.ts` expone `ventasPorVariedad(variedad)` pero no un reporte agregado por origen con rango `desde/hasta`; se requiere función de servicio específica.
- No existe servicio para `probarConexion`; se definirá una implementación segura sin shell.

## Riesgos / decisiones
- `usuarios.listar()` hoy hace `SELECT *` e incluye `password`; el resolver/servicio de F9 debe evitar exponer secretos (el tipo GraphQL `Usuario` no tiene password, pero no se debe transportar el hash innecesariamente).
- `actualizar()` actualiza campos arbitrarios; para `cambiarRol` se debe usar actualización acotada al campo `rol` para evitar asignación masiva.
- `reportePorOrigen` en schema recibe `desde/hasta` opcionales; el servicio actual no soporta ese contrato. La spec define el comportamiento esperado y la validación.
- `probarConexion` es sensible: la lista blanca debe ser cerrada y la prueba no debe aceptar URLs arbitrarias ni ejecutar shell/`child_process` con input del usuario.
