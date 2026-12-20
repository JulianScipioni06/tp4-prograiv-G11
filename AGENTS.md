# AGENTS.md — Cafetería Origen (TP Final GraphQL)

## Contexto y Stack Tecnológico
- **Proyecto:** Migración de la API REST de Cafetería Origen a GraphQL manteniendo intactas las 24 correcciones de seguridad del TP4 y sumando las protecciones propias de GraphQL (fallas 25 a 32).
- **Backend:** Node.js, Express, TypeScript (`"strict": true`), Apollo Server 4 (`@apollo/server` con `expressMiddleware`) y `graphql` v16.
- **Tipado:** Prohibido el uso de `any` en todo el código (incluidos resolvers y tests). Los tipos de resolvers se generan automáticamente con `@graphql-codegen/typescript-resolvers` a partir de `src/graphql/schema.graphql` ejecutando `npm run codegen`.
- **Validación:** Zod en los resolvers de mutación. Todo error de validación de Zod debe transformarse en un error GraphQL con `extensions.code: "BAD_USER_INPUT"` y mensaje claro en castellano.
- **Persistencia y Servicios:** Se reutilizan la base de datos y toda la carpeta `services/` del TP4 (`calcularPrecio()`, reglas de negocio, consultas parametrizadas). Nunca concatenar entrada de usuario en SQL.
- **Testing:** Vitest (unitarios, resolvers con `server.executeOperation` e integración HTTP con Supertest) y Playwright (E2E).

## Metodología Obligatoria: SDD → TDD
1. **Spec-Driven Development (SDD):** Antes de escribir cualquier línea de test o código de implementación, debe existir una especificación aprobada en `openspec/changes/<nombre-cambio>/` (`proposal.md`, `design.md`, `tasks.md`) con criterios de aceptación numerados en formato Dado/Cuando/Entonces (`CA-1`, `CA-2`...), el fragmento SDL y los códigos de error esperados.
2. **Test-Driven Development (TDD):**
   - Primero se escriben los tests en Vitest referenciando en su descripción el criterio que cubren (ej. `CA-3: rechaza cantidad 0 con BAD_USER_INPUT`) y se verifica que fallen (estado rojo).
   - Luego se escribe el código mínimo necesario para que los tests pasen (estado verde).
3. **REGLA DE ORO (Inviolable):** Nunca modifiques un test existente para hacer que tu implementación pase. Si un test tiene un error conceptual o de especificación, detenete y avisá para corregir primero la especificación en un commit separado.
4. **Trazabilidad en Git:** Todo commit generado con asistencia del agente debe incluir el trailer `Co-Authored-By` correspondiente.

## Arquitectura y Seguridad (TP4 + Fallas 25 a 32)
- **Endpoint único:** Toda la API vive en `POST /graphql` (mutaciones bloqueadas por `GET`). Solo se conservan `GET /api/salud` y `POST /api/admin/imagenes`.
- **Resolvers delgados:** Solo validan input con Zod, verifican sesión/rol desde el `contexto` y delegan en `services/`.
- **Prevención de N+1:** Usar `DataLoader` en `src/graphql/loaders.ts` (instanciado por request en `contexto.ts`) para resolver relaciones como `Pedido.mesa`, `Mesa.pedidos` y productos.
- **Autorización granular:** Verificar rol (`ADMIN`, `BARISTA`, `MOZO`, `CLIENTE`) tanto en queries/mutaciones raíz como en campos sensibles anidados (ej. `Mesa.pedidos`).
- **Protecciones GraphQL activas:**
  - `csrfPrevention: true` en Apollo Server y cookie de sesión `HttpOnly`, `Secure`, `SameSite`.
  - `formatError` que oculta stack traces y detalles internos (`INTERNAL_SERVER_ERROR` genérico).
  - En producción (`NODE_ENV=production`): introspección desactivada, Landing Page/Sandbox desactivado y sugerencias de esquema (*"¿Quisiste decir...?"*) desactivadas.
  - Límites de consulta: profundidad máxima 6, límite de complejidad/costo, límite de alias por operación, batching deshabilitado o máximo 5 operaciones por request, y límite de body de 100 KB.