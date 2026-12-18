/** Fallas 25 — introspección y Sandbox (CA-6..CA-8). */
import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { obtenerApp } from './helpers';
import {
  codigosDe,
  crearAppProduccion,
  mensajesDe,
  postGraphql,
  textoDe,
} from './seguridad-graphql-utils';

describe('Seguridad GraphQL · falla 25 (producción)', () => {
  it('CA-6: NODE_ENV=production rechaza __schema y __type con FORBIDDEN', async () => {
    const app = await crearAppProduccion();

    const esquema = await postGraphql(app, {
      query: '{ __schema { types { name } } }',
    });
    expect(esquema.status).toBe(400);
    expect(esquema.body).not.toHaveProperty('data.__schema');
    expect(codigosDe(esquema.body)).toContain('FORBIDDEN');
    expect(mensajesDe(esquema.body).join(' ')).toMatch(/introspecci|introspection/i);

    const tipo = await postGraphql(app, {
      query: '{ __type(name: "Query") { fields { name } } }',
    });
    expect(tipo.status).toBe(400);
    expect(tipo.body).not.toHaveProperty('data.__type');
    expect(codigosDe(tipo.body)).toContain('FORBIDDEN');
  });

  it('CA-7: NODE_ENV=development permite introspección', async () => {
    const app = await obtenerApp();

    const res = await postGraphql(app, {
      query: '{ __schema { types { name } } }',
    });

    expect(res.status).toBe(200);
    const esquema = (res.body as { data?: { __schema?: { types?: unknown[] } } }).data?.__schema;
    expect(Array.isArray(esquema?.types)).toBe(true);
    expect((esquema?.types ?? []).length).toBeGreaterThan(0);
  });

  it('CA-8: GET /graphql con Accept text/html no sirve Apollo Sandbox en producción', async () => {
    const app = await crearAppProduccion();

    const res = await request(app).get('/graphql').set('Accept', 'text/html');

    expect([400, 404]).toContain(res.status);
    expect(res.text ?? '').not.toMatch(/Apollo Sandbox|GraphQL Playground/i);
    expect(textoDe(res.body)).not.toMatch(/Apollo Sandbox|GraphQL Playground/i);
  });
});
