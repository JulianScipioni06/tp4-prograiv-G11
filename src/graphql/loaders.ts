import DataLoader from 'dataloader';
import * as db from '../db';
import { calcularPrecio } from '../catalogo';
import type { Producto as ProductoDb } from '../tipos';
import type { Producto, Mesa, EstadoPedido } from './generated/types';

type ProductoGql = Omit<Producto, '__typename'>;
type MesaGql = Pick<Mesa, 'id' | 'numero'>;

export interface PedidoGql {
  id: string;
  mesaId: number | null;
  estado: EstadoPedido;
  total: number;
  creadoEn: string;
  items: Array<{ productoId: number; cantidad: number; subtotal: number }>;
}

export interface PedidosPorMesaKey {
  mesaId: number;
  estado: EstadoPedido | null;
  first: number;
  offset: number;
}

interface PedidoRow {
  id: number | string;
  mesa: string | number | null;
  estado: string;
  total: number | string;
  creado_en: Date | string;
}

interface PedidoItemRow {
  pedido_id: number | string;
  producto_id: number | string;
  cantidad: number | string;
  precio_unitario: number | string;
}

const TIPO_A_GRAPHQL: Record<ProductoDb['tipo'], ProductoGql['tipo']> = {
  espresso: 'EXPRESO',
  filtrado: 'FILTRADO',
  pasteleria: 'PASTELERIA',
};

const NOTAS_ORIGEN: Record<string, string> = {
  Brasil: 'Acidez baja, cuerpo denso, notas de avellana.',
  Colombia: 'Acidez media, cuerpo equilibrado, notas cítricas y florales.',
  Etiopía: 'Acidez muy viva, cuerpo ligero, notas frutales.',
  Etiopia: 'Acidez muy viva, cuerpo ligero, notas frutales.',
};

const ESTADO_A_GRAPHQL: Record<string, EstadoPedido> = {
  abierto: 'PENDIENTE',
  pendiente: 'PENDIENTE',
  preparando: 'EN_PREPARACION',
  en_preparacion: 'EN_PREPARACION',
  listo: 'LISTO',
  entregado: 'ENTREGADO',
  cancelado: 'CANCELADO',
};

const ESTADO_A_DB: Record<EstadoPedido, string> = {
  PENDIENTE: 'abierto',
  EN_PREPARACION: 'preparando',
  LISTO: 'listo',
  ENTREGADO: 'entregado',
  CANCELADO: 'cancelado',
};

function mapearProducto(producto: ProductoDb): ProductoGql {
  const nombreVariedad = producto.variedad ?? null;
  return {
    id: String(producto.id),
    tipo: TIPO_A_GRAPHQL[producto.tipo],
    nombre: producto.nombre,
    tamanio: producto.tamano ?? null,
    gramosCafe: producto.gramos ?? null,
    variedad: nombreVariedad
      ? {
          nombre: nombreVariedad,
          descripcion: NOTAS_ORIGEN[nombreVariedad] ?? '',
        }
      : null,
    precio: calcularPrecio(producto),
  };
}

function normalizarId(valor: number): number {
  return Number(valor);
}

function esIdValido(valor: number): boolean {
  return Number.isInteger(valor) && valor > 0;
}

function mapearEstado(valor: string): EstadoPedido {
  return ESTADO_A_GRAPHQL[valor] ?? 'PENDIENTE';
}

function clavePedidosPorMesa(key: PedidosPorMesaKey): string {
  return `${key.mesaId}|${key.estado ?? ''}|${key.first}|${key.offset}`;
}

function numeroSeguro(valor: number | string): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

