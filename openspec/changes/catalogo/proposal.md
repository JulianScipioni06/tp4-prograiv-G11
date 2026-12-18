# Propuesta: Catálogo (`productos`, `producto`)

## Objetivo
Exponer el catálogo de la cafetería por GraphQL reutilizando la base de datos, `src/services/catalogo.service.ts` y `calcularPrecio()` del TP4, sin modificar las correcciones de seguridad ya aplicadas ni el contrato REST existente.

## Alcance
- Query `productos(filtro: FiltroProductos): [Producto!]!`: listado público de productos activos.
- Filtros opcionales `tipo`, `origen`, `texto` y `precioMax`, combinados con `AND`, resueltos exclusivamente con consultas parametrizadas (`$1`, `$2`, ...) y lista blanca para `tipo`.
- Query `producto(id: ID!): Producto`: devuelve el producto por id o `null` si no existe.
- Mapeo de la fila de `productos` al tipo GraphQL `Producto` (`id`, `tipo`, `nombre`, `tamanio`, `gramosCafe`, `variedad`, `precio`).
- `precio` calculado con `calcularPrecio()` (regla de negocio del TP4), nunca con `precio_base` crudo.
- Validación del input con Zod en el resolver y errores GraphQL con códigos controlados; los fallos internos se normalizan con `formatearError` de `src/graphql/seguridad.ts`.
- Resolvers delgados: validan/authorizan y delegan en el servicio; sin SQL ni lógica de precios en el resolver.

## Fuera de alcance
- Mutaciones de catálogo (`crear`, `actualizar`, `eliminar`): no están en el SDL y no se agregan.
- Cambios de `src/graphql/schema.graphql` ni ejecución de `npm run codegen` (el SDL y los tipos generados ya incluyen ambas queries).
- Cambios de contrato de las rutas REST `GET /api/productos` y `GET /api/productos/:id`.
- Paginación, orden configurable ni filtros adicionales.
- Escritura de tests o código de implementación en esta etapa: esta propuesta es la especificación previa al ciclo SDD → TDD.

## Fragmento SDL (ya presente en `src/graphql/schema.graphql`)
```graphql
enum TipoProducto {
  EXPRESO
  FILTRADO
  PASTELERIA
}

type Variedad {
  nombre: String!
  descripcion: String!
}

type Producto {
  id: ID!
  tipo: TipoProducto!
  nombre: String!
  tamanio: String
  gramosCafe: Int
  variedad: Variedad
  precio: Int!
}

input FiltroProductos {
  tipo: TipoProducto
  origen: String
  texto: String
  precioMax: Int
}

type Query {
  productos(filtro: FiltroProductos): [Producto!]!
  producto(id: ID!): Producto
}
```

## Criterios de aceptación

### CA-1 — Listar el catálogo completo
- **Dado** que existen productos con `activo = true` en la tabla `productos`
- **Cuando** un cliente (autenticado o no) ejecuta `{ productos { id tipo nombre precio } }` sin argumento `filtro` o con `filtro: null`
- **Entonces** `data.productos` contiene todos los productos activos, sin errores, en el orden ya establecido por el servicio (`ORDER BY tipo, variedad NULLS FIRST, id`)
- **Y** cada item expone `id` como `String`, `tipo` como enum en mayúsculas, `nombre`, `tamanio`, `gramosCafe`, `variedad` y `precio` según el mapeo definido en `design.md`.

### CA-2 — Filtrar por tipo, origen, texto y precioMax con consultas parametrizadas
- **Dado** un conjunto de productos en la base y un argumento `filtro` con uno o varios de `tipo`, `origen`, `texto` y `precioMax`
- **Cuando** se ejecuta `productos(filtro: ...)`
- **Entonces** se devuelven únicamente los productos que cumplen **todos** los filtros enviados a la vez: `tipo` se traduce por lista blanca (`EXPRESO`→`espresso`, `FILTRADO`→`filtrado`, `PASTELERIA`→`pasteleria`) y compara `productos.tipo`; `origen` compara la columna `variedad` (origen del café); `texto` busca `nombre` o `descripcion` con `ILIKE %texto%`; `precioMax` compara el precio calculado con `<= precioMax`
- **Y** todos esos valores viajan como parámetros de la consulta (`$1..$n`) con placeholders en el SQL: ningún valor proveniente del usuario se concatena al texto SQL
- **Y** un valor con comillas o fragmento SQL (por ejemplo `'; DROP TABLE productos; --`) se trata como dato literal, sin alterar la consulta, sin ampliar los resultados y sin dañar la tabla.

