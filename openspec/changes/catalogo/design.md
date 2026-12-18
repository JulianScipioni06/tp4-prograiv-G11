# Diseño: Catálogo (`productos`, `producto`)

## Resumen
Implementar `Query.productos` y `Query.producto` como resolvers delgados que validan el input, delegan en `src/services/catalogo.service.ts` y mapean la fila DB al tipo `Producto`. Sin cambios de SDL, sin `codegen` y sin lógica de negocio en la capa GraphQL. Ambas queries son públicas, igual que `GET /api/productos`.

## Componentes y responsabilidades

### 1. `src/graphql/resolvers/catalogo.resolver.ts` (nuevo)
- `Query.productos(_parent, args, _context)`:
  1. Validar `args.filtro` con Zod (`safeParse`): `tipo` enum válido, `origen`/`texto` strings, `precioMax` entero `>= 0`. Ante fallo, lanzar `GraphQLError` con `extensions.code = "BAD_USER_INPUT"` y el primer mensaje en castellano.
  2. Traducir el filtro GraphQL al contrato del servicio: `tipo` → minúsculas vía lista blanca, `origen` → `variedad`, `texto` → `q`, `precioMax` → `precioMax`.
  3. Llamar a `catalogoService.listar(filtros)`. No construir SQL.
  4. Mapear cada `ProductoConPrecio` al objeto GraphQL (ver tabla de mapeo).
- `Query.producto(_parent, args, _context)`:
  1. Validar `args.id` con Zod (`regex /^[1-9]\d*$/` y rango seguro de entero) → `BAD_USER_INPUT` si no pasa.
  2. Llamar a `catalogoService.obtener(id)` con el id validado (nunca concatenarlo).
  3. Si el servicio devuelve `null`, retornar `null` tal cual (sin error `NOT_FOUND`).
  4. Si devuelve una fila, mapearla igual que en `productos`.
- No se capturan excepciones del servicio: se dejan propagar a `formatearError`.
- Sin uso de `any`; se respetan los tipos generados en `src/graphql/generated/types.ts` (`Resolvers`, `FiltroProductos`, `Producto`).

### 2. `src/graphql/resolvers/index.ts` (modificar)
- Importar el resolver de catálogo y mergearlo en `resolvers.Query` junto al resolver existente de `yo`. No se sobrescriben otros campos.

### 3. `src/services/catalogo.service.ts` (modificar de forma mínima)
- Extender `FiltrosCatalogo` con `precioMax?: number` conservando `tipo?`, `variedad?` y `q?` (la ruta REST sigue funcionando sin cambios).
- En `listar()`, agregar la condición de precio con un placeholder más:
  `AND (COALESCE(gramos, 0) * COALESCE(precio_por_gramo, 0) + COALESCE(precio_base, 0)) <= $n`, haciendo `params.push(precioMax)` antes de usar `$n`.
- Mantener `SELECT * FROM productos WHERE activo = true`, el `ILIKE` parametrizado sobre `nombre`/`descripcion`, el `ORDER BY tipo, variedad NULLS FIRST, id` y el `rows.map((p) => ({ ...p, precio: calcularPrecio(p) }))`.
- `obtener(id)` ya usa `WHERE id = $1` con parámetro: no se modifica.
- Todas las condiciones siguen siendo `AND`; no se arma ninguna cláusula con texto del usuario (ver nota de parametrización abajo).

### 4. `src/graphql/seguridad.ts` (reutilizar, sin cambios)
- `formatearError` ya permite `BAD_USER_INPUT` y convierte cualquier otro código (o su ausencia) en `INTERNAL_SERVER_ERROR` con mensaje `Error interno del servidor`. Es la única capa que decide qué se muestra al cliente.

## Contrato de filtros (GraphQL → servicio → SQL)
| GraphQL (`FiltroProductos`) | Servicio (`FiltrosCatalogo`) | Condición SQL | Protección |
|---|---|---|---|
| `tipo: EXPRESO / FILTRADO / PASTELERIA` | `tipo: 'espresso' / 'filtrado' / 'pasteleria'` | `AND tipo = $n` | Lista blanca `Record<TipoProducto, string>` + parámetro |
| `origen: "Brasil"` | `variedad: "Brasil"` | `AND variedad = $n` | Parámetro |
| `texto: "café"` | `q: "café"` | `AND (nombre ILIKE $n OR descripcion ILIKE $n)` con `%${q}%` como valor del parámetro | Parámetro |
| `precioMax: 5000` | `precioMax: 5000` | `AND (COALESCE(gramos, 0) * COALESCE(precio_por_gramo, 0) + COALESCE(precio_base, 0)) <= $n` | Parámetro |
| ausente o `null` | campo ausente | no se agrega condición | — |

Nota de parametrización: en el SQL sólo se escriben literals fijos y los marcadores `$1`, `$2`, ...; el número de marcador se calcula con `params.length + 1` y el valor se apila en `params` antes de usarlo. Bajo ningún concepto se interpone directamente un valor de `args` en la cadena SQL (ni en el `ORDER BY`, que es constante).

