import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ejecutarGraphQL, prepararBase } from '../helpers';
import * as db from '../../src/db';
import * as pedidosService from '../../src/services/pedidos.service';
import * as usuariosService from '../../src/services/usuarios.service';
import { crearSesion } from '../../src/middleware/sesion';
import type { Usuario } from '../../src/tipos';

interface PedidoListado {
  id: string;
  estado: string;
  total: number;
  creadoEn: string;
  mesa: { id: string; numero: number } | null;
  items: Array<{
    cantidad: number;
    subtotal: number;
    producto: { id: string; nombre: string; precio: number };
  }>;
}

interface PedidosQueryData {
  pedidos: PedidoListado[];
}

interface ProductoRow {
  id: number;
}

interface MesaRow {
  id: number;
  numero: number;
}

const QUERY_PEDIDOS = `
  query Pedidos($mesaId: Int, $estado: EstadoPedido, $paginacion: PaginacionInput) {
    pedidos(mesaId: $mesaId, estado: $estado, paginacion: $paginacion) {
      id
      estado
      total
      creadoEn
      mesa {
        id
        numero
      }
      items {
        cantidad
        subtotal
        producto {
          id
          nombre
          precio
        }
      }
    }
  }
`;

async function obtenerProductoExistente(): Promise<ProductoRow> {
  const { rows } = await db.query<ProductoRow>(
    'SELECT id FROM productos WHERE activo = true ORDER BY id LIMIT 1'
  );
  if (!rows[0]) {
    throw new Error('No hay productos activos para el test');
  }
  return rows[0];
}

async function obtenerMesaExistente(): Promise<MesaRow> {
  const { rows } = await db.query<MesaRow>('SELECT id, numero FROM mesas ORDER BY id LIMIT 1');
  if (!rows[0]) {
    throw new Error('No hay mesas para el test');
  }
  return rows[0];
}

async function crearCookieSesion(username: string, password: string): Promise<string> {
  const usuario = await usuariosService.autenticar(username, password);
  if (!usuario) {
    throw new Error(`No se pudo autenticar ${username} para el test`);
  }

  type ReqSesion = Parameters<typeof crearSesion>[0];
  type ResSesion = Parameters<typeof crearSesion>[1];
  const req = { headers: {} } as unknown as ReqSesion;
  const res = { cookie: () => undefined } as unknown as ResSesion;

  const sessionId = crearSesion(req, res, {
    id: usuario.id,
    username: usuario.username,
    rol: usuario.rol,
    nombre: usuario.nombre,
  });

  return `sid=${sessionId}`;
}

async function crearCookieCliente(): Promise<string> {
  const username = `f6_cliente_${Date.now()}`;
  const password = 'Cliente#F6_2026!';
  const hash = await import('bcryptjs').then((m) => m.hash(password, 10));

  await db.query(
    `INSERT INTO usuarios (username, password, rol, nombre)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE SET password = EXCLUDED.password, rol = EXCLUDED.rol`,
    [username, hash, 'cliente', 'Cliente F6']
  );

  const cookie = await crearCookieSesion(username, password);
  await db.query('DELETE FROM usuarios WHERE username = $1', [username]);
  return cookie;
}

