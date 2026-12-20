# Seguridad GraphQL

## Falla 25: Introspección abierta en producción

**Qué es.** La introspección permite pedirle al servidor su esquema completo (`__schema` y `__type`), incluidas las operaciones de administración como `cambiarRol`. Cualquiera puede descargarlo y saber qué atacar.

**Cómo se observó.** En desarrollo la introspección está activa a propósito (`introspection: !esProduccion`), y ahí una consulta a `__schema` devuelve el esquema entero. Sin la corrección, producción se comportaría igual.

**Cómo se corrigió.** En producción se apaga la introspección de Apollo y además hay una regla de validación en `src/graphql/seguridad.ts` que rechaza `__schema` y `__type` con `FORBIDDEN`. También se desactiva la página de Sandbox con `ApolloServerPluginLandingPageDisabled`.

**Test que la cubre.** `CA-6` (`tests/seguridad-graphql-produccion.test.ts`): con `NODE_ENV=production`, las consultas a `__schema` y `__type` se rechazan con `FORBIDDEN`.

**Qué cambiaría en un proyecto real.** Apagar la introspección solo oculta el esquema, no es una defensa. La seguridad real tiene que estar en la autorización de cada campo, como en la falla 30.

## Falla 26: Abuso de alias

**Qué es.** Con alias, una sola petición puede repetir la misma operación muchas veces (por ejemplo cien `login`). Un límite de intentos que cuenta peticiones HTTP no lo detecta, porque para él es una sola.

**Cómo se observó.** Se armaron consultas con muchos alias y se comprobó que sin límite se ejecutan todos. Con la corrección, la consulta con 11 alias se rechaza y la de 10 se ejecuta.

**Cómo se corrigió.** Hay dos defensas en `src/graphql/seguridad.ts`. La primera es una regla de validación que permite como máximo 10 alias por operación. La segunda es un limitador de login que cuenta cada intento fallido, no cada petición: 5 fallos por usuario e IP dentro de 15 minutos, y después responde `TOO_MANY_REQUESTS`.

**Tests que la cubren.** `CA-9` (11 alias dan `BAD_USER_INPUT`, 10 se ejecutan), en `tests/seguridad-graphql-limites.test.ts`. `CA-10` (el sexto intento fallido de login da `TOO_MANY_REQUESTS`), en `tests/seguridad-graphql-login-limite.test.ts`.

**Qué cambiaría en un proyecto real.** El contador de intentos vive en memoria y se pierde al reiniciar el servidor. En producción lo guardaría en Redis, para que además funcione con varias instancias.

## Falla 27: Consultas profundas

**Qué es.** GraphQL permite relaciones circulares, como `pedido { mesa { pedidos { mesa { pedidos ... } } } }`. Una consulta con muchos niveles obliga a la base a hacer cada vez más trabajo y puede agotarla.

**Cómo se observó.** Se armó una consulta que anida `mesa` y `pedidos` varias veces y se comprobó que sin límite se ejecuta. Con la corrección, la de más de 6 niveles se rechaza.

**Cómo se corrigió.** Se usa `graphql-depth-limit` como regla de validación, con un máximo de 6 niveles. Al excederlo responde `BAD_USER_INPUT` antes de ejecutar ningún resolver.

**Test que la cubre.** `CA-12` (`tests/seguridad-graphql-limites.test.ts`): una consulta de más de 6 niveles da `BAD_USER_INPUT`, y una dentro del límite no recibe error de profundidad.

**Qué cambiaría en un proyecto real.** La profundidad sola no alcanza, porque una consulta poco profunda pero ancha también es cara. Por eso se combina con el límite de costo de la falla 28.

## Falla 28: Consultas costosas

**Qué es.** Una sola consulta puede pedir listas enormes o muchos campos caros a la vez, y cargar al servidor aunque no sea profunda.

**Cómo se observó.** Se armó una consulta con 10 alias de `pedido`, cada uno con `mesa`, `pedidos` e `items`, y se comprobó que sin límite se ejecuta entera. Con la corrección se rechaza por costo.

**Cómo se corrigió.** Hay dos defensas. Un plugin de Apollo calcula el costo de la operación con `graphql-query-complexity` y rechaza las de más de 100 con `BAD_USER_INPUT`. Y las listas se paginan: `first` va de 1 a 50 y vale 20 por defecto.

**Tests que la cubren.** `CA-13` (costo 101 da `BAD_USER_INPUT`) y `CA-14` (`first` mayor a 50 da `BAD_USER_INPUT`, y 50 pasa), en `tests/seguridad-graphql-limites.test.ts`.

