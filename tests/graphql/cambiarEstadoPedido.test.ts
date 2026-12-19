import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ejecutarGraphQL, prepararBase } from '../helpers';
import * as db from '../../src/db';
import * as pedidosService from '../../src/services/pedidos.service';
import * as usuariosService from '../../src/services/usuarios.service';
import { crearSesion } from '../../src/middleware/sesion';

interface PedidoMutationData {
  cambiarEstadoPedido: {
    id: string;
    estado: string;
    mesa: { id: string; numero: number } | null;
    total: number;
    items: Array<{ cantidad: number; subtotal: number; producto: { id: string } }>;
  };
}

interface ProductoRow {
  id: number;
}

const MUTATION_CAMBIAR_ESTADO = `
  mutation CambiarEstadoPedido($id: ID!, $estado: EstadoPedido!) {
    cambiarEstadoPedido(id: $id, estado: $estado) {
      id
      estado
      total
      mesa { id numero }
      items { cantidad subtotal producto { id } }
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
  const username = `f6_cliente_mut_${Date.now()}`;
  const password = 'Cliente#F6_2026!';
  const hash = await import('bcryptjs').then((m) => m.hash(password, 10));

  await db.query(
    `INSERT INTO usuarios (username, password, rol, nombre)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE SET password = EXCLUDED.password, rol = EXCLUDED.rol`,
    [username, hash, 'cliente', 'Cliente F6 Mut']
  );

  const cookie = await crearCookieSesion(username, password);
  await db.query('DELETE FROM usuarios WHERE username = $1', [username]);
  return cookie;
}

async function crearPedidoBase(): Promise<number> {
  const producto = await obtenerProductoExistente();
  const pedido = await pedidosService.crearPedidoGraphQL({
    mesaId: 1,
    items: [{ productoId: producto.id, cantidad: 1 }],
  });
  return pedido.id;
}

async function setEstadoDb(id: number, estado: string): Promise<void> {
  await db.query('UPDATE pedidos SET estado = $1 WHERE id = $2', [estado, id]);
}

describe('F6 Mutation.cambiarEstadoPedido', () => {
  let cookieAdmin: string;
  let cookieCliente: string;

  beforeAll(async () => {
    await prepararBase();
    cookieAdmin = await crearCookieSesion('admin', process.env.ADMIN_PASSWORD || 'Admin#Origen2026!');
    cookieCliente = await crearCookieCliente();
  });

  it('CA-6: sin sesión devuelve UNAUTHENTICATED', async () => {
    const res = await ejecutarGraphQL<PedidoMutationData>(MUTATION_CAMBIAR_ESTADO, {
      id: '1',
      estado: 'EN_PREPARACION',
    });

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  it('CA-6: rol no autorizado devuelve FORBIDDEN', async () => {
    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: '1', estado: 'EN_PREPARACION' },
      cookieCliente
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('CA-3: transición válida PENDIENTE -> EN_PREPARACION actualiza y devuelve pedido', async () => {
    const id = await crearPedidoBase();
    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'EN_PREPARACION' },
      cookieAdmin
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.cambiarEstadoPedido.id).toBe(String(id));
    expect(res.body.data?.cambiarEstadoPedido.estado).toBe('EN_PREPARACION');
  });

  it('CA-3: transición válida EN_PREPARACION -> LISTO', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'preparando');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'LISTO' },
      cookieAdmin
    );

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.cambiarEstadoPedido.estado).toBe('LISTO');
  });

  it('CA-3: transición válida LISTO -> ENTREGADO', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'listo');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'ENTREGADO' },
      cookieAdmin
    );

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.cambiarEstadoPedido.estado).toBe('ENTREGADO');
  });

  it('CA-3: transición válida PENDIENTE -> CANCELADO', async () => {
    const id = await crearPedidoBase();

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'CANCELADO' },
      cookieAdmin
    );

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.cambiarEstadoPedido.estado).toBe('CANCELADO');
  });

  it('CA-4: rechaza id inválido con BAD_USER_INPUT', async () => {
    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: 'abc', estado: 'EN_PREPARACION' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-5: pedido inexistente devuelve NOT_FOUND', async () => {
    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: '99999999', estado: 'EN_PREPARACION' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    expect(res.body.errors?.[0]?.message).toBe('Pedido no encontrado.');
  });

  it('CA-4: transición inválida EN_PREPARACION -> CANCELADO devuelve BAD_USER_INPUT', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'preparando');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'CANCELADO' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-4: transición inválida LISTO -> CANCELADO devuelve BAD_USER_INPUT', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'listo');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'CANCELADO' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-4: transición inválida ENTREGADO -> CANCELADO devuelve BAD_USER_INPUT', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'entregado');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'CANCELADO' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-4: transición inválida CANCELADO -> EN_PREPARACION devuelve BAD_USER_INPUT', async () => {
    const id = await crearPedidoBase();
    await setEstadoDb(id, 'cancelado');

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'EN_PREPARACION' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-4: transición inválida por mismo estado (X -> X) devuelve BAD_USER_INPUT', async () => {
    const id = await crearPedidoBase();

    const res = await ejecutarGraphQL<PedidoMutationData>(
      MUTATION_CAMBIAR_ESTADO,
      { id: String(id), estado: 'PENDIENTE' },
      cookieAdmin
    );

    expect(res.body.data).toBeNull();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  it('CA-7: error inesperado devuelve INTERNAL_SERVER_ERROR genérico', async () => {
    const espia = vi.spyOn(db, 'query').mockRejectedValueOnce(new Error('SQLSTATE secreto en C:\\repo\\pedidos.ts'));

    try {
      const res = await ejecutarGraphQL<PedidoMutationData>(
        MUTATION_CAMBIAR_ESTADO,
        { id: '1', estado: 'EN_PREPARACION' },
        cookieAdmin
      );

      expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
      expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');
      const serializado = JSON.stringify(res.body);
      expect(serializado).not.toContain('SQLSTATE');
      expect(serializado).not.toContain('pedidos.ts');
      expect(serializado).not.toContain('C:\\repo');
      expect(serializado).not.toContain('stack');
    } finally {
      espia.mockRestore();
    }
  });
});
