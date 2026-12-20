# Propuesta: `migracion-frontend` (sitio público + admin a GraphQL)

## Objetivo
Migrar el frontend de Cafetería Origen para que consuma la API únicamente mediante `POST /graphql` a través de un cliente único `public/js/graphql.js`, manteniendo las correcciones de seguridad del TP4 y aplicando prácticas seguras de consumo GraphQL (operaciones con nombre, variables, selección mínima de campos, manejo de `errors` con HTTP 200 y renderizado seguro).

## Alcance
- Crear/definir el cliente único `public/js/graphql.js` que exponga `consultar(operacion, variables = {})`.
- Prohibir `fetch` directo a `/graphql` o a endpoints REST legacy en cualquier otro archivo frontend; solo `graphql.js` realiza transporte GraphQL.
- Excepción explícita: la subida de imagen del panel admin mantiene `POST /api/admin/imagenes` (multipart/form-data) porque no se modela como operación GraphQL en este alcance.
- Migrar `src/public/index.html` + `src/public/js/app.js` (sitio) y `src/public/admin.html` + `src/public/js/admin.js` (panel) para usar operaciones GraphQL.
- Definir operaciones GraphQL con nombre como constantes (`const QUERY_...` / `const MUTATION_...`).
- Pasar todo dato ingresado por usuario únicamente en `variables` (nunca interpolar/concatenar valores en el string de la operación).
- Pedir solo los campos necesarios por pantalla/componente (selección mínima).
- Revisar `errors` aunque HTTP sea 200; mostrar `message` al usuario con `textContent`.
- Conservar estado visible ante errores (ej. no vaciar carrito si falla `crearPedido`; no limpiar tablas/listas ya renderizadas por un refresh fallido).

## Fuera de alcance
- Cambios de esquema/backend GraphQL, resolvers, servicios o DB (salvo que una brecha bloquee la migración; se documenta como dependencia).
- Migrar autenticación a un mecanismo distinto; se reutiliza el modelo de sesión existente expuesto por GraphQL.
- Reemplazar la subida de imágenes por GraphQL multipart.
- Reescritura visual/CSS, accesibilidad avanzada o redesign UX.
- Tests/código de implementación (esta etapa es SDD: solo especificación).

## Dependencias / supuestos
- El backend expone `POST /graphql` con las operaciones necesarias para catálogo, sesión, pedidos, reseñas y administración (según SDL/changes existentes: `productos`, `producto`, `pedido`, `pedidos`, `crearPedido`, `cambiarEstadoPedido`, `resenas`, `crearResena`, `yo`, `usuarios`, `cambiarRol`, `reportePorOrigen`, `probarConexion`, etc.).
- `public/js/graphql.js` y `public/js/barra.js` ya existen como referencia; la migración debe unificar el criterio para todo el frontend servido (`src/public/*` y `public/*` donde aplique).
- La cookie de sesión se envía con `credentials: 'include'` desde el cliente único.
- El endpoint de imagen admin requiere CSRF/credenciales según implementación actual; el form de upload puede seguir usando `fetch` directo solo a `/api/admin/imagenes`.

## Riesgos
- Desalineación de contratos: el frontend actual usa campos REST (`mesa`, `cliente`, `productoId`, `calificacion`, `creado_en`, `precio_base`, etc.) que no coinciden 1:1 con el SDL GraphQL; la implementación deberá mapear con cuidado sin ampliar selección de campos.
- El panel admin actual expone flujos REST no presentes literalmente en SDL (`cambiar contrasena`, `diagnostico`, `crear/editar/borrar producto`, upload). Se especifica el comportamiento esperado: usar GraphQL cuando exista operación equivalente; mantener upload como excepción; los flujos sin operación GraphQL quedan bloqueados/degradados con mensaje claro hasta que exista soporte (no usar REST legacy).
- Manejo de errores GraphQL parcial: respuestas 200 con `errors` pueden dejar estado inconsistente si la UI limpia datos antes de confirmar éxito.
- XSS por renderizado histórico con `innerHTML`/interpolación: la migración debe eliminarlo en las superficies tocadas.
