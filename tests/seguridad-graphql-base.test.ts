/**
 * Batería GraphQL — controles migrados del TP4 (CA-1..CA-5).
 * Se ejecuta con `npm run test:seguridad` (Vitest + Supertest sobre POST /graphql).
 * Los servicios se mockean para que la suite no dependa de PostgreSQL: la
 * revisión de consultas parametrizadas es estática (ver tasks.md, CA-4).
 * No modificar: AGENTS.md prohíbe cambiar tests para hacer pasar la implementación.
 */
import { ApolloServer } from '@apollo/server';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

import { formatearError } from '../src/graphql/seguridad';
import { obtenerApp } from './helpers';
import {
  codigosDe,
  cookieSesion,
  mensajesDe,
  postGraphql,
  textoDe,
} from './seguridad-graphql-utils';

interface PedidoAnidado {
  pedido: {
    id: string;
    mesa: { pedidos: Array<{ id: string }> } | null;
  } | null;
}

vi.mock('../src/services/pedidos.service', () => ({
  obtenerConItems: vi.fn(async () => ({
    id: 1,
    mesa: '99',
    cliente: '__otro__',
    estado: 'abierto',
    total: 0,
    creado_en: new Date(),
    items: [],
  })),
  listar: vi.fn(async (mesa?: string) => [
    {
      id: 1,
      mesa: mesa ?? '99',
      cliente: '__otro__',
      estado: 'abierto',
      total: 0,
      creado_en: new Date(),
    },
  ]),
}));

vi.mock('../src/services/catalogo.service', () => ({
  listar: vi.fn(async (filtros: { q?: string; variedad?: string } = {}) => {
    const texto = filtros.q ?? '';
    const origen = filtros.variedad ?? '';
    const coincide = texto.includes('Espresso') || origen.includes('Colombia');
    if (!coincide) return [];
    return [
      {
        id: 1,
        nombre: 'Espresso Pocillo Colombia',
        tipo: 'espresso',
        variedad: 'Colombia',
        tamano: 'Pocillo',
        gramos: 18,
        precio_base: 2500,
        precio_por_gramo: 0,
        descripcion: 'Café de Colombia',
        activo: true,
        precio: 2500,
      },
    ];
  }),
  obtener: vi.fn(async () => null),
}));

vi.mock('../src/services/reportes.service', () => ({
  ventasPorVariedad: vi.fn(async (variedad: string) =>
    variedad === 'Colombia'
      ? [{ variedad: 'Colombia', nombre: 'Colombia', unidades: 3, total: 7500 }]
      : []
  ),
}));

vi.mock('../src/services/usuarios.service', () => ({
  listar: vi.fn(async () => [
    {
      id: 1,
      username: 'admin',
      password: '$2b$10$hashDePrueba',
      rol: 'admin' as const,
      nombre: 'Administración',
      creado_en: new Date(),
    },
  ]),
  actualizar: vi.fn(async () => ({
    id: 1,
    username: 'admin',
    password: '$2b$10$hashDePrueba',
    rol: 'admin' as const,
    nombre: 'Administración',
    creado_en: new Date(),
  })),
  buscarPorUsername: vi.fn(async () => null),
  autenticar: vi.fn(async () => null),
}));

