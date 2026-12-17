# Diseño: F7 — Reseñas

## Resumen
Implementar `Query.resenas` y `Mutation.crearResena` como resolvers delgados que validan/autorizan y delegan en `src/services/comentarios.service.ts`. Sin cambios de SDL.

## Componentes y responsabilidades

### 1. `src/graphql/resolvers/resenas.resolver.ts` (nuevo)
Responsabilidad: adaptar GraphQL <-> servicio, sin lógica de negocio ni SQL.

- `Query.resenas`:
  - Sin control de autenticación (lectura pública, igual que `GET /api/comentarios`).
  - Llama `listar()` del servicio.
  - Mapea cada fila DB a `Resena` GraphQL: `id` -> `String(id)`, `autor` -> `autor ?? "Anónimo"` (defensivo; la mutación siempre lo setea), `texto` -> `texto ?? ""`, `puntaje` -> `calificacion ?? 0`, `creadaEn` -> `creado_en.toISOString()`.

- `Mutation.crearResena`:
  1. **Auth**: si `!context.usuario` lanza `GraphQLError` con `extensions.code = "UNAUTHENTICATED"` y mensaje en castellano (ej. "Debés iniciar sesión para crear una reseña.").
  2. **Validación Zod**: parsea `{ texto, puntaje }` con esquema estricto.
  3. **Delegación**: llama `crear({ autor: context.usuario.usuario, texto, calificacion: puntaje })`.
  4. **Mapeo**: retorna la fila creada mapeada a `Resena`.

### 2. `src/graphql/resolvers/index.ts` (modificar)
- Importar y mergear el resolver de reseñas (`Query.resenas`, `Mutation.crearResena`).

### 3. `src/services/comentarios.service.ts` (reutilizado, sin cambios de contrato)
- Ya expone `listar()` y `crear()` con consultas parametrizadas (`$1,$2,$3`) — sin concatenación SQL.
- No se modifica su firma para minimizar riesgo; la validación "nueva" (reglas GraphQL) vive en el resolver. (El servicio sigue siendo utilizable por la ruta REST existente.)

## Validación (Zod) en el resolver

Esquema propuesto (en el resolver de mutación):
```ts
const crearResenaSchema = z.object({
  texto: z
    .string({ required_error: "El texto de la reseña es obligatorio.", invalid_type_error: "El texto de la reseña debe ser texto." })
    .trim()
    .min(1, "El texto de la reseña es obligatorio.")
    .max(500, "El texto de la reseña no puede superar los 500 caracteres."),
  puntaje: z
    .number({ required_error: "El puntaje es obligatorio.", invalid_type_error: "El puntaje debe ser un número entero." })
    .int("El puntaje debe ser un número entero.")
    .min(1, "El puntaje debe ser un entero entre 1 y 5.")
    .max(5, "El puntaje debe ser un entero entre 1 y 5."),
});
```

- Se usa `safeParse`. Si falla, se toma el primer `issue.message` y se lanza:
  `new GraphQLError(mensaje, { extensions: { code: "BAD_USER_INPUT" } })`.
- Esto cumple la regla de AGENTS.md: "Todo error de validación de Zod debe transformarse en un error GraphQL con `extensions.code: "BAD_USER_INPUT"` y mensaje claro en castellano".

## Manejo de errores
- `UNAUTHENTICATED`: lanzado explícitamente por el resolver antes de validar/consultar.
- `BAD_USER_INPUT`: lanzado por el resolver ante fallo de Zod (nunca se expone el objeto Zod).
- Errores inesperados (DB): se dejan propagar; `formatError` del servidor los normaliza a `INTERNAL_SERVER_ERROR` sin detalles internos (CA-8, ya cubierto por infraestructura de seguridad GraphQL).

## Decisión de seguridad: XSS almacenado (CA-9)
- **Riesgo conocido:** el texto de reseña puede contener HTML/JS malicioso (payload almacenado).
- **Decisión:** se guarda el texto **tal cual** (sin escapar/mutar en servidor) para preservar el contenido original y mantener consistencia con la estrategia actual del TP4.
- **Mitigación obligatoria en el cliente:** renderizar siempre con `textContent` (o equivalente seguro), nunca con `innerHTML`. Capa extra recomendada: CSP.
- **Por qué no sanitizar acá:** el schema/servicio no define un sanitizer compartido y mutar contenido en servidor puede ocultar el problema real de renderizado; la defensa correcta contra XSS almacenado en esta app es el escape en salida (front). La spec lo deja explícito para que no se "corrija" rompiendo el contrato.
- **Nota:** el SQL usa parámetros (`$1..$3`), por lo que no hay inyección SQL.

## Autorización
- `resenas` (Query): pública.
- `crearResena` (Mutation): requiere sesión (`context.usuario` no nulo). No se exige rol específico (cualquier usuario autenticado puede reseñar), coherente con que el REST original era público pero la migración GraphQL endurece a autenticado; el criterio CA-4 lo fija.

## Mapeo de datos
| DB (`comentarios`) | Servicio | GraphQL (`Resena`) |
|---|---|---|
| `id` serial | `id: number` | `id: ID!` (String) |
| `autor` text | `autor: string|null` | `autor: String!` (fallback defensivo `"Anónimo"`) |
| `texto` text | `texto: string|null` | `texto: String!` (fallback defensivo `""`) |
| `calificacion` int | `calificacion: number|null` | `puntaje: Int!` |
| `creado_en` timestamptz | `creado_en: Date` | `creadaEn: String!` (ISO) |

## Consideraciones de N+1
No aplica: `Resena` no tiene relaciones que requieran `DataLoader` (campos escalares solamente).

## Archivos previstos
- Crear: `src/graphql/resolvers/resenas.resolver.ts`
- Modificar: `src/graphql/resolvers/index.ts`
- Tests (fase TDD, posterior): `tests/graphql/resenas.test.ts` (o nombre equivalente según convención del repo) usando `server.executeOperation`/helpers existentes.

## Dependencias / supuestos
- `context.usuario.usuario` contiene el nombre/username a persistir como autor (según `ContextoGraphQL`).
- El servidor GraphQL ya configura `formatError`, CSRF, límites y auth de contexto (infra existente); este feature solo los respeta.
