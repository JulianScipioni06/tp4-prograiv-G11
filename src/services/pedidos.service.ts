import * as db from '../db';
import { calcularPrecio } from '../catalogo';
import {
  ErrorValidacion,
  entero,
  enteroRuta,
  texto,
  enListaBlanca,
} from '../validacion';
import type { Pedido, PedidoConItems, PedidoItem, Producto } from '../tipos';

export interface ItemPedido {
  productoId: number;
  cantidad: number;
}

export interface NuevoPedido {
  mesa: string;
  cliente: string;
  items: ItemPedido[];
}

type Id = number | string;

const ESTADOS_PERMITIDOS = ['abierto', 'preparando', 'listo', 'entregado', 'cancelado'] as const;

export async function crear({ mesa, cliente, items }: NuevoPedido): Promise<PedidoConItems | null> {
  const mesaLimpia = texto(mesa, 1, 20, 'mesa');
  const clienteLimpio = texto(cliente, 1, 60, 'cliente');

  if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
    throw new ErrorValidacion('El pedido debe incluir entre 1 y 30 items.');
  }

  const filas: { productoId: number; cantidad: number; precioUnitario: number }[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      throw new ErrorValidacion('Cada item del pedido debe ser un objeto válido.');
    }

    const productoId = entero(item.productoId, 1, 10000, 'productoId');
    const cantidad = entero(item.cantidad, 1, 50, 'cantidad');

    const producto = await buscarProducto(productoId);
    if (!producto) {
      throw new ErrorValidacion(`El producto con id ${productoId} no existe.`);
    }

    const precioUnitario = calcularPrecio(producto);
    filas.push({
      productoId: producto.id,
      cantidad,
      precioUnitario,
    });
  }

  const total = filas.reduce(
    (acc, f) => acc + f.precioUnitario * f.cantidad,
    0
  );

  const { rows } = await db.query<Pedido>(
    `INSERT INTO pedidos (mesa, cliente, estado, total)
     VALUES ($1, $2, 'abierto', $3)
     RETURNING *`,
    [mesaLimpia, clienteLimpio, total]
  );
  const pedido = rows[0];

  for (const fila of filas) {
    await db.query(
      `INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario)
       VALUES ($1, $2, $3, $4)`,
      [pedido.id, fila.productoId, fila.cantidad, fila.precioUnitario]
    );
  }

  return obtenerConItems(pedido.id);
}

async function buscarProducto(productoId: number): Promise<Producto | undefined> {
  const { rows } = await db.query<Producto>('SELECT * FROM productos WHERE id = $1', [productoId]);
  return rows[0];
}

export async function listar(mesa?: string): Promise<Pedido[]> {
  let sql = 'SELECT * FROM pedidos';
  const params: unknown[] = [];
  if (mesa) {
    params.push(mesa);
    sql += ' WHERE mesa = $1';
  } 
  sql += ' ORDER BY id DESC';

  const { rows } = await db.query(sql, params);
  return rows;
}

export async function obtenerConItems(id: Id): Promise<PedidoConItems | null> {
  const idValido =
    typeof id === 'number'
      ? entero(id, 1, 1000000, 'id')
      : enteroRuta(id, 1, 1000000, 'id');

  const { rows: pedidos } = await db.query<Pedido>(
    'SELECT * FROM pedidos WHERE id = $1',
    [idValido]
  );
  const pedido = pedidos[0];
  if (!pedido) return null;

  const { rows: items } = await db.query<PedidoItem>(
    `SELECT pi.*, pr.nombre AS producto_nombre
       FROM pedido_items pi
       JOIN productos pr ON pr.id = pi.producto_id
      WHERE pi.pedido_id = $1`,
    [idValido]
  );

  return { ...pedido, items };
}

export async function obtenerPedidoGraphQL(id: number): Promise<PedidoConItems | null> {
  const { rows: pedidos } = await db.query<Pedido>(
    'SELECT * FROM pedidos WHERE id = $1',
    [id]
  );
  const pedido = pedidos[0];
  if (!pedido) return null;

  const { rows: items } = await db.query<PedidoItem>(
    `SELECT pi.*, pr.nombre AS producto_nombre
       FROM pedido_items pi
       JOIN productos pr ON pr.id = pi.producto_id
      WHERE pi.pedido_id = $1`,
    [id]
  );

  return { ...pedido, items };
}

