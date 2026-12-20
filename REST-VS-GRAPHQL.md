# REST vs GraphQL en Cafetería Origen

Qué ganó y qué perdió el grupo al migrar la API de REST a GraphQL.

## Caché HTTP

**REST.** Los GET tienen una URL propia por recurso (por ejemplo `/api/productos`), así que el navegador y cualquier proxy pueden cachear la respuesta. Express ya agrega un `ETag` a cada respuesta, y el navegador lo usa para preguntar si algo cambió.

**GraphQL.** Todo viaja por `POST /graphql`, siempre a la misma URL, y los POST no se cachean por defecto. Perdimos la caché del navegador y de los proxies. Habría que resolverla en otro lugar (por ejemplo cachear por consulta en el servidor o usar consultas persistidas por GET).

**Mutaciones.** En GraphQL las mutaciones nunca se aceptan por GET. Apollo lo bloquea y lo cubre el test `CA-1`.

## Códigos de estado

**REST.** Cada error tiene su código HTTP: 400 entrada inválida, 401 sin sesión, 403 sin permiso, 404 no existe, 429 demasiados intentos, 500 error interno.

**GraphQL.** La respuesta normalmente es HTTP 200 y el error viene en el arreglo `errors`, con `extensions.code`: `BAD_USER_INPUT`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `TOO_MANY_REQUESTS` e `INTERNAL_SERVER_ERROR`. La ventaja es que el cliente puede recibir datos parciales junto con errores. La desventaja es que los monitores y logs que miran solo el código HTTP ya no ven los errores.

**Excepciones.** Algunas defensas sí cortan con un código HTTP, antes de que GraphQL ejecute nada: el batching da 400 y un body de más de 100 KB da 413.

## Subida de archivos

La subida de imágenes del panel se dejó como la única ruta REST (`POST /api/admin/imagenes`), con las validaciones del TP4. Subir archivos por GraphQL agrega riesgos que no valía la pena asumir, y es una limitación de GraphQL: no tiene una forma estándar de manejar archivos. Por eso el sistema quedó con dos tipos de entrada, `/graphql` y esa ruta REST.

## Cantidad de peticiones de la pantalla de pedidos

Medición tomada en DevTools (pestaña **Network**, filtro `Fetch/XHR`, con caché desactivada) al cargar la pantalla de pedidos. La versión REST del TP4 ya no está activa en esta rama, por lo que su fila queda como referencia sin medición en vivo.

| | Peticiones | Datos transferidos | Tiempo total |
|---|---|---|---|
| Antes (REST) | No medida en vivo | — | — |
| Después (GraphQL) | 6 (de 24 totales) | 16.7 kB (13.0 kB recursos) | 1.35 s |