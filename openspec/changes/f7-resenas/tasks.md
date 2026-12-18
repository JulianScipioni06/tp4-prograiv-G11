# Tareas: F7 — Reseñas

> Regla: SDD aprobado antes de código. Cada tarea de implementación va precedida por su test (rojo -> verde). No modificar tests existentes para que pasen.

## T1 — Esqueleto de resolver de reseñas + wiring
- **Objetivo:** Crear `src/graphql/resolvers/resenas.resolver.ts` con la estructura mínima (`Query.resenas`, `Mutation.crearResena`) y registrarlo en `src/graphql/resolvers/index.ts`.
- **Test que la cubre:** `CA-1` / `CA-2` (smoke): `tests/graphql/resenas.test.ts` — "CA-2: resenas devuelve [] cuando no hay reseñas" (con servicio/mock devolviendo vacío) verifica que el campo existe y responde arreglo.
- **Criterios:** CA-1 (estructura), CA-2.

## T2 — Query `resenas` mapea y ordena
- **Objetivo:** Implementar `Query.resenas` delegando en `comentariosService.listar()` y mapeando `id/calificacion/creado_en` -> `id/puntaje/creadaEn` (ISO), preservando el orden (más nuevo a más viejo).
- **Test que la cubre:** `CA-1: resenas devuelve la lista completa con campos mapeados y ordenada de más nueva a más vieja`; `CA-2: resenas devuelve [] cuando no hay reseñas`.
- **Criterios:** CA-1, CA-2.

## T3 — Auth en `crearResena` (UNAUTHENTICATED)
- **Objetivo:** En `Mutation.crearResena`, rechazar requests sin `context.usuario` con `GraphQLError` `extensions.code = "UNAUTHENTICATED"` y mensaje en castellano, sin tocar el servicio.
- **Test que la cubre:** `CA-4: crearResena sin sesión devuelve UNAUTHENTICATED y no crea la reseña` (assert del code + que el servicio `crear` no fue llamado).
- **Criterios:** CA-4.

## T4 — Validación Zod de `texto`
- **Objetivo:** Definir esquema Zod y rechazar `texto` ausente/no-string/vacío (tras trim)/mayor a 500 con `BAD_USER_INPUT` y mensaje claro en castellano.
- **Test que la cubre:** `CA-5: crearResena rechaza texto vacío con BAD_USER_INPUT`; `CA-5: crearResena rechaza texto de más de 500 caracteres con BAD_USER_INPUT`.
- **Criterios:** CA-5, CA-7 (parte texto).

## T5 — Validación Zod de `puntaje`
- **Objetivo:** Extender el esquema Zod para rechazar `puntaje` ausente/no entero/<1/>5 con `BAD_USER_INPUT` y mensaje claro en castellano.
- **Test que la cubre:** `CA-6: crearResena rechaza puntaje menor a 1 con BAD_USER_INPUT`; `CA-6: crearResena rechaza puntaje mayor a 5 con BAD_USER_INPUT`; `CA-6: crearResena rechaza puntaje no entero con BAD_USER_INPUT`.
- **Criterios:** CA-6, CA-7 (parte puntaje).

## T6 — Creación exitosa (delegación + mapeo)
- **Objetivo:** Con input válido y sesión presente, delegar en `comentariosService.crear({ autor: context.usuario.usuario, texto, calificacion: puntaje })` y devolver la `Resena` mapeada.
- **Test que la cubre:** `CA-3: crearResena con sesión e input válido crea y devuelve la reseña`; `CA-9: crearResena almacena texto con markup tal cual (sin sanitizar)`.
- **Criterios:** CA-3, CA-9.

## T7 — Robustez ante fallos internos (confianza en formatError)
- **Objetivo:** Asegurar que errores inesperados del servicio se propaguen (no capturar/filtrar en resolver) para que `formatError` los normalice; agregar test que simule rechazo del servicio.
- **Test que la cubre:** `CA-8: error interno en resenas no expone detalles` (assert `extensions.code` interno genérico y ausencia de `stacktrace`/mensaje interno en la respuesta formateada).
- **Criterios:** CA-8.

## T8 — Verificación de regresión focalizada
- **Objetivo:** Ejecutar tests del feature y typecheck para confirmar verde sin tocar tests existentes.
- **Comando:** `npm test -- tests/graphql/resenas.test.ts` (o filtro equivalente) y `npm run typecheck`.
- **Test que la cubre:** N/A (ejecución de la suite del feature); confirma CA-1..CA-9 en verde.
- **Criterios:** CA-1..CA-9.

## Notas de trazabilidad
- Cada `it(...)` en Vitest debe incluir el prefijo `CA-n:` en la descripción.
- Orden de ejecución TDD por tarea: escribir test(s) -> ver rojo -> implementar mínimo -> ver verde.
- No se modifica `src/graphql/schema.graphql` ni se requiere `codegen` (SDL ya contiene F7).
- Si un test existente falla por esta feature, detenerse y escalar (no editar test ajeno).
