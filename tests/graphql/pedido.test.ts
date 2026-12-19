import { describe, it, expect, beforeAll, vi } from 'vitest';
import { ejecutarGraphQL, prepararBase } from '../helpers';
import * as db from '../../src/db';
import * as pedidosService from '../../src/services/pedidos.service';

interface PedidoQueryData {
  pedido: {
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
  } | null;
}

interface ProductoRow {
  id: number;
  nombre: string;
}

interface MesaRow {
  id: number;
  numero: number;
}

const QUERY_PEDIDO = `
  query PedidoPorId($id: ID!) {
    pedido(id: $id) {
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
    'SELECT id, nombre FROM productos WHERE activo = true ORDER BY id LIMIT 1'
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

async function obtenerPedidoIdInexistente(): Promise<number> {
  const { rows } = await db.query<{ max: number | string | null }>('SELECT MAX(id) as max FROM pedidos');
  const max = Number(rows[0]?.max ?? 0);
  return max + 999999;
}

describe('F5 pedido(id)', () => {
  let producto: ProductoRow;
  let mesa: MesaRow;
  let pedidoConMesaId: number;
  let pedidoSinMesaId: number;
  let pedidoIdInexistente: number;

  beforeAll(async () => {
    await prepararBase();
    producto = await obtenerProductoExistente();
    mesa = await obtenerMesaExistente();

    const conMesa = await pedidosService.crearPedidoGraphQL({
      mesaId: mesa.id,
      items: [{ productoId: producto.id, cantidad: 2 }],
    });
    pedidoConMesaId = conMesa.id;

    const sinMesa = await pedidosService.crearPedidoGraphQL({
      mesaId: null,
      items: [{ productoId: producto.id, cantidad: 1 }],
    });
    pedidoSinMesaId = sinMesa.id;

    pedidoIdInexistente = await obtenerPedidoIdInexistente();
  });

  describe('CA-1: consulta exitosa pública por id válido existente', () => {
    it('CA-1: devuelve pedido existente con mesa e items/producto sin autenticación', async () => {
      const res = await ejecutarGraphQL<PedidoQueryData>(QUERY_PEDIDO, {
        id: String(pedidoConMesaId),
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data?.pedido).toBeDefined();
      expect(res.body.data?.pedido).not.toBeNull();

      const pedido = res.body.data?.pedido;
      expect(pedido?.id).toBe(String(pedidoConMesaId));
      expect(pedido?.estado).toBe('PENDIENTE');
      expect(typeof pedido?.total).toBe('number');
      expect((pedido?.total ?? 0) > 0).toBe(true);
      expect(typeof pedido?.creadoEn).toBe('string');
      expect(Number.isNaN(Date.parse(pedido?.creadoEn ?? ''))).toBe(false);

      expect(pedido?.mesa).not.toBeNull();
      expect(pedido?.mesa?.id).toBe(String(mesa.id));
      expect(pedido?.mesa?.numero).toBe(mesa.numero);

      expect(pedido?.items.length).toBe(1);
      expect(pedido?.items[0]?.cantidad).toBe(2);
      expect(typeof pedido?.items[0]?.subtotal).toBe('number');
      expect((pedido?.items[0]?.subtotal ?? 0) > 0).toBe(true);
      expect(pedido?.items[0]?.producto.id).toBe(String(producto.id));
      expect(pedido?.items[0]?.producto.nombre).toEqual(expect.any(String));
      expect(typeof pedido?.items[0]?.producto.precio).toBe('number');
      expect(pedido?.items[0]?.subtotal).toBe((pedido?.items[0]?.producto.precio ?? -1) * 2);
      expect(pedido?.total).toBe(pedido?.items[0]?.subtotal);
    });

    it('CA-1: devuelve pedido existente de retiro en barra (sin mesa) sin autenticación', async () => {
      const res = await ejecutarGraphQL<PedidoQueryData>(QUERY_PEDIDO, {
        id: String(pedidoSinMesaId),
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data?.pedido).not.toBeNull();

      const pedido = res.body.data?.pedido;
      expect(pedido?.id).toBe(String(pedidoSinMesaId));
      expect(pedido?.estado).toBe('PENDIENTE');
      expect(pedido?.mesa).toBeNull();
      expect(pedido?.items.length).toBe(1);
      expect(pedido?.items[0]?.cantidad).toBe(1);
      expect(pedido?.items[0]?.producto.id).toBe(String(producto.id));
      expect(pedido?.items[0]?.subtotal).toBe(pedido?.items[0]?.producto.precio);
      expect(pedido?.total).toBe(pedido?.items[0]?.subtotal);
    });
  });

  describe('CA-2: id entero válido inexistente devuelve null', () => {
    it('CA-2: devuelve data.pedido = null y sin errors cuando el id no existe', async () => {
      const res = await ejecutarGraphQL<PedidoQueryData>(QUERY_PEDIDO, {
        id: String(pedidoIdInexistente),
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data).toBeDefined();
      expect(res.body.data?.pedido).toBeNull();
    });
  });

  describe('CA-3: id inválido devuelve BAD_USER_INPUT', () => {
    const idsInvalidos = ['abc', '', '1.5', '-1', '0', '1e2', ' 1 ', '1 2'];

    it.each(idsInvalidos)('CA-3: rechaza id inválido "%s" con BAD_USER_INPUT', async (idInvalido) => {
      const res = await ejecutarGraphQL<PedidoQueryData>(QUERY_PEDIDO, {
        id: idInvalido,
      });

      expect(res.body.data?.pedido ?? null).toBeNull();
      expect(res.body.errors).toBeDefined();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(res.body.errors?.[0]?.message).toEqual(expect.any(String));
      expect(res.body.errors?.[0]?.message.toLowerCase()).toContain('id');

      const serializado = JSON.stringify(res.body);
      expect(serializado).not.toContain('SQLSTATE');
      expect(serializado).not.toContain('stack');
      expect(serializado).not.toContain('node_modules');
      expect(serializado).not.toContain('src/services');
    });
  });

  describe('CA-4: error inesperado devuelve INTERNAL_SERVER_ERROR genérico', () => {
    it('CA-4: enmascara error inesperado de DB/servicio sin exponer detalles internos', async () => {
      const espia = vi.spyOn(db, 'query').mockRejectedValueOnce(
        new Error('SQLSTATE 42P01: relation "pedidos" does not exist en C:\\repo\\src\\services\\pedidos.service.ts')
      );

      try {
        const res = await ejecutarGraphQL<PedidoQueryData>(QUERY_PEDIDO, {
          id: String(pedidoConMesaId),
        });

        expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
        expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');

        const serializado = JSON.stringify(res.body);
        expect(serializado).not.toContain('SQLSTATE');
        expect(serializado).not.toContain('relation "pedidos"');
        expect(serializado).not.toContain('pedidos.service.ts');
        expect(serializado).not.toContain('stack');
        expect(serializado).not.toContain('C:\\repo');
      } finally {
        espia.mockRestore();
      }
    });
  });
});