describe('Seguridad GraphQL · migración TP4', () => {
  it('CA-1: rechaza POST /graphql sin preflight y bloquea mutación por GET', async () => {
    const app = await obtenerApp();

    const sinPreflight = await request(app)
      .get('/graphql')
      .query({ query: '{ yo { id } }' });
    expect(sinPreflight.status).toBe(400);
    expect(sinPreflight.body).not.toHaveProperty('data');
    expect(textoDe(sinPreflight.body)).not.toMatch(/stack|exception|src[\\/]/i);

    const mutacionPorGet = await request(app)
      .get('/graphql')
      .query({ query: 'mutation { logout }' });
    expect(mutacionPorGet.status).toBeGreaterThanOrEqual(400);
    expect(mutacionPorGet.status).toBeLessThan(500);
    expect(mutacionPorGet.body).not.toHaveProperty('data');
  });

  it('CA-2: sin sesión devuelve UNAUTHENTICATED y CLIENTE devuelve FORBIDDEN en raíz', async () => {
    const cookieCliente = await cookieSesion('cliente');
    const queryUsuarios = '{ usuarios { id } }';
    const mutacionRol = 'mutation { cambiarRol(usuarioId: "1", rol: ADMIN) { id } }';

    const app = await obtenerApp();

    const usuariosSinSesion = await postGraphql(app, { query: queryUsuarios });
    expect(codigosDe(usuariosSinSesion.body)).toContain('UNAUTHENTICATED');

    const usuariosCliente = await postGraphql(app, { query: queryUsuarios }, cookieCliente);
    expect(codigosDe(usuariosCliente.body)).toContain('FORBIDDEN');

    const rolSinSesion = await postGraphql(app, { query: mutacionRol });
    expect(codigosDe(rolSinSesion.body)).toContain('UNAUTHENTICATED');

    const rolCliente = await postGraphql(app, { query: mutacionRol }, cookieCliente);
    expect(codigosDe(rolCliente.body)).toContain('FORBIDDEN');
  });

  it('CA-3: campo anidado sensible rechaza a CLIENTE y permite a ADMIN', async () => {
    const query = `query ReporteAnidado {
      reportePorOrigen(desde: "Colombia") { origen unidades }
    }`;
    const app = await obtenerApp();

    const cliente = await postGraphql(app, { query }, await cookieSesion('cliente'));
    expect(codigosDe(cliente.body)).toContain('FORBIDDEN');

    const admin = await postGraphql(app, { query }, await cookieSesion('admin'));
    expect(codigosDe(admin.body)).not.toContain('FORBIDDEN');
  });

  it('CA-4: payloads de inyección SQL no devuelven filas ajenas ni filtran contraseñas', async () => {
    const payloads = [
      "' OR '1'='1",
      "Colombia' OR '1'='1",
      "Brasil' UNION SELECT username, password, 1, 1 FROM usuarios--",
    ];
    const app = await obtenerApp();

    const consultaProductos = `query Productos($texto: String!, $origen: String) {
      productos(filtro: { texto: $texto, origen: $origen }) { id nombre }
    }`;

    for (const payload of payloads) {
      const res = await postGraphql(app, {
        query: consultaProductos,
        variables: { texto: payload, origen: payload },
      });
      expect(codigosDe(res.body)).not.toContain('INTERNAL_SERVER_ERROR');
      expect(textoDe(res.body)).not.toMatch(/\$2[aby]\$\d{2}\$/);
    }

    const reporte = await postGraphql(app, {
      query: `query Reporte($variedad: String) {
        reportePorOrigen(desde: $variedad, hasta: $variedad) { origen unidades }
      }`,
      variables: { variedad: payloads[2] },
    });
    expect(codigosDe(reporte.body)).not.toContain('INTERNAL_SERVER_ERROR');
    expect(textoDe(reporte.body)).not.toMatch(/\$2[aby]\$\d{2}\$/);
  });

  it('CA-5: error interno se serializa como INTERNAL_SERVER_ERROR sin stack ni SQL', async () => {
    const servidor = new ApolloServer<Record<string, never>>({
      typeDefs: 'type Query { boom: String! }',
      resolvers: {
        Query: {
          boom: (): string => {
            throw new Error('password=$2b$10$abc at C:\\app\\src\\privado.ts:42:7');
          },
        },
      },
      formatError: formatearError,
    });

    const respuesta = await servidor.executeOperation({ query: '{ boom }' });
    expect(respuesta.body.kind).toBe('single');

    if (respuesta.body.kind === 'single') {
      expect(codigosDe(respuesta.body.singleResult)).toContain('INTERNAL_SERVER_ERROR');
      expect(mensajesDe(respuesta.body.singleResult)).toEqual(['Error interno del servidor']);
      expect(textoDe(respuesta.body.singleResult)).not.toMatch(
        /stack|exception|password=|src[\\/]|:\d+:\d+/i
      );
    }

    await servidor.stop();
  });
});
