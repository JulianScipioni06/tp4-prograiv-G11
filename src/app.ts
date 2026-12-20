import fs from 'fs';
import path from 'path';
import express from 'express';
import helmet from 'helmet';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';

import config from './config';
import { rutaNoEncontrada, manejadorErrores } from './middleware/errores';
import adminRoutes from './routes/admin.routes'; // Dejar solo POST /imagenes aquí
import { endpointTokenCsrf } from './middleware/csrf';
import { resolvers } from './graphql/resolvers';
import { crearContexto, ContextoGraphQL } from './graphql/contexto';
import {
  formatearError,
  pluginLimiteLogin,
  reglasDeValidacion,
} from './graphql/seguridad';

export interface OpcionesApp {
  nodeEnv?: string;
}

export async function crearApp(opciones: OpcionesApp = {}) {
  const app = express();
  const entorno = opciones.nodeEnv ?? process.env.NODE_ENV;
  const esProduccion = entorno === 'production';

  app.use(
    helmet({
      contentSecurityPolicy: esProduccion
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'https://fonts.gstatic.com'],
              imgSrc: ["'self'", 'data:'],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              frameAncestors: ["'none'"],
            },
          }
        : false, // En desarrollo permite usar Apollo Sandbox en el navegador
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true }));

  // Archivos subidos por el panel de administración
  app.use('/uploads', express.static(config.uploadsDir));

  // Sitio web estático
  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // --- Endpoints REST que se conservan --------------------------------------
  app.get('/api/salud', (_req, res) => {
    res.json({ ok: true, servicio: 'cafeteria-origen', hora: new Date().toISOString() });
  });

  app.get('/api/csrf-token', endpointTokenCsrf);
  app.use('/api/admin', adminRoutes); // Solo POST /api/admin/imagenes

  // --- API GraphQL ----------------------------------------------------------
  const typeDefs = fs.readFileSync(
    path.join(__dirname, 'graphql', 'schema.graphql'),
    'utf-8'
  );

  const server = new ApolloServer<ContextoGraphQL>({
    typeDefs,
    resolvers,
    csrfPrevention: true,
    introspection: !esProduccion,
    formatError: formatearError,
    validationRules: reglasDeValidacion(esProduccion),
    allowBatchedHttpRequests: false,
    hideSchemaDetailsFromClientErrors: esProduccion,
    plugins: esProduccion
      ? [ApolloServerPluginLandingPageDisabled(), pluginLimiteLogin()]
      : [pluginLimiteLogin()],
  });

  await server.start();

  app.use(
    '/graphql',
    expressMiddleware(server, {
      context: async ({ req, res }) => crearContexto(req, res),
    })
  );

  app.use('/api', rutaNoEncontrada);
  app.use(manejadorErrores);

  return app;
}