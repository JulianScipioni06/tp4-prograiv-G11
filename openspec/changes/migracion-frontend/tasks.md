# Tareas: `migracion-frontend`

> Regla: SDD aprobado antes de código. Cada tarea de implementación va precedida por su test (rojo -> verde). No modificar tests existentes para que pasen. Prohibido `any`. No tocar backend salvo dependencia bloqueante documentada.

## T0 - Verificación de spec y baseline
- **Objetivo:** Confirmar alcance, excepción de upload y mapeo de operaciones GraphQL disponibles en `schema.graphql`.
- **Test que la cubre:** N/A (lectura/verificación de spec).
- **Criterios:** CA-1..CA-9 (precondición).

## T1 - Cliente GraphQL único: contrato base
- **Objetivo:** Asegurar que `public/js/graphql.js` exporte `consultar(operacion, variables = {})` con POST `/graphql`, JSON, `credentials: 'include'` y retorno de `data`.
- **Test que la cubre:** `CA-1: consultar envía POST /graphql con query+variables y credentials include`.
- **Criterios:** CA-1.

## T2 - Cliente GraphQL único: errores GraphQL con HTTP 200
- **Objetivo:** Hacer que `consultar()` rechace cuando `body.errors` exista (aunque HTTP sea 200), propagando `message` y `extensions.code`.
- **Test que la cubre:** `CA-6: consultar rechaza con message/code cuando GraphQL responde errors con HTTP 200`.
- **Criterios:** CA-6.

## T3 - Cliente GraphQL único: respuestas inválidas/red
- **Objetivo:** Normalizar errores de parseo/red a mensajes claros en castellano sin filtrar detalles internos.
- **Test que la cubre:** `CA-6: consultar rechaza con mensaje claro ante JSON inválido o fallo de red`.
- **Criterios:** CA-6, CA-7.

## T4 - Sitio: operaciones nombradas y constantes
- **Objetivo:** Definir en `src/public/js/app.js` constantes `QUERY_*`/`MUTATION_*` con nombres GraphQL explícitos para catálogo, reseñas y creación de pedido/reseña.
- **Test que la cubre:** `CA-3: app.js define operaciones GraphQL con nombre como constantes`.
- **Criterios:** CA-3.

## T5 - Sitio: catálogo con variables y selección mínima
- **Objetivo:** Migrar carga/filtrado de catálogo a `consultar(QUERY_PRODUCTOS, { filtro })` sin interpolar input; pedir solo campos usados (sin `gramosCafe`).
- **Test que la cubre:** `CA-4: filtros de catálogo se envían en variables`; `CA-5: query de productos no solicita gramosCafe`.
- **Criterios:** CA-3, CA-4, CA-5.

## T6 - Sitio: crear pedido preservando carrito ante error
- **Objetivo:** Migrar envío de pedido a `MUTATION_CREAR_PEDIDO` con variables; no vaciar carrito ni resetear formulario si `consultar()` falla o devuelve error.
- **Test que la cubre:** `CA-8: si crearPedido falla, el carrito y el formulario se conservan`; `CA-6: error GraphQL 200 se muestra al usuario`.
- **Criterios:** CA-4, CA-5, CA-6, CA-8.

## T7 - Sitio: reseñas con GraphQL y render seguro
- **Objetivo:** Migrar listado/creación de reseñas a GraphQL con variables; renderizar texto/autor/mensajes con `textContent` (sin `innerHTML`).
- **Test que la cubre:** `CA-5: query de reseñas pide solo campos necesarios`; `CA-7: reseñas y errores se renderizan con textContent`.
- **Criterios:** CA-4, CA-5, CA-7.

## T8 - Admin: sesión y carga de datos por GraphQL
- **Objetivo:** Migrar login/logout/yo y cargas de pedidos/productos/usuarios/reportes a operaciones GraphQL nombradas vía `consultar()`.
- **Test que la cubre:** `CA-2: admin.js no hace fetch a /api para datos migrados`; `CA-3: admin.js usa operaciones nombradas`.
- **Criterios:** CA-1, CA-2, CA-3, CA-4, CA-5.

## T9 - Admin: mutaciones/acciones GraphQL y degradación segura
- **Objetivo:** Migrar `cambiarEstadoPedido`, `cambiarRol`, `probarConexion`, `reportePorOrigen`; acciones sin equivalente GraphQL muestran mensaje claro sin llamar REST legacy.
- **Test que la cubre:** `CA-4: acciones admin envían input en variables`; `CA-8: fallo de acción no borra tabla/listado visible`.
- **Criterios:** CA-4, CA-5, CA-6, CA-7, CA-8.

## T10 - Admin: excepción de upload de imagen
- **Objetivo:** Mantener upload en `POST /api/admin/imagenes` con `FormData`; aislarlo como única excepción y no pasarlo por `graphql.js`.
- **Test que la cubre:** `CA-9: submit de upload usa POST /api/admin/imagenes con FormData`; `CA-2: no hay otros fetch REST en admin.js`.
- **Criterios:** CA-2, CA-9.

## T11 - HTML y wiring de módulos
- **Objetivo:** Actualizar `src/public/index.html` y `src/public/admin.html` para cargar sus scripts como módulos y soportar imports; mantener `barra.html` coherente.
- **Test que la cubre:** `CA-1: páginas cargan módulos que importan graphql.js`; smoke manual/E2E de carga.
- **Criterios:** CA-1, CA-2.

## T12 - Regla estática anti-fetch directo
- **Objetivo:** Asegurar por test/check que ningún JS frontend fuera de `graphql.js` hace `fetch(` a `/graphql` o `/api` salvo el bloque de upload admin.
- **Test que la cubre:** `CA-2: escaneo de fuentes frontend detecta solo graphql.js y upload admin como callers de fetch`.
- **Criterios:** CA-2, CA-9.

## T13 - Verificación final
- **Objetivo:** Ejecutar tests del feature y chequeos del repo sin modificar tests existentes.
- **Comandos:** `npm test`, `npm run typecheck` (y E2E/frontend si existe script configurado).
- **Test que la cubre:** N/A (confirmación de verde de CA-1..CA-9).
- **Criterios:** CA-1..CA-9.

## Notas de trazabilidad
- Cada `it(...)`/`test(...)` del feature debe incluir prefijo `CA-n:` en la descripción.
- Orden TDD por tarea: escribir test -> ver rojo -> implementar mínimo -> ver verde.
- No usar `innerHTML` para datos/mensajes; usar `textContent`.
- No interpolar valores de usuario en operaciones GraphQL; usar `variables`.
- No tocar tests existentes; si un test previo falla por contrato desactualizado, detenerse y escalar con la spec.
