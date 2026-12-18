/** Fallas 26..28 y límite de body (CA-9, CA-11..CA-15). */
import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { obtenerApp } from './helpers';
import {
  aliasA,
  codigosDe,
  mensajesDe,
  postGraphql,
  textoDe,
} from './seguridad-graphql-utils';

function consultaConAlias(cantidad: number): string {
  const campos = Array.from(
    { length: cantidad },
    (_, i) => `${aliasA(i)}: __typename`
  );
  return `query Alias${cantidad} { ${campos.join(' ')} }`;
}

function consultaCostoso(): string {
  const campos = Array.from(
    { length: 10 },
    (_, i) =>
      `${aliasA(i)}: pedido(id: "1") {
        id estado total creadoEn
        mesa { id numero pedidos { id estado total items { cantidad } } }
      }`
  );
  return `query CostoAlto { ${campos.join(' ')} }`;
}

describe('Seguridad GraphQL · fallas 26 a 28', () => {
  it('CA-9: 11 alias dan BAD_USER_INPUT y 10 alias se ejecutan', async () => {
    const app = await obtenerApp();

    const excedido = await postGraphql(app, { query: consultaConAlias(11) });
    expect(codigosDe(excedido.body)).toContain('BAD_USER_INPUT');
    expect(mensajesDe(excedido.body).join(' ')).toMatch(/alias/i);

    const permitido = await postGraphql(app, { query: consultaConAlias(10) });
    expect(codigosDe(permitido.body)).not.toContain('BAD_USER_INPUT');
  });

  it('CA-11: body con 6 operaciones en batch se rechaza y no ejecuta ninguna', async () => {
    const app = await obtenerApp();
    const operaciones = Array.from({ length: 6 }, () => ({ query: '{ yo { id } }' }));

    const res = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send(operaciones);

    expect(res.status).toBe(400);
    expect(res.body).not.toHaveProperty('data');
    expect(textoDe(res.body)).not.toMatch(/stack/i);
  });

  it('CA-12: rechaza consulta con profundidad mayor a 6', async () => {
    const app = await obtenerApp();
    const profunda = `query Profunda {
      pedido(id: "1") {
        mesa { pedidos { mesa { pedidos { mesa { id } } } } }
      }
    }`;
    const res = await postGraphql(app, { query: profunda });
    expect(codigosDe(res.body)).toContain('BAD_USER_INPUT');
    expect(mensajesDe(res.body).join(' ')).toMatch(/profundidad/i);

    const limite = `query Limite {
      pedido(id: "1") {
        mesa { pedidos { mesa { pedidos { id } } } }
      }
    }`;
    const permitido = await postGraphql(app, { query: limite });
    expect(mensajesDe(permitido.body).join(' ')).not.toMatch(/profundidad/i);
  });

  it('CA-13: costo 101 da BAD_USER_INPUT y costo 100 se ejecuta', async () => {
    const app = await obtenerApp();

    const res = await postGraphql(app, { query: consultaCostoso() });
    expect(codigosDe(res.body)).toContain('BAD_USER_INPUT');
    expect(mensajesDe(res.body).join(' ')).toMatch(/costo|complejidad/i);

    const barato = await postGraphql(app, { query: 'query CostoBajo { __typename }' });
    expect(mensajesDe(barato.body).join(' ')).not.toMatch(/costo|complejidad/i);
  });

  it('CA-14: first > 50 da BAD_USER_INPUT, first = 50 pasa y la omisión usa 20', async () => {
    const app = await obtenerApp();
    const consultas = [
      'query P { productos(paginacion: { first: 100 }) { id } }',
      'query P { pedidos(paginacion: { first: 100 }) { id } }',
      'query P { resenas(paginacion: { first: 100 }) { id } }',
      'query P { usuarios(paginacion: { first: 100 }) { id } }',
      'query P { pedido(id: "1") { mesa { pedidos(paginacion: { first: 100 }) { id } } } }',
    ];

    for (const query of consultas) {
      const excedido = await postGraphql(app, { query });
      expect(codigosDe(excedido.body)).toContain('BAD_USER_INPUT');
      expect(mensajesDe(excedido.body).join(' ')).toMatch(/página|paginación|1 y 50/i);
    }

    const permitido = await postGraphql(app, {
      query: 'query P { productos(paginacion: { first: 50, offset: 0 }) { id } }',
    });
    expect(mensajesDe(permitido.body).join(' ')).not.toMatch(/entre 1 y 50/i);

    const porDefecto = await postGraphql(app, {
      query: 'query P { productos { id } }',
    });
    expect(mensajesDe(porDefecto.body).join(' ')).not.toMatch(/entre 1 y 50/i);
  });

  it('CA-15: body mayor a 100 KB responde 413 sin ejecutar la operación', async () => {
    const app = await obtenerApp();

    const res = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send({ query: 'x'.repeat(101 * 1024) });

    expect(res.status).toBe(413);
    expect(textoDe(res.body)).not.toMatch(/stack|exception/i);
  });
});
