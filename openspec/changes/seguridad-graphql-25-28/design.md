# Diseño: `seguridad-graphql-25-28`

## Principios

1. **Una sola fuente de verdad:** todas las decisiones de seguridad GraphQL viven en `src/graphql/seguridad.ts`. `src/app.ts` sólo las conecta con Apollo y Express.
2. **Sin `any`:** cualquier tipo que no exponga una librería se declara localmente con `unknown` + assertividades tipadas o en un `.d.ts` ambiental. Está prohibido silenciar el compilador con `any`.
3. **Validación temprana:** alias, introspección y profundidad se implementan como `ValidationRule` de GraphQL (`validationRules` de Apollo), antes de ejecutar resolvers. Costo y paginación se validan en etapa de operación/resolver, donde ya se conocen las variables.
4. **Errores uniformes:** todo error propio lleva `extensions.code` del contrato y mensaje en castellano. `formatearError` es el único punto que decide qué se muestra al cliente.

## Fragmento SDL (cambio en `src/graphql/schema.graphql`)

Se agrega un input de paginación opcional y se expone en los campos de lista. Es un cambio compatible: los clientes actuales siguen funcionando con los valores por defecto.

```graphql
input PaginacionInput {
  "Cantidad de elementos por página. 1..50, por defecto 20."
  first: Int = 20
  "Desplazamiento desde el primer elemento. >= 0, por defecto 0."
  offset: Int = 0
}

type Query {
  productos(filtro: FiltroProductos, paginacion: PaginacionInput): [Producto!]!
  pedido(id: ID!): Pedido
  pedidos(
    mesaId: Int
    estado: EstadoPedido
    paginacion: PaginacionInput
  ): [Pedido!]!
  resenas(paginacion: PaginacionInput): [Resena!]!
  reportePorOrigen(desde: String, hasta: String): [ReporteOrigen!]!
  usuarios(paginacion: PaginacionInput): [Usuario!]!
  yo: Usuario
}

type Mesa {
  id: ID!
  numero: Int!
  pedidos(
    estado: EstadoPedido
    paginacion: PaginacionInput
  ): [Pedido!]!
}
```

`Mutation`, enums y tipos de dominio no cambian. Después de editar el SDL se ejecuta `npm run codegen`; el archivo generado se versiona junto al cambio. No se edita `src/graphql/generated/types.ts` a mano.

## Umbrales y configuración

| Constante | Valor | Aplicada en |
| --- | --- | --- |
| `MAX_ALIAS` | 10 | regla de validación de alias (CA-9) |
| `MAX_PROFUNDIDAD` | 6 | `graphql-depth-limit` (CA-12) |
| `MAX_COSTO` | 100 | plugin de complejidad (CA-13) |
| `MAX_PAGINA` | 50 | Zod + estimador de costo (CA-14) |
| `PAGINA_POR_DEFECTO` | 20 | SDL + Zod (CA-14) |
| `LOGIN_MAX_INTENTOS` | 5 | limitador por intento (CA-10) |
| `LOGIN_VENTANA_MS` | 900000 (15 min) | limitador por intento (CA-10) |
| `BODY_LIMIT` | `100kb` | `express.json` (CA-15, ya presente) |
| `allowBatchedHttpRequests` | `false` | `ApolloServer` (CA-11, ya implícito) |

Las constantes se exportan desde `seguridad.ts` para que los tests las importen en vez de repetir números mágicos.

## Archivos a tocar

### `src/graphql/seguridad.ts` (principal)

Pasa de contener sólo `formatearError` a exportar:

- `CODIGOS_ESPERADOS`: agregar `GRAPHQL_VALIDATION_FAILED` para no convertir errores de validación del cliente en `INTERNAL_SERVER_ERROR`. Se mantienen `BAD_USER_INPUT`, `NOT_FOUND`, `UNAUTHENTICATED`, `FORBIDDEN`, `TOO_MANY_REQUESTS`.
- `formatearError(formattedError, error)`: recorta la salida a `{ message, path, extensions: { code } }`. Todo código fuera de la lista blanca se transforma en `INTERNAL_SERVER_ERROR` con mensaje fijo. Nunca copia `extensions.stacktrace`, `originalError` ni mensajes internos.
- `reglaSinIntrospeccion(): ValidationRule`: recorre `__schema` y `__type`, emite `GraphQLError` con `extensions.code = 'FORBIDDEN'` y mensaje «La introspección está deshabilitada en producción.». Se activa sólo cuando `esProduccion`.
- `reglaLimiteAlias(max: number): ValidationRule`: para la operación seleccionada (y sus fragmentos), cuenta `Field.alias !== undefined`; si supera `max`, emite `BAD_USER_INPUT`.
- `crearReglasValidacion(opciones)`: devuelve `ValidationRule[]` con `depthLimit(MAX_PROFUNDIDAD, {}, callback)` de `graphql-depth-limit` (el callback lanza el `GraphQLError` con `BAD_USER_INPUT`), más las reglas anteriores. El callback del depth limit es el único lugar donde se personaliza el mensaje.
- `estimadorCosto`: estimador tipado para `graphql-query-complexity`. Campo escalar = 1; campo de lista paginada = `1 + Pagina * costoHijos`; campo de lista no paginada (por ejemplo `ItemPedido`) = `1 + 1 * costoHijos` porque sus items están acotados por reglas de negocio.
- `crearPluginSeguridad(opciones): ApolloServerPlugin<ContextoGraphQL>`: en `requestDidStart` → `didResolveOperation({ document, schema, request, operationName })`, llama a `getComplexity` con el estimador anterior y, si supera `MAX_COSTO`, lanza `GraphQLError` con `BAD_USER_INPUT`. Antes de eso valida los argumentos de paginación de la operación con el esquema Zod compartido con los resolvers.
- `esquemaPaginacion` (Zod): `first` entero 1..50 (default 20), `offset` entero 0..10000 (default 0). `ZodError` se convierte en `BAD_USER_INPUT` con mensaje «El tamaño de página debe estar entre 1 y 50.».
- `crearLimitadorLogin()` / `registrarIntentoLogin(clave, exito)`: `Map<string, number[]>` con timestamps; extrae los vencidos en cada llamada. La clave es `${ip}|${usuario.toLowerCase()}`. Cuenta **sólo fallos** (`exito === false`); si el bucket ya alcanzó `LOGIN_MAX_INTENTOS`, lanza `GraphQLError` con `TOO_MANY_REQUESTS` antes de consultar la base. Se invoca una vez por resolución del campo `login`, por lo que N alias en una sola request suman N intentos.

### `src/app.ts`

- Importar `crearReglasValidacion`, `crearPluginSeguridad` y pasarlos al constructor de `ApolloServer` junto a lo ya existente:

```ts
const esProduccion = nodeEnv === 'production';

const server = new ApolloServer<ContextoGraphQL>({
  typeDefs,
  resolvers,
  csrfPrevention: true,
  introspection: !esProduccion,
  nodeEnv,
  formatError: formatearError,
  validationRules: crearReglasValidacion({ esProduccion }),
  plugins: [
    ...(esProduccion ? [ApolloServerPluginLandingPageDisabled()] : []),
    crearPluginSeguridad({ maxCosto: MAX_COSTO, maxPagina: MAX_PAGINA }),
  ],
  allowBatchedHttpRequests: false,
  status400ForVariableCoercionErrors: true,
});
```

- `crearApp(opciones?: { nodeEnv?: string })`: permite forzar `production` en tests sin mutar `process.env` global. Por defecto usa `process.env.NODE_ENV ?? 'development'`. La opción `nodeEnv` de Apollo se usa con el mismo valor para que sus defaults coincidan con los nuestros.
- Se conservan `express.json({ limit: '100kb' })`, `GET /api/salud`, `GET /api/csrf-token` y `POST /api/admin/imagenes`. El helper `ejecutarGraphQL` de tests ya envía `Content-Type: application/json`, por lo que CA-1 sigue pasando sin agregar headers.

### `src/graphql/resolvers/index.ts`