**Qué cambiaría en un proyecto real.** Ajustaría el costo de cada campo midiendo cuánto tarda en la base y no con números estimados, y agregaría un timeout por operación.

## Falla 29: Batching sin límite

**Qué es.** GraphQL permite mandar un arreglo de operaciones en un solo POST. Sin límite, un atacante puede enviar cientos de operaciones juntas (por ejemplo muchos intentos de login) y esquivar los controles que cuentan peticiones HTTP.

**Cómo se observó.** Contra localhost se mandó un POST a `/graphql` con un arreglo de 2 operaciones. El servidor respondió `400 Bad Request` y no ejecutó ninguna.

**Cómo se corrigió.** En `src/app.ts`, el servidor se crea con `allowBatchedHttpRequests: false`, que deshabilita el batching por completo.

**Test que la cubre.** `CA-11` (`tests/seguridad-graphql-limites.test.ts`): manda 6 operaciones en batch y verifica el 400 y que no se ejecuta ninguna.

**Qué cambiaría en un proyecto real.** Además de deshabilitar el batching, pondría un rate limit por IP delante de la API, porque un atacante puede mandar muchas peticiones sueltas.

## Falla 30: Autorización por campo ausente

**Qué es.** Si el control de rol está solo en la query raíz, una query pública puede llegar a datos privados navegando una relación. Como `pedido(id)` es público, `pedido { mesa { pedidos } }` podría mostrar los pedidos de toda una mesa.

**Cómo se observó.** No se pudo observar a mano porque la base local quedó sin datos iniciales. Se verificó con tests que llaman directo al resolver `Mesa.pedidos`, con un contexto de anónimo y uno de cliente.

**Cómo se corrigió.** El resolver `Mesa.pedidos` (`src/graphql/resolvers/index.ts`) llama a `exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO')`. Sin sesión da `UNAUTHENTICATED` y con un rol que no es de personal da `FORBIDDEN`.

**Tests que la cubren.** `CA-16` (anónimo recibe `UNAUTHENTICATED`) y `CA-17` (cliente recibe `FORBIDDEN`), en `tests/seguridad-graphql-fallas-29-32.test.ts`.

**Qué cambiaría en un proyecto real.** Usaría una directiva `@auth(rol: ...)` en el esquema para marcar los campos sensibles, en lugar de repetir `exigirSesion` en cada resolver, para que no se pueda olvidar un campo nuevo.

## Falla 31: Mensajes que filtran el esquema

**Qué es.** Cuando se pide un campo que no existe, Apollo responde con una sugerencia ("¿Quisiste decir...?"). Aunque la introspección esté apagada, un atacante puede ir adivinando nombres y el servidor le confirma cuáles existen.

**Cómo se observó.** En modo desarrollo se pidió `{ yo { idd } }` y el servidor respondió `Did you mean "id"?`. En producción sin corrección pasaría lo mismo, y el test `CA-18` fallaba (en rojo) antes de la corrección.

**Cómo se corrigió.** En `src/app.ts` se agregó `hideSchemaDetailsFromClientErrors: esProduccion` a la configuración de Apollo Server 4. En producción oculta la sugerencia, y en desarrollo se conserva para programar.

**Tests que la cubren.** `CA-18` (en producción el error no sugiere el campo) y `CA-19` (en desarrollo la sugerencia sigue apareciendo), en `tests/seguridad-graphql-fallas-29-32.test.ts`.

**Qué cambiaría en un proyecto real.** Revisaría que ningún otro mensaje de error nombre campos o tipos internos, y probaría la app desplegada y no solo la local.

## Falla 32: Tamaño de petición sin límite

**Qué es.** Un documento GraphQL de varios MB satura el parser y consume memoria y CPU del servidor.

**Cómo se observó.** Se mandó un POST a `/graphql` con un body de unos 110 KB. El servidor respondió `413 Payload Too Large` sin ejecutar la operación.

**Cómo se corrigió.** En `src/app.ts` el parser JSON tiene el límite en 100 KB: `express.json({ limit: '100kb' })`.

**Test que la cubre.** `CA-15` (`tests/seguridad-graphql-limites.test.ts`): manda un body de más de 100 KB y verifica el 413 y que la respuesta no filtra datos internos.

**Qué cambiaría en un proyecto real.** Pondría también un límite de tamaño en el proxy delante de la app (por ejemplo nginx), para cortar las peticiones enormes antes de que lleguen a Node.