export async function cambiarEstado(id: Id, estado: string): Promise<Pedido | null> {
  const idValido =
    typeof id === 'number'
      ? entero(id, 1, 1000000, 'id')
      : enteroRuta(id, 1, 1000000, 'id');
  const estadoValido = enListaBlanca(estado, ESTADOS_PERMITIDOS, 'estado');

  const { rows } = await db.query<Pedido>(
    'UPDATE pedidos SET estado = $1 WHERE id = $2 RETURNING *',
    [estadoValido, idValido]
  );
  return rows[0] || null;
}

export interface ItemPedidoGraphQL {
  productoId: number;
  cantidad: number;
}

export interface NuevoPedidoGraphQL {
  mesaId: number | null;
  items: ItemPedidoGraphQL[];
}

export interface ItemPedidoCreado {
  productoId: number;
  cantidad: number;
  subtotal: number;
}

export interface PedidoCreadoGraphQL {
  id: number;
  mesaId: number | null;
  estado: 'PENDIENTE';
  items: ItemPedidoCreado[];
  total: number;
  creadoEn: string;
}

export class ErrorPedidoNegocio extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErrorPedidoNegocio';
  }
}

async function asegurarMesaExiste(mesaId: number): Promise<void> {
  const mesa = await db.query<{ id: number }>('SELECT id FROM mesas WHERE id = $1', [mesaId]);
  if (!mesa.rows[0]) {
    throw new ErrorPedidoNegocio('La mesa indicada no existe.');
  }
}

async function obtenerProductosActivos(idsProductos: number[]): Promise<Map<number, Producto>> {
  const { rows } = await db.query<Producto>(
    'SELECT * FROM productos WHERE id = ANY($1::int[]) AND activo = true',
    [idsProductos]
  );

  const productosPorId = new Map<number, Producto>();
  for (const producto of rows) {
    productosPorId.set(producto.id, producto);
  }
  return productosPorId;
}

function calcularItems(
  items: ItemPedidoGraphQL[],
  productosPorId: Map<number, Producto>
): ItemPedidoCreado[] {
  return items.map((item) => {
    const producto = productosPorId.get(item.productoId);
    if (!producto) {
      throw new ErrorPedidoNegocio('El producto indicado no existe.');
    }

    const precioUnitario = calcularPrecio(producto);
    return {
      productoId: producto.id,
      cantidad: item.cantidad,
      subtotal: precioUnitario * item.cantidad,
    };
  });
}

export async function crearPedidoGraphQL(input: NuevoPedidoGraphQL): Promise<PedidoCreadoGraphQL> {
  if (input.mesaId !== null) {
    await asegurarMesaExiste(input.mesaId);
  }

  const productosPorId = await obtenerProductosActivos(input.items.map((item) => item.productoId));
  const itemsCalculados = calcularItems(input.items, productosPorId);
  const total = itemsCalculados.reduce((acc, item) => acc + item.subtotal, 0);

  const cliente = await db.pool.connect();
  try {
    await cliente.query('BEGIN');

    const { rows: pedidos } = await cliente.query<{ id: number; creado_en: Date | string }>(
      `INSERT INTO pedidos (mesa, cliente, estado, total)
       VALUES ($1, $2, 'abierto', $3)
       RETURNING id, creado_en`,
      [input.mesaId === null ? null : String(input.mesaId), 'graphql', total]
    );
    const pedido = pedidos[0];

    for (const item of itemsCalculados) {
      const precioUnitario = item.subtotal / item.cantidad;
      await cliente.query(
        `INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario)
         VALUES ($1, $2, $3, $4)`,
        [pedido.id, item.productoId, item.cantidad, precioUnitario]
      );
    }

    await cliente.query('COMMIT');

    return {
      id: pedido.id,
      mesaId: input.mesaId,
      estado: 'PENDIENTE',
      items: itemsCalculados,
      total,
      creadoEn: new Date(pedido.creado_en).toISOString(),
    };
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}
