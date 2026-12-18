import type { Resolvers } from '../generated/types';
import { catalogoResolvers } from './catalogo.resolver';

export const resolvers: Resolvers = {
    ...catalogoResolvers,
    Query: {
        ...catalogoResolvers.Query,
        yo: (_parent, _args, context) => {
        if (!context.usuario) {
            return null;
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
