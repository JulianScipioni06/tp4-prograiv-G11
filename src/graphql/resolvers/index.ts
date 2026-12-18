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
        return {
            id: String(context.usuario.id),
            usuario: context.usuario.usuario,
            rol: context.usuario.rol,
        };
        },
    },
};