### CA-3 — Precio calculado con `calcularPrecio()`
- **Dado** un producto con `gramos`, `precio_por_gramo` y `precio_base` (columnas `NUMERIC` que PostgreSQL puede devolver como texto)
- **Cuando** se solicita el campo `precio` en `productos` o en `producto(id)`
- **Entonces** el valor devuelto es exactamente `calcularPrecio(fila)` (por ejemplo `27 * 140 + 2500 = 6280`), y no `precio_base`, `precio_por_gramo` ni un valor almacenado
- **Y** el resolver usa el `precio` que ya calcula el servicio (`ProductoConPrecio.precio`), sin reimplementar la fórmula ni convertir `NUMERIC` por su cuenta.

### CA-4 — `producto(id)` inexistente devuelve `null`
- **Dado** un `id` que no existe en la tabla `productos`
- **Cuando** se ejecuta `producto(id: "999999")`
- **Entonces** `data.producto` es `null` y la respuesta no contiene errores GraphQL (no se lanza `NOT_FOUND`)
- **Y** si el `id` recibido no es un entero positivo, la respuesta contiene un error con `extensions.code = "BAD_USER_INPUT"` y mensaje claro en castellano, sin consultar la base ni exponer el error de conversión.

### CA-5 — No exponer errores internos
- **Dado** un fallo interno durante la consulta (por ejemplo error de `db.query`, base caída o fallo inesperado en el cálculo)
- **Cuando** se ejecuta `productos` o `producto(id)`
- **Entonces** el cliente recibe un error GraphQL con `extensions.code = "INTERNAL_SERVER_ERROR"` y mensaje genérico `Error interno del servidor`
- **Y** la respuesta no incluye stack trace, texto de la SQL, parámetros, nombres de columnas ni mensajes originales de la base; la normalización la hace `formatearError`, sin `try/catch` que reenvíe el error crudo desde el resolver.

## Códigos de error esperados
| Caso | `extensions.code` | Mensaje / resultado |
|---|---|---|
| Filtro con tipos inválidos (`precioMax` negativo o no entero, `texto`/`origen` no string) o `tipo` fuera de la lista blanca | `BAD_USER_INPUT` | Mensaje claro en castellano |
| `producto(id)` con id no entero positivo | `BAD_USER_INPUT` | `El ID de producto debe ser un entero positivo.` |
| `producto(id)` inexistente | Sin error | `data.producto: null` |
| Falla interna (DB/inesperada) | `INTERNAL_SERVER_ERROR` | `Error interno del servidor`, sin detalles |

## Riesgos / notas
- `precioMax` exige expresar en SQL la misma fórmula que `calcularPrecio()` para poder filtrar con un parámetro; el valor devuelto al cliente siempre se calcula en JavaScript con `calcularPrecio()`. La equivalencia entre ambas expresiones queda fijada por tests (CA-2 + CA-3).
- `origen` corresponde a la columna `variedad`, porque el tipo GraphQL `Producto` no expone un campo `origen`; los productos de pastelería (`variedad IS NULL`) quedan fuera cuando se filtra por origen.
- `obtener()` no filtra por `activo`: CA-4 cubre sólo ids inexistentes; el comportamiento heredado para productos inactivos existentes se mantiene para no romper la ruta REST.
- La validación con Zod se aplica también en estas queries (además de la regla de mutaciones de AGENTS.md) para convertir entradas inválidas en `BAD_USER_INPUT` y no depender de errores de PostgreSQL.
