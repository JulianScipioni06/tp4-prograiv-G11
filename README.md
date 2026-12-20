# ☕ Cafetería Origen — API GraphQL (TP Final)

Migración de la API REST de **Cafetería Origen** a **GraphQL** con Apollo Server 4, Express, TypeScript estricto y PostgreSQL, conservando las 24 correcciones de seguridad del TP4 y sumando las protecciones propias de GraphQL (fallas 25 a 32).

* **Herramienta SDD elegida:** **OpenSpec** (`openspec/changes/`)
* **Video (3–5 min):** (https://drive.google.com/file/d/1zAqFsZBn4gA4FlwcHp6jCRXu_w9Xvrh7/view?usp=drive_link)

---

## 1. Levantar el proyecto

Requisitos: **Docker Desktop** (o Docker Engine + Compose v2).

```bash
docker compose up -d --build
```

| Qué | Dónde |
|---|---|
| Sitio web (clientes) | http://localhost:8080 |
| Cola de la barra (barista/personal) | http://localhost:8080/barra.html |
| Panel de administración | http://localhost:8080/admin.html |
| API GraphQL | http://localhost:8080/graphql (`POST`) |
| Subida de imágenes (única ruta REST conservada) | `POST /api/admin/imagenes` |
| Healthcheck | http://localhost:8080/api/salud |

Otros comandos útiles:

```bash
docker compose ps              # estado de los contenedores
docker compose logs -f app     # logs de la aplicación
docker compose restart app     # reiniciar tras editar código
docker compose down            # bajar los contenedores
docker compose down -v         # bajar TODO y borrar la base (volumen)
```

---

## 2. Cómo correr cada nivel de tests y chequeos

```bash
# Chequeo de tipos TypeScript (strict: true, sin any)
docker compose exec app npm run typecheck

# Unitarios, resolvers e integración HTTP (Vitest)
docker compose exec app npm test

# Batería de seguridad GraphQL (fallas 25 a 32 y migración TP4)
docker compose exec app npm run test:seguridad

# Análisis estático de controles de seguridad (37/37 críticos)
docker compose exec app npm run check:security

# Regenerar tipos desde src/graphql/schema.graphql
docker compose exec app npm run codegen

# Tests E2E con Playwright (correr desde el host con Docker levantado)
npm run test:e2e
```

---

## 3. Esquema final (`src/graphql/schema.graphql`)

```graphql
enum TipoProducto {
  EXPRESO
  FILTRADO
  PASTELERIA
}

enum EstadoPedido {
  PENDIENTE
  EN_PREPARACION
  LISTO
  ENTREGADO
  CANCELADO
}

enum Rol {
  ADMIN
  BARISTA
  MOZO
  CLIENTE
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

type ItemPedido {
  producto: Producto!
  cantidad: Int!
  subtotal: Int!
}

type Mesa {
  id: ID!
  numero: Int!
  pedidos(estado: EstadoPedido): [Pedido!]!
}

type Pedido {
  id: ID!
  mesa: Mesa
  estado: EstadoPedido!
  items: [ItemPedido!]!
  total: Int!
  creadoEn: String!
}

type Resena {
  id: ID!
  autor: String!
  texto: String!
  puntaje: Int!
  creadaEn: String!
}

type Usuario {
  id: ID!
  usuario: String!
  rol: Rol!
}

type ReporteOrigen {
  origen: String!
  unidades: Int!
  facturado: Int!
}

input FiltroProductos {
  tipo: TipoProducto
  origen: String
  texto: String
  precioMax: Int
}

input ItemPedidoInput {
  productoId: ID!
  cantidad: Int!
}

input NuevoPedidoInput {
  mesaId: Int
  items: [ItemPedidoInput!]!
}

type Query {
  productos(filtro: FiltroProductos): [Producto!]!
  producto(id: ID!): Producto
  pedido(id: ID!): Pedido
  pedidos(mesaId: Int, estado: EstadoPedido): [Pedido!]!
  resenas: [Resena!]!
  reportePorOrigen(desde: String, hasta: String): [ReporteOrigen!]!
  usuarios: [Usuario!]!
  yo: Usuario
}

type Mutation {
  login(usuario: String!, contrasena: String!): Usuario!
  logout: Boolean!
  crearPedido(input: NuevoPedidoInput!): Pedido!
  cambiarEstadoPedido(id: ID!, estado: EstadoPedido!): Pedido!
  crearResena(texto: String!, puntaje: Int!): Resena!
  cambiarRol(usuarioId: ID!, rol: Rol!): Usuario!
  probarConexion(host: String!): Boolean!
}
```

---

## 4. Ejemplos de operaciones

Todas las operaciones se envían por **`POST /graphql`** con `Content-Type: application/json`.

### Queries

#### `productos`
```graphql
query Productos($filtro: FiltroProductos) {
  productos(filtro: $filtro) {
    id
    tipo
    nombre
    tamanio
    variedad { nombre descripcion }
    precio
  }
}
```
Variables: `{ "filtro": { "tipo": "EXPRESO", "origen": "Brasil", "precioMax": 7000 } }`

#### `producto`
```graphql
query Producto($id: ID!) {
  producto(id: $id) {
    id
    nombre
    gramosCafe
    precio
  }
}
```
Variables: `{ "id": "5" }`

#### `pedido`
```graphql
query Pedido($id: ID!) {
  pedido(id: $id) {
    id
    estado
    total
    creadoEn
    mesa { id numero }
    items { cantidad subtotal producto { nombre precio } }
  }
}
```
Variables: `{ "id": "1" }`

#### `pedidos` *(requiere rol `BARISTA`, `MOZO` o `ADMIN`)*
```graphql
query Pedidos($mesaId: Int, $estado: EstadoPedido) {
  pedidos(mesaId: $mesaId, estado: $estado) {
    id
    estado
    total
    mesa { numero }
  }
}
```
Variables: `{ "estado": "PENDIENTE" }`

#### `resenas`
```graphql
query Resenas {
  resenas {
    id
    autor
    texto
    puntaje
    creadaEn
  }
}
```

#### `reportePorOrigen` *(requiere rol `ADMIN`)*
```graphql
query ReportePorOrigen($desde: String, $hasta: String) {
  reportePorOrigen(desde: $desde, hasta: $hasta) {
    origen
    unidades
    facturado
  }
}
```
Variables: `{ "desde": "2026-12-01", "hasta": "2026-12-31" }`

#### `usuarios` *(requiere rol `ADMIN`)*
```graphql
query Usuarios {
  usuarios {
    id
    usuario
    rol
  }
}
```

#### `yo`
```graphql
query Yo {
  yo {
    id
    usuario
    rol
  }
}
```

### Mutations

#### `login`
```graphql
mutation Login($usuario: String!, $contrasena: String!) {
  login(usuario: $usuario, contrasena: $contrasena) {
    id
    usuario
    rol
  }
}
```
Variables: `{ "usuario": "barista", "contrasena": "<CLAVE>" }`

#### `logout`
```graphql
mutation Logout {
  logout
}
```

#### `crearPedido`
```graphql
mutation CrearPedido($input: NuevoPedidoInput!) {
  crearPedido(input: $input) {
    id
    estado
    total
    mesa { numero }
  }
}
```
Variables: `{ "input": { "mesaId": 4, "items": [{ "productoId": "5", "cantidad": 2 }, { "productoId": "19", "cantidad": 1 }] } }`

#### `cambiarEstadoPedido` *(requiere rol `BARISTA` o `ADMIN`)*
```graphql
mutation CambiarEstadoPedido($id: ID!, $estado: EstadoPedido!) {
  cambiarEstadoPedido(id: $id, estado: $estado) {
    id
    estado
  }
}
```
Variables: `{ "id": "1", "estado": "EN_PREPARACION" }`

#### `crearResena` *(requiere sesión)*
```graphql
mutation CrearResena($texto: String!, $puntaje: Int!) {
  crearResena(texto: $texto, puntaje: $puntaje) {
    id
    autor
    texto
    puntaje
    creadaEn
  }
}
```
Variables: `{ "texto": "Excelente espresso", "puntaje": 5 }`

#### `cambiarRol` *(requiere rol `ADMIN`)*
```graphql
mutation CambiarRol($usuarioId: ID!, $rol: Rol!) {
  cambiarRol(usuarioId: $usuarioId, rol: $rol) {
    id
    usuario
    rol
  }
}
```
Variables: `{ "usuarioId": "5", "rol": "MOZO" }`

#### `probarConexion` *(requiere rol `ADMIN`)*
```graphql
mutation ProbarConexion($host: String!) {
  probarConexion(host: $host)
}
```
Variables: `{ "host": "127.0.0.1" }`

---

## 5. Documentación y entregables

* [`AGENTS.md`](AGENTS.md) — contexto, reglas SDD → TDD, tipado sin `any` y seguridad para el agente.
* [`SEGURIDAD-GRAPHQL.md`](SEGURIDAD-GRAPHQL.md) — análisis y mitigación de las fallas 25 a 32.
* [`REST-VS-GRAPHQL.md`](REST-VS-GRAPHQL.md) — comparativa de caché, códigos de estado, subida de archivos y métricas en DevTools.
* [`USO-DE-IA.md`](USO-DE-IA.md) — bitácora crítica del uso de agentes de IA (entradas 1 a 8).
* [`openspec/changes/`](openspec/changes/) — especificaciones OpenSpec (`proposal.md`, `design.md`, `tasks.md`).
* [`docs/sesiones/`](docs/sesiones/) — sesiones exportadas del agente.