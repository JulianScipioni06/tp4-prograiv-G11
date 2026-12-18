# Tareas: F9 - Administración (SDD -> TDD)

> Regla: primero spec (este cambio), luego tests en rojo, luego implementación mínima en verde. No modificar tests existentes para que pasen.

## 1. Contrato y wiring
- [ ] **T1.1** Confirmar que el SDL existente coincide con F9 (`usuarios`, `cambiarRol`, `reportePorOrigen`, `probarConexion`) y regenerar tipos solo si el SDL cambia.
  - Cubre: CA-1, CA-4, CA-7, CA-10.
  - Test (rojo): `tests/graphql/admin.schema.test.ts` - verifica presencia de operaciones/campos en schema ejecutable.

- [ ] **T1.2** Crear/registrar resolver de administración (`admin.resolver.ts` o equivalente) y componerlo en `src/graphql/resolvers/index.ts` sin romper `catalogoResolvers` ni `resenasResolver`.
  - Cubre: CA-1..CA-13.
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - smoke de resolución de operaciones ADMIN.

## 2. Autorización ADMIN
- [ ] **T2.1** Implementar guard de sesión para las 4 operaciones (sin sesión => `UNAUTHENTICATED`).
  - Cubre: CA-1, CA-4, CA-7, CA-10.
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-1: usuarios sin sesión devuelve UNAUTHENTICATED".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-4: cambiarRol sin sesión devuelve UNAUTHENTICATED".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-7: reportePorOrigen sin sesión devuelve UNAUTHENTICATED".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-10: probarConexion sin sesión devuelve UNAUTHENTICATED".

- [ ] **T2.2** Implementar guard de rol ADMIN (rol no ADMIN => `FORBIDDEN`).
  - Cubre: CA-2, CA-4, CA-7, CA-10.
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-2: usuarios con rol CLIENTE devuelve FORBIDDEN".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-4: cambiarRol con rol MOZO devuelve FORBIDDEN".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-7: reportePorOrigen con rol BARISTA devuelve FORBIDDEN".
  - Test (rojo): `tests/graphql/admin.auth.test.ts` - "CA-10: probarConexion con rol CLIENTE devuelve FORBIDDEN".

## 3. `usuarios`
- [ ] **T3.1** Implementar `Query.usuarios` delegando en servicio, retornando solo campos del SDL.
  - Cubre: CA-3.
  - Test (rojo): `tests/graphql/admin.usuarios.test.ts` - "CA-3: ADMIN lista usuarios con id/usuario/rol".

- [ ] **T3.2** Asegurar que no se expone `password`/hash en la capa GraphQL ni en la respuesta.
  - Cubre: CA-3.
  - Test (rojo): `tests/graphql/admin.usuarios.test.ts` - "CA-3: respuesta de usuarios no contiene password".

## 4. `cambiarRol`
- [ ] **T4.1** Agregar esquema Zod para `cambiarRol` (`usuarioId` entero positivo en ID string, `rol` enum válido).
  - Cubre: CA-5.
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-5: usuarioId inválido devuelve BAD_USER_INPUT".
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-5: rol inválido devuelve BAD_USER_INPUT".

- [ ] **T4.2** Bloquear auto-cambio de rol (`usuarioId` == id del admin autenticado).
  - Cubre: CA-5.
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-5: admin no puede cambiar su propio rol (BAD_USER_INPUT)".

- [ ] **T4.3** Implementar cambio de rol acotado en servicio (solo campo `rol`, SQL parametrizado) y mapear usuario inexistente.
  - Cubre: CA-5, CA-6.
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-6: usuario inexistente devuelve NOT_FOUND".
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-6: ADMIN cambia rol de otro usuario y devuelve Usuario actualizado".

- [ ] **T4.4** Confirmar que el mensaje/código de error no filtra SQL ni stack.
  - Cubre: CA-13.
  - Test (rojo): `tests/graphql/admin.cambiar-rol.test.ts` - "CA-13: error inesperado en cambiarRol devuelve INTERNAL_SERVER_ERROR genérico".

## 5. `reportePorOrigen`
- [ ] **T5.1** Agregar esquema Zod para `desde`/`hasta` (ISO válidas si vienen; `desde <= hasta`).
  - Cubre: CA-8.
  - Test (rojo): `tests/graphql/admin.reporte-origen.test.ts` - "CA-8: fecha desde inválida devuelve BAD_USER_INPUT".
  - Test (rojo): `tests/graphql/admin.reporte-origen.test.ts` - "CA-8: rango invertido devuelve BAD_USER_INPUT".

- [ ] **T5.2** Implementar servicio de reporte por origen con rango opcional usando SQL parametrizado.
  - Cubre: CA-9.
  - Test (rojo): `tests/graphql/admin.reporte-origen.test.ts` - "CA-9: ADMIN obtiene reporte por origen sin rango".
  - Test (rojo): `tests/graphql/admin.reporte-origen.test.ts` - "CA-9: ADMIN obtiene reporte por origen con rango válido".

- [ ] **T5.3** Mapear respuesta al tipo `ReporteOrigen` (`origen`, `unidades`, `facturado`) con tipos numéricos correctos.
  - Cubre: CA-9.
  - Test (rojo): `tests/graphql/admin.reporte-origen.test.ts` - "CA-9: items del reporte cumplen shape ReporteOrigen".

## 6. `probarConexion`
- [ ] **T6.1** Definir esquema Zod y lista blanca estricta de hosts permitidos.
  - Cubre: CA-11.
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-11: host vacío devuelve BAD_USER_INPUT".
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-11: host fuera de lista blanca devuelve BAD_USER_INPUT".

- [ ] **T6.2** Implementar prueba de conexión segura sin `child_process`/shell, solo para hosts allowlisted.
  - Cubre: CA-11, CA-12.
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-11: host permitido localhost retorna Boolean".
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-12: implementación no usa child_process ni shell" (test de inspección de código).

- [ ] **T6.3** Manejar fallo de conexión permitido como resultado controlado (`false`) y errores inesperados como `INTERNAL_SERVER_ERROR`.
  - Cubre: CA-11, CA-13.
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-11: host permitido no conectable retorna false sin detalles internos".
  - Test (rojo): `tests/graphql/admin.probar-conexion.test.ts` - "CA-13: error inesperado en probarConexion devuelve INTERNAL_SERVER_ERROR genérico".

## 7. Verificación final (fase verde)
- [ ] **T7.1** Ejecutar tests de F9 en rojo y luego implementar mínimo para verde.
  - Cubre: CA-1..CA-13.
- [ ] **T7.2** Ejecutar `npx vitest run tests/graphql/admin*.test.ts`.
  - Cubre: CA-1..CA-13.
- [ ] **T7.3** Ejecutar `npm run typecheck`.
  - Cubre: regresión de tipos (sin `any`).
- [ ] **T7.4** Ejecutar lint si existe script configurado y revisar que no haya exposición de secretos/SQL concatenado.
  - Cubre: calidad y seguridad.

## Definición de terminado (F9)
- CA-1 a CA-13 cubiertos por tests automatizados.
- 4 operaciones ADMIN funcionando con autorización por rol.
- `cambiarRol` rechaza auto-cambio y usuario inexistente con códigos correctos.
- `reportePorOrigen` valida fechas ISO y rango.
- `probarConexion` usa allowlist estricta y no usa shell/child_process con input de usuario.
- Sin `any`, sin SQL concatenado, sin fugas de detalles internos.
