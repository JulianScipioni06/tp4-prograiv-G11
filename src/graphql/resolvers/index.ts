import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Resolvers } from '../generated/types';
import { catalogoResolvers } from './catalogo.resolver';
import { sesionResolvers } from './sesion.resolver';
import { exigirSesion, validarPaginacion } from '../seguridad';
import type { ContextoGraphQL } from '../contexto';
import type { PedidoGql } from '../loaders';
import * as db from '../../db';

const mesaIdSchema = z.coerce.number().int().positive({
  message: 'El id de mesa debe ser un entero positivo.',
});

const productoIdSchema = z.coerce.number().int().positive({
  message: 'El id del producto debe ser un entero positivo.',
});

function errorBadUserInput(mensaje: string): GraphQLError {
  return new GraphQLError(mensaje, { extensions: { code: 'BAD_USER_INPUT' } });
}

function validarEnteroPositivo(schema: z.ZodType<number>, valor: unknown): number {
  const resultado = schema.safeParse(valor);
  if (!resultado.success) {
    const mensaje = resultado.error.issues[0]?.message ?? 'El valor indicado no es válido.';
    throw errorBadUserInput(mensaje);
  }
  return resultado.data;
}

type PedidoParent = {
  __typename?: 'Pedido';
  id: string;
  mesaId: number | null;
  estado: PedidoGql['estado'];
  total: number;
  creadoEn: string;
  items: Array<{ productoId: number; cantidad: number; subtotal: number }>;
};

type ItemPedidoParent = {
  __typename?: 'ItemPedido';
  productoId: number;
  cantidad: number;
  subtotal: number;
};

function mapearPedido(pedido: PedidoGql): PedidoParent {
  return {
    id: pedido.id,
    estado: pedido.estado,
    total: pedido.total,
    creadoEn: pedido.creadoEn,
    mesaId: pedido.mesaId,
    items: pedido.items,
  };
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

const ESTADO_A_GRAPHQL: Record<string, PedidoGql['estado']> = {
  abierto: 'PENDIENTE',
  pendiente: 'PENDIENTE',
  preparando: 'EN_PREPARACION',
  en_preparacion: 'EN_PREPARACION',
  listo: 'LISTO',
  entregado: 'ENTREGADO',
  cancelado: 'CANCELADO',
};

export const resolvers: Resolvers<ContextoGraphQL> = {
  ...catalogoResolvers,
  ...sesionResolvers,
  Query: {
    ...catalogoResolvers.Query,
    ...sesionResolvers.Query,
    producto: async (_parent: unknown, args: { id: string }, context: ContextoGraphQL) => {
      const id = validarEnteroPositivo(productoIdSchema, args.id);
      const producto = await context.loaders.productosPorId.load(id);
      return producto;
    },
    pedidos: async (_parent: unknown, _args: unknown, context: ContextoGraphQL) => {
      exigirSesion(context);
      const { rows } = await db.query<PedidoRow>('SELECT * FROM pedidos ORDER BY id DESC');
      const ids = rows.map((r) => Number(r.id));

      const itemsPorPedido = new Map<number, Array<{ productoId: number; cantidad: number; subtotal: number }>>();
      if (ids.length > 0) {
        const { rows: itemsRows } = await db.query<PedidoItemRow>(
          `SELECT pedido_id, producto_id, cantidad, precio_unitario
           FROM pedido_items
           WHERE pedido_id = ANY($1::int[])`,
          [ids]
        );
        for (const item of itemsRows) {
          const pedidoId = Number(item.pedido_id);
          const actuales = itemsPorPedido.get(pedidoId) ?? [];
          const cantidad = Number(item.cantidad);
          const precioUnitario = Number(item.precio_unitario);
          actuales.push({
            productoId: Number(item.producto_id),
            cantidad,
            subtotal: cantidad * precioUnitario,
          });
          itemsPorPedido.set(pedidoId, actuales);
        }
      }

      return rows.map((row) => {
        const pedido: PedidoGql = {
          id: String(row.id),
          mesaId: row.mesa === null || row.mesa === '' ? null : Number(row.mesa),
          estado: ESTADO_A_GRAPHQL[String(row.estado)] ?? 'PENDIENTE',
          total: Number(row.total),
          creadoEn: new Date(row.creado_en).toISOString(),
          items: itemsPorPedido.get(Number(row.id)) ?? [],
        };
        return mapearPedido(pedido);
      });
    },
  } as unknown as Resolvers<ContextoGraphQL>['Query'],
  Mutation: {
    ...sesionResolvers.Mutation,
  },
  Pedido: {
    mesa: async (parent: PedidoParent, _args: unknown, context: ContextoGraphQL) => {
      const mesaId = parent.mesaId;
      if (mesaId === null || mesaId === undefined) return null;
      const id = validarEnteroPositivo(mesaIdSchema, mesaId);
      return context.loaders.mesasPorId.load(id);
    },
    items: (parent: PedidoParent) => {
      return parent.items.map((item) => ({
        cantidad: item.cantidad,
        subtotal: item.subtotal,
        productoId: item.productoId,
      }));
    },
  } as unknown as Resolvers<ContextoGraphQL>['Pedido'],
  Mesa: {
    pedidos: async (parent: { id: string }, args: { estado?: PedidoGql['estado'] | null; paginacion?: { first?: number | null; offset?: number | null } | null }, context: ContextoGraphQL) => {
      exigirSesion(context);
      const paginacion = validarPaginacion(args.paginacion ?? {});
      const estado = args.estado ?? null;
      const mesaId = validarEnteroPositivo(mesaIdSchema, parent.id);
      const pedidos = await context.loaders.pedidosPorMesa.load({
        mesaId,
        estado,
        first: paginacion.first,
        offset: paginacion.offset,
      });
      return pedidos.map(mapearPedido);
    },
  } as unknown as Resolvers<ContextoGraphQL>['Mesa'],
  ItemPedido: {
    producto: async (parent: ItemPedidoParent, _args: unknown, context: ContextoGraphQL) => {
      const id = validarEnteroPositivo(productoIdSchema, parent.productoId);
      const producto = await context.loaders.productosPorId.load(id);
      if (!producto) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return producto;
    },
  } as unknown as Resolvers<ContextoGraphQL>['ItemPedido'],
};