describe('F6 Query.pedidos', () => {
  let cookieAdmin: string;
  let cookieCliente: string;
  let productoId: number;
  let mesaId: number;
  let pedidoMesaPendienteId: number;
  let pedidoMesaEnPreparacionId: number;

  beforeAll(async () => {
    await prepararBase();
    const producto = await obtenerProductoExistente();
    const mesa = await obtenerMesaExistente();
    productoId = producto.id;
    mesaId = mesa.id;

    const p1 = await pedidosService.crearPedidoGraphQL({
      mesaId,
      items: [{ productoId, cantidad: 1 }],
    });
    pedidoMesaPendienteId = p1.id;

    const p2 = await pedidosService.crearPedidoGraphQL({
      mesaId,
      items: [{ productoId, cantidad: 2 }],
    });
    pedidoMesaEnPreparacionId = p2.id;
    await db.query("UPDATE pedidos SET estado = 'preparando' WHERE id = $1", [pedidoMesaEnPreparacionId]);

    await pedidosService.crearPedidoGraphQL({
      mesaId: null,
      items: [{ productoId, cantidad: 1 }],
    });

    cookieAdmin = await crearCookieSesion('admin', process.env.ADMIN_PASSWORD || 'Admin#Origen2026!');
    cookieCliente = await crearCookieCliente();
  });

  afterAll(async () => {
    // sin cleanup extra: DB de test se resetea por helpers de suite cuando corresponde
  });

  it('CA-6: sin sesión devuelve UNAUTHENTICATED', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS);

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  it('CA-6: rol no autorizado (CLIENTE) devuelve FORBIDDEN', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, undefined, cookieCliente);

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('CA-1: usuario autenticado ADMIN puede listar pedidos', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, {}, cookieAdmin);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(Array.isArray(res.body.data?.pedidos)).toBe(true);
    expect((res.body.data?.pedidos.length ?? 0) > 0).toBe(true);

    const pedido = res.body.data?.pedidos[0];
    expect(typeof pedido?.id).toBe('string');
    expect(typeof pedido?.estado).toBe('string');
    expect(typeof pedido?.total).toBe('number');
    expect(typeof pedido?.creadoEn).toBe('string');
  });

  it('CA-2: filtra por mesaId', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, { mesaId }, cookieAdmin);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedidos = res.body.data?.pedidos ?? [];
    expect(pedidos.length).toBeGreaterThan(0);
    expect(pedidos.every((p) => p.mesa?.id === String(mesaId))).toBe(true);
  });

  it('CA-2: mesaId null/omitido no filtra (omite filtro por mesa)', async () => {
    const conNull = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, { mesaId: null }, cookieAdmin);
    const sinMesaId = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, {}, cookieAdmin);

    expect(conNull.body.errors).toBeUndefined();
    expect(sinMesaId.body.errors).toBeUndefined();
    const idsConNull = (conNull.body.data?.pedidos ?? []).map((p) => p.id).sort();
    const idsSinMesa = (sinMesaId.body.data?.pedidos ?? []).map((p) => p.id).sort();
    expect(idsConNull).toEqual(idsSinMesa);
  });

  it('CA-2: filtra por estado PENDIENTE', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, { estado: 'PENDIENTE' }, cookieAdmin);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedidos = res.body.data?.pedidos ?? [];
    expect(pedidos.length).toBeGreaterThan(0);
    expect(pedidos.every((p) => p.estado === 'PENDIENTE')).toBe(true);
    expect(pedidos.some((p) => p.id === String(pedidoMesaPendienteId))).toBe(true);
  });

  it('CA-2: filtra por estado EN_PREPARACION', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(
      QUERY_PEDIDOS,
      { estado: 'EN_PREPARACION' },
      cookieAdmin
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedidos = res.body.data?.pedidos ?? [];
    expect(pedidos.length).toBeGreaterThan(0);
    expect(pedidos.every((p) => p.estado === 'EN_PREPARACION')).toBe(true);
    expect(pedidos.some((p) => p.id === String(pedidoMesaEnPreparacionId))).toBe(true);
  });

  it('CA-2: combina mesaId y estado', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(
      QUERY_PEDIDOS,
      { mesaId, estado: 'PENDIENTE' },
      cookieAdmin
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedidos = res.body.data?.pedidos ?? [];
    expect(pedidos.length).toBeGreaterThan(0);
    expect(pedidos.every((p) => p.estado === 'PENDIENTE' && p.mesa?.id === String(mesaId))).toBe(true);
  });

  it('CA-4: rechaza mesaId <= 0 con BAD_USER_INPUT', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, { mesaId: 0 }, cookieAdmin);

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-4: rechaza paginación inválida con BAD_USER_INPUT', async () => {
    const res = await ejecutarGraphQL<PedidosQueryData>(
      QUERY_PEDIDOS,
      { paginacion: { first: 0, offset: -1 } },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-7: error inesperado devuelve INTERNAL_SERVER_ERROR genérico', async () => {
    const espia = vi.spyOn(db, 'query').mockRejectedValueOnce(new Error('SQLSTATE 42P01: falla interna'));

    try {
      const res = await ejecutarGraphQL<PedidosQueryData>(QUERY_PEDIDOS, {}, cookieAdmin);

      expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
      expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');
      const serializado = JSON.stringify(res.body);
      expect(serializado).not.toContain('SQLSTATE');
      expect(serializado).not.toContain('stack');
    } finally {
      espia.mockRestore();
    }
  });
});
