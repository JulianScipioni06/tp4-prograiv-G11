# Tareas: Catálogo (`productos`, `producto`)

> Regla: SDD aprobado antes de código. Cada tarea de implementación va precedida por su test (rojo → verde). No modificar tests existentes para que pasen. Prohibido `any`.

## T0 — Verificación de especificación y SDL
- **Objetivo:** Confirmar que `src/graphql/schema.graphql` y `src/graphql/generated/types.ts` ya exponen `FiltroProductos`, `Producto`, `Variedad`, `Query.productos` y `Query.producto`; no ejecutar `codegen`.
- **Test que la cubre:** N/A (sólo lectura de la spec y del SDL).
- **Criterios:** CA-1..CA-5 (precondición).

## T1 — Esqueleto de resolver y wiring
- **Objetivo:** Crear `src/graphql/resolvers/catalogo.resolver.ts` con `Query.productos` y `Query.producto`, y registrarlo en `src/graphql/resolvers/index.ts` sin sobrescribir `yo`.
- **Test que la cubre:** `CA-1: productos sin filtro responde una lista (puede estar vacía) y el campo existe`.
- **Criterios:** CA-1 (estructura).

## T2 — Listado completo y mapeo de campos
- **Objetivo:** Delegar en `catalogoService.listar()` y mapear `id`, `tipo` (minúsculas → enum), `nombre`, `tamanio`, `gramosCafe` y `variedad` (`{ nombre, descripcion }` desde `NOTAS_ORIGEN`, o `null`), conservando el orden del servicio.
- **Test que la cubre:** `CA-1: productos devuelve el catálogo activo completo con todos los campos mapeados y en el orden del servicio`.
- **Criterios:** CA-1.

## T3 — Filtros `tipo`, `origen` y `texto` parametrizados
- **Objetivo:** Validar `filtro` con Zod, traducir `tipo` por lista blanca, `origen` → `variedad`, `texto` → `q` y verificar que la SQL resultante usa `$n` con los valores en el array de parámetros (sin concatenar entrada del usuario).
- **Test que la cubre:** `CA-2: productos filtra por tipo, origen y texto simultáneamente`; `CA-2: un payload con comillas en texto no altera la SQL ni amplía resultados`.
- **Criterios:** CA-2.

## T4 — Filtro `precioMax` parametrizado y coherente con `calcularPrecio()`
- **Objetivo:** Extender `FiltrosCatalogo` con `precioMax?: number`, agregar la condición SQL con placeholder usando la misma fórmula que `calcularPrecio()` y comprobar que el resultado coincide con el precio devuelto.
- **Test que la cubre:** `CA-2: productos(filtro: {precioMax: N}) devuelve sólo productos con precio calculado <= N usando parámetros`; `CA-2: la condición de precioMax coincide con calcularPrecio()`.
- **Criterios:** CA-2, CA-3.

## T5 — Precio desde `calcularPrecio()` en ambas queries
- **Objetivo:** Asegurar que el campo `precio` de `productos` y `producto` toma `ProductoConPrecio.precio` (calculado en el servicio), sin recomputar ni usar `precio_base`.
- **Test que la cubre:** `CA-3: precio devuelve gramos * precio_por_gramo + precio_base (ej. 27*140+2500 = 6280) en productos y en producto(id)`.
- **Criterios:** CA-3.

## T6 — `producto(id)` inexistente e id inválido
- **Objetivo:** Retornar `null` cuando `obtener()` no encuentra la fila; validar el id con Zod antes de delegar y lanzar `BAD_USER_INPUT` con mensaje en castellano si no es entero positivo.
- **Test que la cubre:** `CA-4: producto(id: "999999") devuelve null sin errores`; `CA-4: producto(id: "abc") devuelve BAD_USER_INPUT y no consulta la base`.
- **Criterios:** CA-4.

## T7 — No exposición de errores internos y validación de filtros
- **Objetivo:** Verificar que los errores del servicio se propagan sin `try/catch` y que `formatearError` responde `INTERNAL_SERVER_ERROR` genérico; comprobar que los errores de Zod del filtro son `BAD_USER_INPUT`.
- **Test que la cubre:** `CA-5: un error de DB en productos/producto no expone stack trace, SQL ni parámetros`; `CA-2: precioMax negativo devuelve BAD_USER_INPUT con mensaje en castellano`.
- **Criterios:** CA-5, CA-2 (validación).

## T8 — Verificación final
- **Objetivo:** Ejecutar la suite del feature y los chequeos del repo sin tocar tests existentes.
- **Comandos:** `npm test`, `npm run typecheck`.
- **Test que la cubre:** N/A (confirmación de verde de CA-1..CA-5).
- **Criterios:** CA-1..CA-5.

## Notas de trazabilidad
- Todo `it(...)` en Vitest debe incluir el prefijo `CA-n:` en la descripción, tal como exige AGENTS.md.
- Orden TDD por tarea: escribir test → ver rojo → implementar mínimo → ver verde.
- No se modifica `src/graphql/schema.graphql`, no se corre `npm run codegen` y no se cambian las rutas REST.
- Si un test existente falla por este feature, detenerse y escalar: nunca editar un test ajeno para forzar el verde.
