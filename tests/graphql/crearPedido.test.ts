import { describe, it, expect, beforeAll, vi } from 'vitest';
import { ejecutarGraphQL, prepararBase } from '../helpers';
import * as db from '../../src/db';

interface ProductoRow {
  id: number;
  nombre: string;
}

interface PedidoCreado {
  crearPedido: {
    id: string;
    estado: string;
    total: number;
    mesa: { id: string; numero: number } | null;
    items: Array<{
      cantidad: number;
      subtotal: number;
      producto: { id: string; nombre: string; precio: number };
    }>;
  };
}

const MUTATION_CREAR_PEDIDO = `
  mutation CrearPedido($input: NuevoPedidoInput!) {
    crearPedido(input: $input) {
      id
      estado
      total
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

async function obtenerProductoIdInexistente(): Promise<number> {
  const { rows } = await db.query<{ max: number | string | null }>('SELECT MAX(id) as max FROM productos');
  const max = Number(rows[0]?.max ?? 0);
  return max + 9999;
}

describe('F4 crearPedido', () => {
  let productoIdExistente: number;
  let productoIdInexistente: number;
  const mesaIdExistente = 1;
  const mesaIdInexistente = 999999;

  beforeAll(async () => {
    await prepararBase();
    const producto = await obtenerProductoExistente();
    productoIdExistente = producto.id;
    productoIdInexistente = await obtenerProductoIdInexistente();
  });

  describe('CA-1: pedido válido con mesaId', () => {
    it('CA-1: crea un pedido válido asociado a una mesa existente', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          mesaId: mesaIdExistente,
          items: [{ productoId: String(productoIdExistente), cantidad: 2 }],
        },
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data?.crearPedido).toBeDefined();

      const pedido = res.body.data?.crearPedido;
      expect(pedido?.id).toEqual(expect.any(String));
      expect(pedido?.estado).toBe('PENDIENTE');
      expect(pedido?.mesa).not.toBeNull();
      expect(pedido?.mesa?.id).toBe(String(mesaIdExistente));
      expect(pedido?.items).toHaveLength(1);
      expect(pedido?.items[0]?.cantidad).toBe(2);
      expect(pedido?.items[0]?.producto.id).toBe(String(productoIdExistente));
      expect(pedido?.items[0]?.subtotal).toBe(
        pedido?.items[0]?.producto.precio ? pedido.items[0].producto.precio * 2 : -1
      );
      expect(pedido?.total).toBe(pedido?.items[0]?.subtotal);
      expect(pedido?.total).toBeGreaterThan(0);
    });
  });

  describe('CA-2: pedido válido sin mesaId (retirar en barra)', () => {
    it('CA-2: crea un pedido válido para retiro en barra cuando no se informa mesaId', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdExistente), cantidad: 1 }],
        },
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data?.crearPedido).toBeDefined();

      const pedido = res.body.data?.crearPedido;
      expect(pedido?.mesa).toBeNull();
      expect(pedido?.estado).toBe('PENDIENTE');
      expect(pedido?.items).toHaveLength(1);
      expect(pedido?.items[0]?.cantidad).toBe(1);
      expect(pedido?.total).toBe(pedido?.items[0]?.subtotal);
      expect(pedido?.total).toBeGreaterThan(0);
    });

    it('CA-2: crea un pedido válido para retiro en barra cuando mesaId es null', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          mesaId: null,
          items: [{ productoId: String(productoIdExistente), cantidad: 1 }],
        },
      });

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data?.crearPedido.mesa).toBeNull();
    });
  });

  describe('CA-3: rechazo por cantidades/items inválidos (BAD_USER_INPUT)', () => {
    it('CA-3: rechaza pedido con items vacío', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(res.body.errors?.[0]?.message).toEqual(expect.any(String));
      expect(res.body.errors?.[0]?.message).not.toContain('at ');
    });

    it('CA-3: rechaza pedido con más de 20 items', async () => {
      const items = Array.from({ length: 21 }, () => ({
        productoId: String(productoIdExistente),
        cantidad: 1,
      }));

      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: { items },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });

    it('CA-3: rechaza cantidad 0', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdExistente), cantidad: 0 }],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });

    it('CA-3: rechaza cantidad mayor a 20', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdExistente), cantidad: 21 }],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });

    it('CA-3: rechaza cantidad negativa', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdExistente), cantidad: -1 }],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });

    it('CA-3: rechaza cantidad decimal/no entera', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdExistente), cantidad: 1.5 }],
        },
      });

      expect(res.body.data).toBeUndefined();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    });
  });

  describe('CA-4: rechazo por productoId o mesaId inexistente (BAD_USER_INPUT)', () => {
    it('CA-4: rechaza pedido cuando el productoId no existe', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          items: [{ productoId: String(productoIdInexistente), cantidad: 1 }],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(res.body.errors?.[0]?.message).toEqual(expect.any(String));
    });

    it('CA-4: rechaza pedido cuando el mesaId no existe', async () => {
      const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
        input: {
          mesaId: mesaIdInexistente,
          items: [{ productoId: String(productoIdExistente), cantidad: 1 }],
        },
      });

      expect(res.body.data).toBeNull();
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(res.body.errors?.[0]?.message).toEqual(expect.any(String));
    });
  });

  describe('CA-5: error interno genérico sin detalles internos', () => {
    it('CA-5: devuelve INTERNAL_SERVER_ERROR genérico sin exponer detalles internos', async () => {
      const espia = vi.spyOn(db, 'query').mockRejectedValueOnce(
        new Error('SQLSTATE 42P01: relation "pedidos" does not exist / detalle secreto')
      );

      try {
        const res = await ejecutarGraphQL<PedidoCreado>(MUTATION_CREAR_PEDIDO, {
          input: {
            items: [{ productoId: String(productoIdExistente), cantidad: 1 }],
          },
        });

        expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
        expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');

        const serializado = JSON.stringify(res.body);
        expect(serializado).not.toContain('SQLSTATE');
        expect(serializado).not.toContain('detalle secreto');
        expect(serializado).not.toContain('pedidos" does not exist');
        expect(serializado).not.toContain('stack');
      } finally {
        espia.mockRestore();
      }
    });
  });
});
