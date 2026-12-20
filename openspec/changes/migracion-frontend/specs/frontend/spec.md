# Spec: Migración frontend a GraphQL (`migracion-frontend`)

## Resumen
Define el contrato de migración del frontend (sitio público y panel admin) para consumir la API exclusivamente mediante `POST /graphql` usando un cliente único `public/js/graphql.js`. Cubre transporte, forma de las operaciones, selección mínima de campos, manejo de errores GraphQL y preservación de estado/UI segura.

## Alcance
- Cliente único: `public/js/graphql.js` exporta `consultar(operacion, variables)`.
- Consumidores migrados: `src/public/js/app.js`, `src/public/js/admin.js` (y coherencia con `public/js/barra.js`).
- Excepción única de red fuera de `graphql.js`: subida de imagen del panel a `POST /api/admin/imagenes`.

## Criterios de aceptación

### CA-1 - Cliente GraphQL único
- **Dado** el frontend de la aplicación.
- **Cuando** cualquier pantalla necesita ejecutar una operación GraphQL.
- **Entonces** importa `consultar` desde `public/js/graphql.js` (o la ruta equivalente servida por esa pantalla) y no implementa su propio `fetch` a `/graphql`.
- **Y** `consultar(operacion, variables = {})` realiza un `POST /graphql` con `Content-Type: application/json`, `credentials: 'include'` y body JSON con `{ query: operacion, variables }`.

### CA-2 - Ningún otro archivo frontend hace fetch de datos
- **Dado** los archivos JS del frontend (sitio, admin, barra).
- **Cuando** se revisa el transporte de datos.
- **Entonces** ningún archivo distinto de `public/js/graphql.js` realiza `fetch('/graphql', ...)` ni `fetch('/api/...')` para operaciones de datos migradas.
- **Y** la única excepción permitida es la subida de imagen del panel admin, que puede usar `fetch` directo a `POST /api/admin/imagenes` con `FormData`.

### CA-3 - Operaciones con nombre como constantes
- **Dado** una operación GraphQL usada por el frontend.
- **Cuando** se define en el código del consumidor.
- **Entonces** está declarada como constante con nombre explícito (por ejemplo `const QUERY_PRODUCTOS = \`query Productos($filtro: FiltroProductos) { ... }\`` o `const MUTATION_CREAR_PEDIDO = \`mutation CrearPedido($input: CrearPedidoInput!) { ... }\``).
- **Y** el nombre de operación GraphQL (después de `query`/`mutation`) es estable y descriptivo; no se usan operaciones anónimas para flujos de la app.

### CA-4 - Variables para todo input del usuario (sin interpolación)
- **Dado** un valor ingresado por el usuario (filtros, texto de búsqueda, mesa, items, texto/puntaje de reseña, id/rol/host, etc.).
- **Cuando** el frontend construye la operación GraphQL.
- **Entonces** el valor se pasa en el objeto `variables` de `consultar`.
- **Y** el string de la operación no se construye por concatenación ni interpolación de valores del usuario (prohibido `${...}`/`+` con datos de entrada dentro de la query).

### CA-5 - Selección mínima de campos por pantalla
- **Dado** cada pantalla/consulta del frontend.
- **Cuando** se define la selección de campos GraphQL.
- **Entonces** solicita solo los campos necesarios para renderizar o confirmar la acción de esa pantalla.
- **Y** el menú/catálogo no pide `gramosCafe`.
- **Y** la lista de pedidos no pide `items`.
- **Y** no se agregan campos "por si acaso" no usados por la UI.

### CA-6 - Manejo de `errors` aunque HTTP sea 200
- **Dado** una respuesta de `/graphql` con HTTP 200 cuyo body contiene `errors`.
- **Cuando** `consultar()` procesa la respuesta.
- **Entonces** rechaza/lanza un error con el `message` del primer error GraphQL (y preserva `extensions.code` cuando exista).
- **Y** el consumidor muestra el mensaje al usuario.
- **Y** el caso de éxito solo se considera cuando no hay `errors` y existe `data` utilizable.

### CA-7 - Mensajes de error seguros con `textContent`
- **Dado** un error de red, parseo o GraphQL.
- **Cuando** la UI muestra el mensaje.
- **Entonces** lo inserta usando `textContent` (o creación de nodos de texto), nunca con `innerHTML`.
- **Y** no muestra stack traces, SQL ni detalles internos crudos.
- **Y** los datos renderizados provenientes de la API (nombres, texto de reseña, etc.) también se renderizan con `textContent`/nodos DOM.

### CA-8 - Preservación de estado ante errores
- **Dado** un estado de pantalla ya visible (carrito con items, listado cargado, formulario completado).
- **Cuando** falla una operación GraphQL (carga, refresh o mutación).
- **Entonces** la UI muestra el error y conserva el estado previo visible.
- **Y** si falla `crearPedido`, el carrito no se vacía y el formulario no se limpia.
- **Y** si falla un refresh de catálogo/pedidos/reseñas/usuarios, no se borran los datos ya renderizados.

### CA-9 - Subida de imagen admin por endpoint dedicado
- **Dado** el formulario de subida de imagen en `admin.html`.
- **Cuando** el usuario sube un archivo.
- **Entonces** el frontend envía el archivo con `POST /api/admin/imagenes` usando `FormData`.
- **Y** esta operación no se implementa como query/mutation GraphQL ni pasa por `consultar()`.
- **Y** el resto del panel admin usa GraphQL para sus operaciones de datos.

## Códigos de error relevantes (esperados del backend)
| Código | Manejo UI esperado |
|---|---|
| `BAD_USER_INPUT` | Mostrar `message` en castellano; conservar estado/formulario. |
| `UNAUTHENTICATED` | Mostrar mensaje de sesión requerida/expirada; no borrar estado visible. |
| `FORBIDDEN` | Mostrar mensaje de permisos; no borrar estado visible. |
| `NOT_FOUND` | Mostrar mensaje claro; no borrar estado visible. |
| `INTERNAL_SERVER_ERROR` | Mostrar mensaje genérico en castellano; no exponer detalles internos. |

## No objetivos / notas
- Esta spec no cambia el SDL ni el backend.
- Si una acción actual del admin no tiene operación GraphQL equivalente, la UI debe degradar con mensaje claro y no usar REST legacy (excepto upload de imagen).
- La corrección de XSS aplica a las superficies migradas: eliminar interpolaciones inseguras en renderizado.
