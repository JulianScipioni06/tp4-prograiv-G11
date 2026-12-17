# Propuesta: F7 — Reseñas (`resenas`, `crearResena`)

## Objetivo
Exponer la funcionalidad de reseñas de la cafetería por GraphQL, manteniendo la persistencia existente (`comentarios`) y las correcciones de seguridad del TP4, agregando validación estricta y control de autenticación en la mutación.

## Alcance
- Query `resenas`: devuelve todas las reseñas ordenadas de la más nueva a la más vieja.
- Mutation `crearResena(texto, puntaje)`: crea una reseña asociada al usuario autenticado.
- Reutilización de `src/services/comentarios.service.ts` (y DB `comentarios`) como fuente de verdad.
- Validación de entrada con Zod en el resolver de la mutación.
- Mapeo de campos DB/servicio (`calificacion`, `creado_en`, `autor`) al tipo GraphQL `Resena` (`puntaje`, `creadaEn`, `autor`).

## Fuera de alcance
- Modificar/eliminar reseñas (no existe en el SDL actual).
- Paginación, filtros o moderación de reseñas.
- Cambios de esquema GraphQL (el SDL ya define `Resena`, `Query.resenas` y `Mutation.crearResena`).
- Sanitización HTML en servidor/CSP (se documenta la decisión XSS; el front escapa con `textContent`).

## Fragmento SDL (ya presente en `src/graphql/schema.graphql`)
```graphql
type Resena {
  id: ID!
  autor: String!
  texto: String!
  puntaje: Int!
  creadaEn: String!
}

type Query {
  resenas: [Resena!]!
}

type Mutation {
  crearResena(texto: String!, puntaje: Int!): Resena!
}
```

## Criterios de aceptación

### CA-1 — Listado público de reseñas
- **Dado** que existen reseñas almacenadas en la base
- **Cuando** un cliente (autenticado o no) ejecuta la query `resenas`
- **Entonces** la API responde `data.resenas` con la lista completa
- **Y** cada item expone `id`, `autor`, `texto`, `puntaje`, `creadaEn`
- **Y** la lista está ordenada de la más nueva a la más vieja.

### CA-2 — Listado vacío
- **Dado** que no existen reseñas almacenadas
- **Cuando** se ejecuta la query `resenas`
- **Entonces** la API responde `data.resenas` como arreglo vacío `[]` (sin error).

### CA-3 — Creación exitosa por usuario autenticado
- **Dado** un usuario autenticado en sesión
- **Cuando** ejecuta `crearResena` con `texto` de longitud entre 1 y 500 y `puntaje` entero entre 1 y 5
- **Entonces** la mutación retorna la `Resena` creada con `id` asignado, `autor` derivado del usuario en sesión, `texto` y `puntaje` recibidos, y `creadaEn` poblado
- **Y** la reseña queda persistida (aparece en una consulta posterior de `resenas`).

### CA-4 — Rechazo por falta de sesión
- **Dado** un request sin usuario autenticado
- **Cuando** ejecuta la mutation `crearResena`
- **Entonces** la respuesta contiene un error GraphQL con `extensions.code = "UNAUTHENTICATED"`
- **Y** no se crea ninguna reseña.

### CA-5 — Validación de texto (longitud)
- **Dado** un usuario autenticado
- **Cuando** ejecuta `crearResena` con `texto` vacío (`""`) o con más de 500 caracteres
- **Entonces** la respuesta contiene un error GraphQL con `extensions.code = "BAD_USER_INPUT"` y un mensaje claro en castellano
- **Y** no se crea ninguna reseña.

### CA-6 — Validación de puntaje (rango/tipo)
- **Dado** un usuario autenticado
- **Cuando** ejecuta `crearResena` con `puntaje` menor a 1, mayor a 5, o no entero (ej. `3.5`)
- **Entonces** la respuesta contiene un error GraphQL con `extensions.code = "BAD_USER_INPUT"` y un mensaje claro en castellano
- **Y** no se crea ninguna reseña.

### CA-7 — Validación de campos requeridos/tipo
- **Dado** un usuario autenticado
- **Cuando** ejecuta `crearResena` omitiendo `texto` o `puntaje`, o enviando tipos inválidos
- **Entonces** la respuesta contiene un error GraphQL con `extensions.code = "BAD_USER_INPUT"` (o el código de validación GraphQL equivalente normalizado a `BAD_USER_INPUT` por la capa de validación del resolver) con mensaje claro en castellano
- **Y** no se crea ninguna reseña.

### CA-8 — No exposición de detalles internos
- **Dado** un fallo interno al listar o crear reseñas (ej. error de DB)
- **Cuando** se ejecuta la operación
- **Entonces** el cliente recibe un error genérico (`INTERNAL_SERVER_ERROR`) sin stack trace ni detalles internos (garantizado por `formatError`).

### CA-9 — Manejo seguro de contenido (XSS almacenado)
- **Dado** un usuario autenticado
- **Cuando** crea una reseña cuyo `texto` contiene markup/script (ej. `<script>alert(1)</script>`)
- **Entonces** el valor se almacena tal cual (sin mutar el contenido) y se devuelve tal cual por la API
- **Y** la responsabilidad de renderizado seguro recae en el front, que debe mostrarlo con `textContent` (nunca `innerHTML`). Esta decisión se documenta en el diseño; no se introduce sanitización que altere el dato.

## Códigos de error esperados
| Caso | `extensions.code` |
|---|---|
| Sin sesión en `crearResena` | `UNAUTHENTICATED` |
| `texto` ausente, no string, vacío o longitud > 500 | `BAD_USER_INPUT` |
| `puntaje` ausente, no entero, < 1 o > 5 | `BAD_USER_INPUT` |
| Falla interna (DB/inesperada) | `INTERNAL_SERVER_ERROR` (formateado) |

## Riesgos / notas
- El servicio actual (`comentarios.service.ts`) no valida; la validación se impone en el resolver (Zod) antes de delegar, alineado con la arquitectura del proyecto.
- El servicio actual recibe `autor`/`calificacion`; el resolver mapea desde sesión (`autor`) y desde input (`puntaje` -> `calificacion`).
- El schema GraphQL ya está definido; no se requieren cambios de SDL ni `codegen` por este feature (solo si cambian tipos).
