import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Resolvers, ResolversParentTypes } from '../generated/types';
import { crearPedidoGraphQL, ErrorPedidoNegocio } from '../../services/pedidos.service';
import type { PedidoCreadoGraphQL } from '../../services/pedidos.service';
import { crearLoaders } from '../loaders';
import type { ContextoGraphQL } from '../contexto';

const itemPedidoSchema = z.object({
  productoId: z
    .string()
    .regex(/^\d+$/, 'El id de producto es inválido.')
    .transform((valor) => Number(valor)),
  cantidad: z
    .number()
    .int('La cantidad debe ser un entero entre 1 y 20.')
    .min(1, 'La cantidad debe ser un entero entre 1 y 20.')
    .max(20, 'La cantidad debe ser un entero entre 1 y 20.'),
});

const nuevoPedidoSchema = z.object({
  mesaId: z
    .number()
    .int('El id de mesa es inválido.')
    .positive('El id de mesa es inválido.')
    .nullable()
    .optional(),
  items: z
    .array(itemPedidoSchema)
    .min(1, 'El pedido debe incluir al menos 1 ítem.')
    .max(20, 'No se permiten más de 20 ítems.'),
});

type ItemPedidoPadre = {
  productoId: string;
  cantidad: number;
  subtotal: number;
};

type PedidoPadre = {
  id: string;
  mesaId: number | null;
  estado: 'PENDIENTE';
  total: number;
  creadoEn: string;
  items: ItemPedidoPadre[];
};

type PedidoParentRuntime = ResolversParentTypes['Pedido'] & {
  mesaId?: number | null;
  mesa?: { id?: string | number | null } | null;
  items?: Array<ItemPedidoPadre | (ResolversParentTypes['ItemPedido'] & { productoId?: string | number; producto?: { id?: string | number | null } })>;
};

type ItemPedidoParentRuntime = ResolversParentTypes['ItemPedido'] & {
  productoId?: string | number;
  producto?: { id?: string | number | null } | null;
};

function primerMensajeZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Los datos del pedido son inválidos.';
}

function mapearPedidoAGraphQL(pedido: PedidoCreadoGraphQL): PedidoPadre {
  return {
    id: String(pedido.id),
    mesaId: pedido.mesaId,
    estado: pedido.estado,
    total: pedido.total,
    creadoEn: pedido.creadoEn,
    items: pedido.items.map((item) => ({
      productoId: String(item.productoId),
      cantidad: item.cantidad,
      subtotal: item.subtotal,
    })),
  };
}

function comoPedidoParent(pedido: PedidoPadre): ResolversParentTypes['Pedido'] {
  return pedido as unknown as ResolversParentTypes['Pedido'];
}

function comoItemPedidoParent(item: ItemPedidoPadre): ResolversParentTypes['ItemPedido'] {
  return item as unknown as ResolversParentTypes['ItemPedido'];
}

function comoMesaParent(mesa: { id: string; numero: number }): ResolversParentTypes['Mesa'] {
  return mesa as unknown as ResolversParentTypes['Mesa'];
}

function comoProductoParent(producto: {
  id: string;
  tipo: 'EXPRESO' | 'FILTRADO' | 'PASTELERIA';
  nombre: string;
  tamanio?: string | null;
  gramosCafe?: number | null;
  variedad?: { nombre: string; descripcion: string } | null;
  precio: number;
}): ResolversParentTypes['Producto'] {
  return producto as unknown as ResolversParentTypes['Producto'];
}

function leerMesaId(parent: ResolversParentTypes['Pedido']): number | null {
  const valor = parent as PedidoParentRuntime;
  if (typeof valor.mesaId === 'number' && Number.isInteger(valor.mesaId) && valor.mesaId > 0) {
    return valor.mesaId;
  }
  if (valor.mesaId === null) {
    return null;
  }

  const idMesa = valor.mesa?.id;
  if (typeof idMesa === 'number' && Number.isInteger(idMesa) && idMesa > 0) {
    return idMesa;
  }
  if (typeof idMesa === 'string' && /^\d+$/.test(idMesa)) {
    return Number(idMesa);
  }
  return null;
}

function leerItems(parent: ResolversParentTypes['Pedido']): ItemPedidoPadre[] {
  const valor = parent as PedidoParentRuntime;
  if (!Array.isArray(valor.items)) {
    return [];
  }

  return valor.items.flatMap((item) => {
    const productoId = leerProductoId(item as unknown as ResolversParentTypes['ItemPedido']);
    if (!Number.isInteger(productoId) || productoId <= 0) {
      return [];
    }
    return [{
      productoId: String(productoId),
      cantidad: item.cantidad,
      subtotal: item.subtotal,
    }];
  });
}

function leerProductoId(parent: ResolversParentTypes['ItemPedido']): number {
  const valor = parent as ItemPedidoParentRuntime;
  if (typeof valor.productoId === 'number' && Number.isInteger(valor.productoId) && valor.productoId > 0) {
    return valor.productoId;
  }
  if (typeof valor.productoId === 'string' && /^\d+$/.test(valor.productoId)) {
    return Number(valor.productoId);
  }

  const idProducto = valor.producto?.id;
  if (typeof idProducto === 'number' && Number.isInteger(idProducto) && idProducto > 0) {
    return idProducto;
  }
  if (typeof idProducto === 'string' && /^\d+$/.test(idProducto)) {
    return Number(idProducto);
  }
  return NaN;
}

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
    crearPedido: async (_parent, args) => {
      const parseado = nuevoPedidoSchema.safeParse(args.input);
      if (!parseado.success) {
        throw new GraphQLError(primerMensajeZod(parseado.error), {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      try {
        const pedido = await crearPedidoGraphQL({
          mesaId: parseado.data.mesaId ?? null,
          items: parseado.data.items.map((item) => ({
            productoId: item.productoId,
            cantidad: item.cantidad,
          })),
        });

        return comoPedidoParent(mapearPedidoAGraphQL(pedido));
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
      const mesaId = leerMesaId(parent);
      if (mesaId === null) {
        return null;
      }

      const loaders = (context as Partial<ContextoGraphQL>).loaders ?? crearLoaders();
      const mesa = await loaders.mesasPorId.load(mesaId);
      if (!mesa) {
        return null;
      }

      return comoMesaParent({ id: mesa.id, numero: mesa.numero });
    },
    items: (parent) => {
      return leerItems(parent).map(comoItemPedidoParent);
    },
  },

  ItemPedido: {
    producto: async (parent, _args, context) => {
      const productoId = leerProductoId(parent);
      if (!Number.isInteger(productoId) || productoId <= 0) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const loaders = (context as Partial<ContextoGraphQL>).loaders ?? crearLoaders();
      const producto = await loaders.productosPorId.load(productoId);
      if (!producto) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      return comoProductoParent(producto);
    },
  },
};
