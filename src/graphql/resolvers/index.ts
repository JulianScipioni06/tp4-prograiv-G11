import { GraphQLError } from 'graphql';
import type { ContextoGraphQL } from '../contexto';
import type { Resolvers, ResolversParentTypes } from '../generated/types';
import { crearLoaders } from '../loaders';
import { catalogoResolvers } from './catalogo.resolver';
import { resenasResolver } from './resenas.resolver';

type ItemPedidoPadre = {
  productoId: string;
  cantidad: number;
  subtotal: number;
};

type PedidoParentRuntime = ResolversParentTypes['Pedido'] & {
  mesaId?: number | null;
  mesa?: { id?: string | number | null } | null;
  items?: Array<
    | ItemPedidoPadre
    | (ResolversParentTypes['ItemPedido'] & {
        productoId?: string | number;
        producto?: { id?: string | number | null };
      })
  >;
};

type ItemPedidoParentRuntime = ResolversParentTypes['ItemPedido'] & {
  productoId?: string | number;
  producto?: { id?: string | number | null } | null;
};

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
    return [
      {
        productoId: String(productoId),
        cantidad: item.cantidad,
        subtotal: item.subtotal,
      },
    ];
  });
}

function leerProductoId(parent: ResolversParentTypes['ItemPedido']): number {
  const valor = parent as ItemPedidoParentRuntime;
  if (
    typeof valor.productoId === 'number' &&
    Number.isInteger(valor.productoId) &&
    valor.productoId > 0
  ) {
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
  ...catalogoResolvers,
  Query: {
    ...catalogoResolvers.Query,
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
    ...resenasResolver.Query,
  },
  Mutation: {
    ...resenasResolver.Mutation,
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