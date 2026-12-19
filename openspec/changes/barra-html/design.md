# Diseño técnico: `barra.html` (vista de barra)

## Contexto
Vista operativa para barra/cocina que consume la API GraphQL existente (`POST /graphql`) mediante `public/js/graphql.js`. La vista muestra pedidos activos y permite transicionar estados permitidos por F6.

## Contrato GraphQL usado (SDL existente, sin cambios)

```graphql
enum EstadoPedido {
  PENDIENTE
  EN_PREPARACION
  LISTO
  ENTREGADO
  CANCELADO
}

type Query {
  pedidos(mesaId: Int, estado: EstadoPedido, paginacion: PaginacionInput): [Pedido!]!
}

type Mutation {
  cambiarEstadoPedido(id: ID!, estado: EstadoPedido!): Pedido!
}
```

## Criterios de aceptación

### CA-1 — Carga inicial de pedidos activos en una sola query
- **Dado** un usuario autorizado con sesión válida y la vista `barra.html` cargada.
- **Cuando** se inicializa la página.
- **Entonces** la UI solicita pedidos activos (`PENDIENTE` y `EN_PREPARACION`) mediante `public/js/graphql.js` usando una sola operación GraphQL de carga inicial (una request) que incluye `id`, `estado`, `creadoEn`, `mesa { id numero }`, `items { cantidad subtotal producto { id nombre } }`.
- **Y** renderiza la lista de pedidos activos sin requerir una request adicional por pedido para obtener ítems o mesa.

### CA-2 — Render de información operativa y acciones por estado
- **Dado** pedidos activos recibidos.
- **Cuando** la vista los renderiza.
- **Entonces** cada pedido muestra estado, mesa (o indicación de retiro en barra si `mesa` es null), e ítems con cantidad y nombre de producto.
- **Y** muestra botones de acción según estado:
  - `PENDIENTE`: botón "Preparar" (`EN_PREPARACION`) y botón "Cancelar" (`CANCELADO`)
  - `EN_PREPARACION`: botón "Marcar listo" (`LISTO`)
  - otros estados no activos: no se muestran como activos (o no muestran acciones de barra)

### CA-3 — Avance/cancelación de estado vía mutation GraphQL
- **Dado** un pedido activo visible.
- **Cuando** el usuario hace click en una acción válida.
- **Entonces** la UI llama `cambiarEstadoPedido(id, estado)` vía `public/js/graphql.js` con variables.
- **Y** al éxito actualiza la UI (quita el pedido de activos o actualiza su estado) sin recargar la página.
- **Y** deshabilita controles del pedido mientras la mutación está en curso para evitar doble submit.

### CA-4 — Polling automático cada 10 segundos
- **Dado** la vista abierta.
- **Cuando** transcurren 10 segundos desde la última actualización programada.
- **Entonces** la vista vuelve a consultar pedidos activos usando la misma query de carga/refresco.
- **Y** el polling continúa mientras la página esté activa.
- **Y** un refresh manual (si existe) reutiliza la misma función de carga (sin duplicar lógica).

### CA-5 — Manejo de errores con `textContent` sin perder estado de UI
- **Dado** un error de red, GraphQL (`UNAUTHENTICATED`, `FORBIDDEN`, `BAD_USER_INPUT`, `INTERNAL_SERVER_ERROR`) o respuesta inesperada.
- **Cuando** falla la carga inicial, el polling o una mutación.
- **Entonces** la UI muestra un mensaje de error legible en un contenedor dedicado usando `textContent` (no `innerHTML`).
- **Y** no borra la lista de pedidos ya renderizada si el fallo ocurre durante polling/refresco/acción.
- **Y** mantiene controles utilizables (o los re-habilita) tras el error.

### CA-6 — Seguridad básica de UI y robustez
- **Dado** datos provenientes de la API.
- **Cuando** se renderizan pedidos/mensajes.
- **Entonces** el texto dinámico se inserta con `textContent`/nodos DOM (sin interpolación HTML insegura).
- **Y** la UI maneja arrays vacíos mostrando estado "Sin pedidos activos" sin romperse.
- **Y** errores inesperados no muestran stack traces ni detalles técnicos crudos.

## Diseño de implementación (para fase TDD/código)

### Estructura propuesta
- `public/barra.html`: estructura semántica (header, contenedor de estado/error, lista de pedidos, botón refrescar opcional).
- `public/js/graphql.js`: helper `graphqlRequest(query, variables)` que hace `fetch('/graphql', { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({query, variables}) })`; devuelve `data` o lanza error normalizado.
- `public/js/barra.js`: lógica de vista (estado en memoria, render, carga, polling, acciones).

### Query única de carga/refresco
Usar una sola operación con alias para traer ambos estados activos en una request:

```graphql
query PedidosActivosBarra {
  pendientes: pedidos(estado: PENDIENTE, paginacion: { first: 50, offset: 0 }) {
    id estado creadoEn
    mesa { id numero }
    items { cantidad subtotal producto { id nombre } }
  }
  enPreparacion: pedidos(estado: EN_PREPARACION, paginacion: { first: 50, offset: 0 }) {
    id estado creadoEn
    mesa { id numero }
    items { cantidad subtotal producto { id nombre } }
  }
}
```

Motivo: cumple "una sola query/request" y evita depender de soporte de filtros OR inexistente.

### Flujo UI
1. `init()` registra handlers, ejecuta `cargarPedidosActivos({ modo: 'inicial' })` y arranca `setInterval` de 10s.
2. `cargarPedidosActivos()`:
   - marca estado de carga (sin vaciar lista previa en refresco)
   - llama `graphqlRequest(PEDIDOS_ACTIVOS_QUERY)`
   - combina `pendientes + enPreparacion`, ordena por `creadoEn/id`
   - renderiza lista completa
   - limpia mensaje de error si éxito
3. `cambiarEstado(id, estado)`:
   - deshabilita botones del pedido
   - ejecuta mutation
   - recarga lista (o actualiza estado local) y maneja error
4. Ante error:
   - `mostrarError(mensaje)` con `textContent`
   - conserva `state.pedidos` y DOM anterior

### Manejo de errores (UI)
- Mapear mensajes por código GraphQL cuando exista:
  - `UNAUTHENTICATED`: "Tu sesión expiró. Volvé a iniciar sesión."
  - `FORBIDDEN`: "No tenés permisos para ver o actualizar pedidos."
  - `BAD_USER_INPUT`: mensaje del servidor si es claro, fallback genérico
  - `INTERNAL_SERVER_ERROR`/otros: "No se pudieron cargar los pedidos. Intentá nuevamente."
- Nunca usar `innerHTML` para mensajes ni datos.

## Trazabilidad (CA -> tests esperados)
- CA-1: test de carga inicial hace 1 request GraphQL y renderiza pedidos con items/mesa.
- CA-2: test de render por estado (botones correctos).
- CA-3: test de click en acción dispara mutation con variables y actualiza UI.
- CA-4: test con timers fake verifica polling cada 10s.
- CA-5: test de fallo en polling/mutación muestra error con `textContent` y conserva lista previa.
- CA-6: test de escape/render seguro (sin `innerHTML`) y estado vacío.