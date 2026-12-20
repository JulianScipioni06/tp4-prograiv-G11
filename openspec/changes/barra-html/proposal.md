# Propuesta: `barra.html` (vista de barra)

## Objetivo
Definir la especificación para la vista `public/barra.html` (y su JS asociado) que permita a baristas/mozos ver pedidos activos y avanzar su estado usando GraphQL vía `public/js/graphql.js`, manteniendo seguridad de UI y consistencia con la API F6.

## Alcance
- Carga inicial de pedidos activos (`PENDIENTE` y `EN_PREPARACION`) en una sola query GraphQL, incluyendo `items` y `mesa`.
- Render de pedidos con información operativa mínima (estado, mesa, ítems/cantidades/producto).
- Botones de acción para avanzar estado según transición válida (`PENDIENTE -> EN_PREPARACION`, `EN_PREPARACION -> LISTO`) y cancelar cuando aplique (`PENDIENTE -> CANCELADO`).
- Polling automático cada 10 segundos para refrescar la vista.
- Manejo de errores visible en UI usando `textContent` (sin `innerHTML` para mensajes no confiables), sin perder el estado visible actual de la lista cuando falla un refresh/acción.
- Uso exclusivo de `public/js/graphql.js` para llamadas GraphQL.

## Fuera de alcance
- Implementación de código/tests (esta etapa es solo spec).
- Cambios en backend/schema (ya cubiertos por F6).
- Diseño visual avanzado/CSS completo.
- Gestión de autenticación completa en UI (se asume sesión existente/cookie).

## Dependencias / supuestos
- `src/graphql/schema.graphql` ya expone `pedidos(...)` y `cambiarEstadoPedido(...)`.
- Existe (o se creará en implementación) `public/js/graphql.js` como wrapper de transporte GraphQL (`POST /graphql`, JSON, `credentials` apropiadas).
- Los roles autorizados para operar pedidos son `ADMIN`, `BARISTA`, `MOZO` (F6/seguridad).
- La vista debe tolerar respuestas `UNAUTHENTICATED`/`FORBIDDEN`/`BAD_USER_INPUT`/`INTERNAL_SERVER_ERROR` sin romper el DOM.

## Riesgos
- `public/` y `public/js/graphql.js` no existen actualmente en el repo; la implementación deberá crear estructura de frontend respetando este spec.
- El polling puede pisar estado local si se reemplaza el DOM agresivamente; el diseño debe preservar UI/estado visible ante errores.