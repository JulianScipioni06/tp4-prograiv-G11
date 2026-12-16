import type { Resolvers } from '../generated/types';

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
};