export function crearLoaders() {
  const productosPorId = new DataLoader<number, ProductoGql | null>(async (ids) => {
    const idsNormalizados = ids.map(normalizarId);
    const idsValidos = idsNormalizados.filter(esIdValido);

    const porId = new Map<number, ProductoGql>();
    if (idsValidos.length > 0) {
      const { rows } = await db.query<ProductoDb>(
        'SELECT * FROM productos WHERE id = ANY($1::int[])',
        [idsValidos]
      );
      for (const row of rows) {
        porId.set(Number(row.id), mapearProducto(row));
      }
    }

    return idsNormalizados.map((id) => porId.get(id) ?? null);
  });

  const mesasPorId = new DataLoader<number, MesaGql | null>(async (ids) => {
    const idsNormalizados = ids.map(normalizarId);
    const idsValidos = idsNormalizados.filter(esIdValido);

    const porId = new Map<number, MesaGql>();
    if (idsValidos.length > 0) {
      const { rows } = await db.query<{ id: number | string; numero: number | string }>(
        'SELECT id, numero FROM mesas WHERE id = ANY($1::int[])',
        [idsValidos]
      );
      for (const row of rows) {
        const id = Number(row.id);
        porId.set(id, { id: String(id), numero: Number(row.numero) });
      }
    }

    return idsNormalizados.map((id) => porId.get(id) ?? null);
  });

  const pedidosPorMesa = new DataLoader<PedidosPorMesaKey, PedidoGql[], string>(
    async (keys) => {
      const grupos = new Map<string, { estado: EstadoPedido | null; first: number; offset: number; mesaIds: number[] }>();

      for (const key of keys) {
        const firma = `${key.estado ?? ''}|${key.first}|${key.offset}`;
        const grupo = grupos.get(firma);
        if (grupo) {
          if (!grupo.mesaIds.includes(key.mesaId)) grupo.mesaIds.push(key.mesaId);
        } else {
          grupos.set(firma, {
            estado: key.estado,
            first: key.first,
            offset: key.offset,
            mesaIds: [key.mesaId],
          });
        }
      }

      const pedidosPorKey = new Map<string, PedidoGql[]>();
      for (const key of keys) {
        pedidosPorKey.set(clavePedidosPorMesa(key), []);
      }

      for (const grupo of grupos.values()) {
        const params: unknown[] = [grupo.mesaIds];
        let sql = 'SELECT * FROM pedidos WHERE mesa IS NOT NULL AND mesa::int = ANY($1::int[])';
        if (grupo.estado) {
          params.push(ESTADO_A_DB[grupo.estado]);
          sql += ` AND estado = $${params.length}`;
        }
        sql += ' ORDER BY id DESC';
        params.push(grupo.first);
        sql += ` LIMIT $${params.length}`;
        params.push(grupo.offset);
        sql += ` OFFSET $${params.length}`;

        const { rows: pedidosRows } = await db.query<PedidoRow>(sql, params);
        const idsPedido = pedidosRows.map((p) => Number(p.id));

        const itemsPorPedido = new Map<number, Array<{ productoId: number; cantidad: number; subtotal: number }>>();
        if (idsPedido.length > 0) {
          const { rows: itemsRows } = await db.query<PedidoItemRow>(
            `SELECT pedido_id, producto_id, cantidad, precio_unitario
             FROM pedido_items
             WHERE pedido_id = ANY($1::int[])`,
            [idsPedido]
          );
          for (const item of itemsRows) {
            const pedidoId = Number(item.pedido_id);
            const actuales = itemsPorPedido.get(pedidoId) ?? [];
            const cantidad = numeroSeguro(item.cantidad);
            const precioUnitario = numeroSeguro(item.precio_unitario);
            actuales.push({
              productoId: Number(item.producto_id),
              cantidad,
              subtotal: cantidad * precioUnitario,
            });
            itemsPorPedido.set(pedidoId, actuales);
          }
        }

        for (const row of pedidosRows) {
          const mesaId = row.mesa === null || row.mesa === '' ? null : Number(row.mesa);
          if (mesaId === null || !Number.isFinite(mesaId)) continue;
          const pedido: PedidoGql = {
            id: String(row.id),
            mesaId,
            estado: mapearEstado(String(row.estado)),
            total: numeroSeguro(row.total),
            creadoEn: new Date(row.creado_en).toISOString(),
            items: itemsPorPedido.get(Number(row.id)) ?? [],
          };
          const key: PedidosPorMesaKey = {
            mesaId,
            estado: grupo.estado,
            first: grupo.first,
            offset: grupo.offset,
          };
          const lista = pedidosPorKey.get(clavePedidosPorMesa(key));
          if (lista) {
            lista.push(pedido);
          }
        }
      }

      return keys.map((key) => pedidosPorKey.get(clavePedidosPorMesa(key)) ?? []);
    },
    {
      cacheKeyFn: clavePedidosPorMesa,
    }
  );

  return { productosPorId, mesasPorId, pedidosPorMesa };
}

export type Loaders = ReturnType<typeof crearLoaders>;
export type { ProductoGql, MesaGql };
