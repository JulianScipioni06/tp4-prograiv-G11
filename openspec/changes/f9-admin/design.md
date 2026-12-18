# Diseño: F9 - Administración (operaciones ADMIN)

## Resumen
Implementar 4 operaciones GraphQL exclusivas para rol `ADMIN` como resolvers delgados: validan sesión/rol, validan input con Zod, delegan en `services/` y mapean errores a códigos GraphQL controlados. No se exponen secretos de usuario ni se ejecutan comandos del sistema.

## Decisiones

### 1. Autorización
- Todas las operaciones de F9 requieren sesión autenticada.
- Si no hay `context.usuario`: `GraphQLError` con `extensions.code = "UNAUTHENTICATED"` y mensaje `"Necesitás iniciar sesión."`.
- Si `context.usuario.rol !== 'ADMIN'`: `GraphQLError` con `extensions.code = "FORBIDDEN"` y mensaje `"No tenés permisos para esta operación."`.
- La verificación se hace al inicio del resolver (patrón consistente con seguridad GraphQL existente).

### 2. `Query.usuarios`
- Delega en servicio de usuarios para obtener la lista.
- El resolver/servicio no debe exponer `password` ni otros campos sensibles. La respuesta GraphQL solo contiene `id`, `usuario`, `rol` (según SDL).
- Se usa consulta SQL parametrizada existente/nueva en `services/`; no se concatena input.
- Orden estable por id (o el definido por el servicio) para resultados deterministas.

### 3. `Mutation.cambiarRol`
- Input validado con Zod antes de consultar DB:
  - `usuarioId`: ID GraphQL string que representa entero positivo (`/^\d+$/`, valor > 0).
  - `rol`: enum Zod con valores `ADMIN | BARISTA | MOZO | CLIENTE`.
- Regla de negocio: un admin no puede cambiar su propio rol.
  - Comparación por id de sesión (`context.usuario.id`) contra `usuarioId` parseado.
  - Rechazo con `BAD_USER_INPUT` y mensaje claro en castellano (ej. `"No podés cambiar tu propio rol."`).
- Si el usuario objetivo no existe: `NOT_FOUND` con mensaje `"El usuario indicado no existe."`.
- La actualización debe modificar solo el campo `rol` (no usar actualización genérica masiva con campos arbitrarios).
- Respuesta: `Usuario` mapeado (`id` string, `usuario`, `rol`).

### 4. `Query.reportePorOrigen`
- Args opcionales `desde`, `hasta` (`String`, formato ISO de fecha/hora o fecha ISO).
- Validación Zod:
  - si `desde` viene: debe ser string ISO válido parseable a fecha.
  - si `hasta` viene: debe ser string ISO válido parseable a fecha.
  - si ambos vienen: `desde <= hasta`.
- Mensajes Zod en castellano; errores convertidos a `BAD_USER_INPUT`.
- El resolver delega en un servicio de reportes que reciba rango normalizado (o `undefined`).
- La consulta SQL debe ser parametrizada y solo agregar condiciones de fecha cuando corresponda.
- El resultado agrega por origen/variedad y retorna `ReporteOrigen` (`origen`, `unidades`, `facturado`), con números enteros/numéricos coherentes al schema.

### 5. `Mutation.probarConexion`
- Input validado con Zod: `host` string no vacío.
- Lista blanca estricta cerrada (constante en código del dominio GraphQL/servicio), comparación exacta tras normalización mínima definida (ej. trim). No se aceptan hosts fuera de la lista aunque sean sintácticamente válidos.
- Hosts sugeridos por el entorno del TP (definidos explícitamente en implementación/spec de seguridad): `localhost`, `127.0.0.1`, `db` (nombre del servicio docker). Solo esos valores exactos pasan la validación de lista blanca.
- **Prohibido**: `child_process.exec/spawn` con strings del usuario, `sh/bash`, concatenación de comandos, o cualquier invocación de shell.
- Implementación segura esperada: resolución/verificación acotada por API de Node (`dns.lookup`/`net` con timeout) o chequeo equivalente sin shell; la función recibe solo hosts ya permitidos por la lista blanca.
- Si el host no está en lista blanca: `BAD_USER_INPUT` con mensaje `"El host no está permitido."`.
- Si el host está permitido pero la conexión/prueba falla por red: retornar `false` (resultado de negocio) o error controlado según diseño final; no filtrar detalles internos. La spec prefiere `Boolean!` con `true/false` para hosts permitidos y `BAD_USER_INPUT` para host no permitido.
- Errores inesperados: se propagan y `formatError` responde `INTERNAL_SERVER_ERROR` genérico.

### 6. Manejo de errores
- Zod `safeParse` -> primer mensaje en castellano -> `GraphQLError` `BAD_USER_INPUT`.
- No exponer `stack`, SQL, rutas internas ni detalles de librerías.
- Códigos usados por F9: `UNAUTHENTICATED`, `FORBIDDEN`, `BAD_USER_INPUT`, `NOT_FOUND`, `INTERNAL_SERVER_ERROR` (este último via `formatError`).

## Fragmento SDL (contrato esperado)

```graphql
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

type Query {
  reportePorOrigen(desde: String, hasta: String): [ReporteOrigen!]!
  usuarios: [Usuario!]!
}

type Mutation {
  cambiarRol(usuarioId: ID!, rol: Rol!): Usuario!
  probarConexion(host: String!): Boolean!
}
```

Nota: el SDL completo ya existe en `src/graphql/schema.graphql`; F9 no debe cambiarlo salvo corrección aprobada por spec.

## Mapeo de datos

| Fuente | Campo | GraphQL |
|---|---|---|
| `usuarios.id` | number | `Usuario.id` String |
| `usuarios.username` | string | `Usuario.usuario` |
| `usuarios.rol` | string enum | `Usuario.rol` |
| agregado ventas por variedad/origen | variedad/origen | `ReporteOrigen.origen` |
| agregado ventas | suma cantidades | `ReporteOrigen.unidades` Int |
| agregado ventas | suma facturada | `ReporteOrigen.facturado` Int |

## Consideraciones de seguridad
- SQL parametrizado en toda consulta nueva/modificada de F9.
- Sin `any`.
- Sin exposición de password hash.
- `probarConexion` sin shell y con allowlist cerrada para evitar SSRF/command injection.
- `cambiarRol` no permite auto-escalado lateral accidental (auto-cambio bloqueado).

## Archivos previstos (implementación futura)
- Modificar: `src/graphql/resolvers/index.ts` (wiring) o agregar `src/graphql/resolvers/admin.resolver.ts` y componer.
- Modificar (mínimo): `src/services/usuarios.service.ts` y/o servicio específico para rol seguro.
- Modificar/agregar: `src/services/reportes.service.ts` (reporte por origen con rango).
- Agregar: servicio/util seguro para prueba de conexión (sin shell).
- Tests (fase TDD): `tests/graphql/admin.test.ts` (o archivos separados por operación) con Vitest.
