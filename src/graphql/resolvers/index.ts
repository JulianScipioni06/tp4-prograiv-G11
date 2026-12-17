import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Resolvers } from '../generated/types';
import { crearPedidoGraphQL, ErrorPedidoNegocio } from '../../services/pedidos.service';

const itemPedidoSchema = z.object({
  productoId: z.string().regex(/^\d+$/, 'El id de producto es inválido.').transform(Number),
  cantidad: z.number().int('La cantidad debe ser un entero entre 1 y 20.').min(1, 'La cantidad debe ser un entero entre 1 y 20.').max(20, 'La cantidad debe ser un entero entre 1 y 20.'),
});

const nuevoPedidoSchema = z.object({
  mesaId: z.number().int('El id de mesa es inválido.').positive('El id de mesa es inválido.').nullable().optional(),
  items: z.array(itemPedidoSchema).min(1, 'El pedido debe incluir al menos 1 ítem.').max(20, 'No se permiten más de 20 ítems.'),
});

function primerMensajeZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Los datos del pedido son inválidos.';
}

type PedidoGql = {
  id: string;
  mesa: { id: string; numero: number } | null;
  estado: 'PENDIENTE';
  items: Array<{ cantidad: number; subtotal: number; productoId: string }>;
  total: number;
  creadoEn: string;
};

type ItemPedidoGql = { cantidad: number; subtotal: number; productoId: string };

export const resolvers: Resolvers = {
  Query: {
    yo: (_parent, _args, context) => {
      if (!context.usuario) {
        return null;
      }
      return {
        id: String(context.usuario.id),
        usuario: context.usuario.usuario,
        rol: context.usuario.rol,
      };
    },
  },

  Mutation: {
    crearPedido: async (_parent, args, _context) => {
      const parseado = nuevoPedidoSchema.safeParse(args.input);
      if (!parseado.success) {
        throw new GraphQLError(primerMensajeZod(parseado.error), {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const input = {
        mesaId: parseado.data.mesaId ?? null,
        items: parseado.data.items.map((item) => ({
          productoId: item.productoId,
          cantidad: item.cantidad,
        })),
      };

      try {
        const pedido = await crearPedidoGraphQL(input);
        const resultado: PedidoGql = {
          id: String(pedido.id),
          mesa: pedido.mesaId === null ? null : { id: String(pedido.mesaId), numero: 0 },
          estado: pedido.estado,
          items: pedido.items.map((item) => ({
            cantidad: item.cantidad,
            subtotal: item.subtotal,
            productoId: String(item.productoId),
          })),
          total: pedido.total,
          creadoEn: pedido.creadoEn,
        };
        return resultado as unknown as never;
      } catch (error) {
        if (error instanceof ErrorPedidoNegocio) {
          throw new GraphQLError(error.message, {
            extensions: { code: 'BAD_USER_INPUT' },
          });
        }
        throw error;
      }
    },
  },

  Pedido: {
    mesa: async (parent, _args, context) => {
      const pedido = parent as unknown as PedidoGql;
      if (!pedido.mesa?.id) return null;
      const mesa = await context.loaders.mesasPorId.load(Number(pedido.mesa.id));
      if (!mesa) return null;
      return { id: String(mesa.id), numero: mesa.numero } as unknown as never;
    },
    items: (parent) => {
      const pedido = parent as unknown as PedidoGql;
      return pedido.items as unknown as never;
    },
  },

  ItemPedido: {
    producto: async (parent, _args, context) => {
      const item = parent as unknown as ItemPedidoGql;
      const cargado = await context.loaders.productosPorId.load(Number(item.productoId));
      if (!cargado) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return {
        id: String(cargado.id),
        tipo: cargado.tipo,
        nombre: cargado.nombre,
        tamanio: cargado.tamanio,
        gramosCafe: cargado.gramosCafe,
        variedad: cargado.variedad,
        precio: cargado.precio,
      } as unknown as never;
    },
  },
};
