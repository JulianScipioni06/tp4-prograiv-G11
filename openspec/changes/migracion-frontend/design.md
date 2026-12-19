# Diseño: `migracion-frontend`

## Resumen
La migración centraliza el transporte GraphQL en un único módulo (`public/js/graphql.js`) y convierte las pantallas existentes (`src/public/index.html`, `src/public/admin.html`, y referencia `public/barra.html`) a operaciones nombradas con variables. Los módulos de UI no conocen detalles HTTP salvo el caso explícito de upload multipart en admin.

## Arquitectura

### 1. Cliente GraphQL único (`public/js/graphql.js`)
Responsabilidad:
- Exponer `consultar(operacion, variables = {})`.
- Ejecutar `fetch('/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ query: operacion, variables }) })`.
- Parsear JSON; si la respuesta no es JSON válido, lanzar `Error` claro en castellano.
- Si `body.errors` existe y tiene elementos: tomar el primer error, lanzar `Error` con `message` y adjuntar `code` desde `extensions.code` cuando exista.
- Devolver `body.data`.

No responsabilidad:
- No construir strings GraphQL.
- No conocer DOM.
- No manejar CSRF de endpoints REST.

Contrato esperado por consumidores:
```js
import { consultar } from './graphql.js';
const data = await consultar(QUERY_PRODUCTOS, { filtro: { texto } });
```

### 2. Sitio público (`src/public/js/app.js`)
- Reemplaza `api()/postJSON()/obtenerCsrf()` para datos GraphQL por `consultar()`.
- Define constantes de operación con nombre:
  - `QUERY_PRODUCTOS` (catálogo con filtros)
  - `QUERY_RESENAS`
  - `MUTATION_CREAR_PEDIDO`
  - `MUTATION_CREAR_RESENA` (o `crearResena` según SDL real; nombre de constante estable en frontend)
- Mapeos de UI:
  - Filtros UI (`tipo`, `variedad`, `q`) -> variables GraphQL (`filtro.tipo`, `filtro.origen`, `filtro.texto`) solo con valores presentes.
  - Pedido UI (`mesa`, `cliente`, carrito) -> `CrearPedidoInput` (`mesaId`/mesa según contrato final, `items[{productoId,cantidad}]`). No enviar campos no soportados.
  - Reseña UI (`autor` no se envía si la mutación usa sesión; `calificacion`) -> `crearResena(texto, puntaje)`.
- Selección mínima:
  - Catálogo: `id nombre tipo variedad { nombre } precio descripcion tamano` (solo los usados por cards/carrito).
  - Reseñas: `id autor texto puntaje creadaEn`.
  - Crear pedido: `id total estado creadoEn mesa { numero }` (lo necesario para confirmación).
  - Crear reseña: `id`.
- Estado ante error:
  - `enviarPedido`: no limpiar carrito ni formulario hasta recibir `data.crearPedido` sin `errors`.
  - `cargarProductos`/`cargarResenas`: ante error, mostrar mensaje y conservar render previo (no `replaceChildren()` antes de éxito).
- Render seguro:
  - Todo texto dinámico con `textContent`/nodos DOM.
  - No usar `innerHTML` para mensajes ni datos.

### 3. Panel admin (`src/public/js/admin.js`)
- Usa `consultar()` para datos/acciones GraphQL.
- Operaciones con nombre (constantes): sesión (`QUERY_YO`, `MUTATION_LOGIN`/`MUTATION_LOGOUT` si existen), pedidos (`QUERY_PEDIDOS`, `MUTATION_CAMBIAR_ESTADO_PEDIDO`), productos (`QUERY_PRODUCTOS_ADMIN`), usuarios (`QUERY_USUARIOS`, `MUTATION_CAMBIAR_ROL`), reporte (`QUERY_REPORTE_POR_ORIGEN`), conexión (`MUTATION_PROBAR_CONEXION`).
- Selección mínima por vista:
  - Resumen: campos agregables desde queries existentes (evitar pedir items si no se muestran).
  - Pedidos: `id estado total creadoEn mesa { numero } cliente`/campos equivalentes disponibles; sin items.
  - Productos: solo columnas visibles + id.
  - Usuarios: `id usuario rol`.
  - Reporte: `origen unidades facturado`.
- Excepción upload:
  - `subirArchivo` puede seguir usando `fetch('/api/admin/imagenes', { method:'POST', body: FormData, credentials:'include', headers CSRF si aplica })`.
  - No pasa por `graphql.js`; se documenta como única excepción de red.
- Flujos sin operación GraphQL equivalente:
  - No llamar endpoints REST legacy (`/api/admin/productos`, `/api/_diagnostico`, `/api/admin/cambiar-contrasena`, etc.).
  - Mostrar mensaje claro: "Esta acción no está disponible en la API GraphQL." y conservar estado actual.

### 4. HTML
- `src/public/index.html`: carga `./js/app.js` como módulo (`type="module"`) para permitir `import { consultar } from './graphql.js'`.
- `src/public/admin.html`: carga `./js/admin.js` como módulo.
- `public/barra.html` ya usa módulo y sirve como referencia.
- No se agregan handlers inline ni scripts con interpolación de datos.

## Manejo de errores (contrato UI)
- Condición de error: `!response.ok` de red/parse o `body.errors.length > 0`.
- Mensaje al usuario: `error.message` (GraphQL) o mensaje genérico en castellano para fallos de red/parse.
- Presentación: elemento de feedback existente, `textContent`, clases de estado (`is-error`/`is-ok`) sin HTML.
- No registrar secretos ni stack traces en UI.
- Ante error se preserva:
  - carrito y formulario de pedido;
  - lista de productos/reseñas/pedidos/usuarios ya visible;
  - selección de filtros/inputs del usuario.

## Seguridad
- Sin concatenación de input en operaciones: usar variables GraphQL.
- Operaciones nombradas para trazabilidad y compatibilidad con allowlist/server-side rules.
- `credentials: 'include'` solo hacia mismo origen `/graphql`.
- Sin `innerHTML`, `eval`, ni inserción de HTML no confiable.
- No exponer tokens/CSRF en logs; CSRF de upload solo en header hacia endpoint permitido.

## Mapeo de cobertura de criterios
- CA-1/CA-2: cliente único + regla de no `fetch` fuera de `graphql.js` (excepto upload).
- CA-3/CA-4: constantes nombradas + variables.
- CA-5: selección de campos por operación.
- CA-6/CA-7/CA-8: manejo `errors` con 200, `textContent`, preservación de estado.
- CA-9: upload admin mantiene `POST /api/admin/imagenes`.

## Validación prevista (fase TDD posterior)
- Unit tests de `consultar()` con `fetch` mockeado: body OK, `errors` con 200, JSON inválido, propagación de `code`.
- Tests DOM (Vitest + jsdom) para `app.js` y `admin.js`: no vaciar carrito en error, no usar `innerHTML`, operaciones con variables.
- Test estático/lint de grep en tests: ningún `fetch(` en `src/public/js` excepto `graphql.js` y bloque upload de admin.
- E2E Playwright: flujo catálogo -> agregar -> pedido con fallo simulado conserva carrito; admin muestra error GraphQL.