## Mapeo de datos (fila de `productos` → `Producto` GraphQL)
| DB / servicio | GraphQL | Regla |
|---|---|---|
| `id: number` | `id: ID!` | `String(id)` |
| `tipo: 'espresso' \| 'filtrado' \| 'pasteleria'` | `tipo: TipoProducto!` | Mapa inverso a `EXPRESO` / `FILTRADO` / `PASTELERIA` |
| `nombre: string` | `nombre: String!` | Directo |
| `tamano: string \| null` | `tamanio: String` | Directo (cuidar la diferencia de ortografía) |
| `gramos: number \| null` | `gramosCafe: Int` | Directo |
| `variedad: string \| null` | `variedad: Variedad` | Si hay variedad: `{ nombre: variedad, descripcion: NOTAS_ORIGEN[variedad] }` (de `src/catalogo.ts`); si es `null`: `null` |
| `ProductoConPrecio.precio: number` | `precio: Int!` | Directo; ya calculado por el servicio con `calcularPrecio()` |

## Validación y errores
- Zod en el resolver: `filtro` (objeto opcional, con `precioMax: z.number().int().nonnegative()`, `texto`/`origen: z.string()`, `tipo` enum) e `id` (string de dígitos, positivo). `safeParse` + primer `issue.message` → `GraphQLError(..., { extensions: { code: 'BAD_USER_INPUT' } })`.
- GraphQL ya rechaza `tipo` desconocido antes del resolver; la lista blanca es defensa en profundidad para los valores minúsculos que llegan al servicio.
- Errores de base o de cálculo: se propagan sin transformación desde el resolver; `formatearError` los convierte en `INTERNAL_SERVER_ERROR` genérico. No se exponen `stacktrace`, SQL ni parámetros.
- No se usa `NOT_FOUND` en ningún caso de este feature.

## Autorización
- `productos` y `producto` son lecturas públicas: no se consulta `context.usuario` ni se exige rol (`ADMIN`, `BARISTA`, `MOZO`, `CLIENTE`). Coherente con las rutas REST originales.
- No hay campos sensibles anidados en `Producto`/`Variedad` que requieran autorización adicional.

## Prevención de N+1
- No aplica: `Producto` y `Variedad` sólo tienen campos escalares y el objeto `Variedad` se arma en memoria desde la misma fila. No se necesita `DataLoader` ni consultas por campo.

## Decisiones y riesgos
- **Fórmula de precio duplicada:** `precioMax` debe filtrarse en SQL para cumplir con "consultas parametrizadas", pero `calcularPrecio()` vive en JavaScript. Se acepta la expresión SQL equivalente (`gramos * precio_por_gramo + precio_base`, con `COALESCE` para `NULL`) sólo para el filtro; la salida siempre usa `calcularPrecio()`. Los tests deben fijar que ambas coinciden (CA-2 y CA-3). Si cambia la regla de negocio, hay que actualizar ambos lugares en el mismo commit.
- **Origen = variedad:** el filtro `origen` usa la columna `variedad` porque es donde la base guarda Brasil/Colombia/Etiopía; no se agrega un campo `origen` al SDL.
- **Comodines en `texto`:** se mantiene el comportamiento heredado (`%${q}%` sobre `nombre` y `descripcion`). `%` y `_` siguen siendo comodines de `ILIKE`, pero al ir como parámetro no pueden alterar la estructura de la consulta.
- **Productos inactivos:** `listar()` sigue filtrando `activo = true`; `obtener()` no filtra por `activo` para no romper la ruta REST. CA-4 se limita a ids inexistentes.
- **Sin cambios de esquema:** el SDL y `src/graphql/generated/types.ts` ya contienen `FiltroProductos`, `TipoProducto`, `Producto`, `Variedad`, `Query.productos` y `Query.producto`; no hace falta `npm run codegen`.

## Archivos previstos
- Crear: `src/graphql/resolvers/catalogo.resolver.ts`.
- Modificar: `src/graphql/resolvers/index.ts`, `src/services/catalogo.service.ts`.
- Reutilizar sin cambios: `src/catalogo.ts` (`calcularPrecio`, `NOTAS_ORIGEN`), `src/graphql/seguridad.ts`, `src/graphql/contexto.ts`.
- Tests (fase TDD posterior): `tests/graphql/catalogo.test.ts`, con `server.executeOperation` y/o Supertest según la convención del repo.

## Dependencias / supuestos
- `db.query` devuelve filas tipadas como `Producto` (`src/tipos.ts`); las columnas `NUMERIC` pueden llegar como `string` y `calcularPrecio()` ya las convierte con `Number(...)`.
- La sesión del contexto no es necesaria para estas queries; si hay `context.usuario`, se ignora.
- Los precios del catálogo son enteros, por lo que `precio: Int!` es compatible con el valor devuelto por `calcularPrecio()`.