- `Mutation.login`: valida argumentos con Zod → llama a `registrarIntentoLogin(clave, exito)` → delega en `services/usuarios.service.ts` → crea sesión con `crearSesion(req, res, ...)`. El error de credenciales es genérico (`UNAUTHENTICATED`, «Usuario o contraseña incorrectos.») para no enumerar usuarios.
- `Mutation.cambiarRol`, `Query.usuarios`, `Query.reportePorOrigen`: chequean `context.usuario` y rol antes de delegar en servicios.
- `Mesa.pedidos`: verifica rol del contexto en el resolver del campo anidado (CA-3).
- Los resolvers de lista aplican `esquemaPaginacion.parse(args.paginacion ?? {})` y pasan `first`/`offset` a los servicios parametrizados.
- Los mensajes de Zod se transforman en `BAD_USER_INPUT` con texto en castellano; nunca se expone el detalle del path de Zod.

### `src/graphql/schema.graphql`

Aplicar el fragmento SDL descriptivo arriba y ejecutar `npm run codegen`.

### Dependencias a agregar

- `graphql-depth-limit` (y su paquete de tipos si no los incluye) para CA-12.
- `graphql-query-complexity` para CA-13.
- `zod` ya está instalado; `express-rate-limit` **no** se usa en GraphQL porque cuenta requests, no intentos.

### Tests a crear (TDD, rojo → verde)

| Archivo | Criterios | Estilo |
| --- | --- | --- |
| `tests/graphql/seguridad-base.test.ts` | CA-1..CA-5 | Supertest sobre `crearApp()` + un `server.executeOperation` para forzar el error interno de CA-5 |
| `tests/graphql/seguridad-produccion.test.ts` | CA-6..CA-8 | `crearApp({ nodeEnv: 'production' })`, app fresca por archivo |
| `tests/graphql/seguridad-limites.test.ts` | CA-9, CA-11..CA-14, CA-15 | Supertest + constantes importadas de `seguridad.ts` |
| `tests/graphql/seguridad-login-limite.test.ts` | CA-10 | Archivo aislado: el contador en memoria no debe contaminar otras suites, igual que `seguridad-fuerza-bruta.test.ts` del TP4 |

Los tests existentes (`tests/seguridad*.test.ts`, escritos con `node:test`) no se modifican: la regla de oro de `AGENTS.md` prohíbe tocarlos para hacer pasar la implementación. Si fallan por un cambio de comportamiento, se corrige primero la spec en un commit separado.

## Contrato de errores

| Situación | `extensions.code` | Mensaje al cliente |
| --- | --- | --- |
| Argumento inválido / alias / profundidad / costo / paginación | `BAD_USER_INPUT` | Mensaje específico en castellano |
| Sin sesión | `UNAUTHENTICATED` | «Necesitás iniciar sesión.» |
| Rol insuficiente o introspección | `FORBIDDEN` | «No tenés permisos para esta operación.» / «La introspección está deshabilitada en producción.» |
| Exceso de intentos de login | `TOO_MANY_REQUESTS` | «Demasiados intentos fallidos de inicio de sesión. Intentá nuevamente más tarde.» |
| Error inesperado | `INTERNAL_SERVER_ERROR` | «Error interno del servidor» |
| CSRF / batching de Apollo | sin código propio | Mensaje del transporte de Apollo, sin stack |
| Body > 100 KB | sin código GraphQL | Mensaje genérico HTTP 413 |

## Riesgos mitigados y limitaciones

- **Caché de validación:** las reglas de alias, introspección y profundidad dependen sólo del documento y del entorno, nunca del usuario ni de variables, por lo que son seguras con el `documentStore` de Apollo. El costo y la paginación, que sí dependen de variables, se evalúan en el plugin/resolver, no como `ValidationRule`.
- **Alias + login:** el límite de alias no impide por sí solo el abuso de login; el contador se incrementa en cada resolución del campo `login`, de modo que 6 alias en una request consumen 6 intentos (CA-10).
- **Costo vs paginación:** se valida primero la paginación (Zod) y después el costo. Así, un `first` inválido produce siempre `BAD_USER_INPUT` con el mensaje de paginación, no un error de costo confuso.
- **Estado en memoria:** el limitador de login se reinicia al reiniciar el proceso. Es el mismo comportamiento que el TP4 y queda documentado; migrar a Redis está fuera de alcance.
- **CSRF de Express vs Apollo:** `validarCsrf` de `src/middleware/csrf.ts` sigue protegiendo las rutas REST conservadas; en `/graphql` rige `csrfPrevention` de Apollo. No se aplica el middleware REST a `/graphql` para no romper clientes con `Content-Type: application/json`.
