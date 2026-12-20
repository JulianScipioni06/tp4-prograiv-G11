import { GraphQLError } from 'graphql';
import { z } from 'zod';

import { crearSesion, destruirSesion } from '../../middleware/sesion';
import * as usuariosService from '../../services/usuarios.service';
import type { Resolvers } from '../generated/types';
import type { ContextoGraphQL } from '../contexto';
import type { Rol, Usuario as UsuarioDB } from '../../tipos';
import { limpiarIntentosLogin } from '../seguridad';

const loginSchema = z
  .object({
    usuario: z
      .string({ error: 'El usuario es obligatorio.' })
      .trim()
      .min(1, { error: 'El usuario es obligatorio.' }),
    contrasena: z
      .string({ error: 'La contraseña es obligatoria.' })
      .trim()
      .min(1, { error: 'La contraseña es obligatoria.' }),
  })
  .strict();

const ROLES_GQL: Record<Rol, 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE'> = {
  admin: 'ADMIN',
  barista: 'BARISTA',
  mozo: 'MOZO',
  cliente: 'CLIENTE',
};

function errorDeZod(error: z.ZodError): GraphQLError {
  const mensaje = error.issues[0]?.message ?? 'Los datos enviados no son válidos.';
  return new GraphQLError(mensaje, { extensions: { code: 'BAD_USER_INPUT' } });
}

function mapearUsuario(usuario: UsuarioDB) {
  return {
    id: String(usuario.id),
    usuario: usuario.username,
    rol: ROLES_GQL[usuario.rol],
  };
}

export const sesionResolvers: Resolvers<ContextoGraphQL> = {
  Query: {
    yo: (_parent, _args, context) => {
      if (context.errorSesion) {
        throw context.errorSesion;
      }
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
    login: async (_parent, args, context) => {
      const resultado = loginSchema.safeParse(args);
      if (!resultado.success) {
        throw errorDeZod(resultado.error);
      }

      const { usuario, contrasena } = resultado.data;
      const usuarioDb = await usuariosService.autenticar(usuario, contrasena);
      if (!usuarioDb) {
        throw new GraphQLError('Usuario o contraseña incorrectos.', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }

      limpiarIntentosLogin(context.req, usuario);

      crearSesion(context.req, context.res, {
        id: usuarioDb.id,
        username: usuarioDb.username,
        rol: usuarioDb.rol,
        nombre: usuarioDb.nombre,
      });

      return mapearUsuario(usuarioDb);
    },
    logout: (_parent, _args, context) => {
      destruirSesion(context.req);
      context.res.clearCookie('sid', {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
      });
      return true;
    },
  },
};
