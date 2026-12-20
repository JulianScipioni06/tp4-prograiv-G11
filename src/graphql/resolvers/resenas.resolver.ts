import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Resolvers } from '../generated/types';
import type { Comentario } from '../../tipos';
import * as comentariosService from '../../services/comentarios.service';

const crearResenaSchema = z.object({
  texto: z
    .string({ error: 'El texto de la reseña debe ser texto.' })
    .trim()
    .min(1, 'El texto de la reseña es obligatorio.')
    .max(500, 'El texto de la reseña no puede superar los 500 caracteres.'),
  puntaje: z
    .number({ error: 'El puntaje debe ser un número entero.' })
    .int('El puntaje debe ser un número entero.')
    .min(1, 'El puntaje debe ser un entero entre 1 y 5.')
    .max(5, 'El puntaje debe ser un entero entre 1 y 5.'),
});

function mapearResena(comentario: Comentario) {
  return {
    id: String(comentario.id),
    autor: comentario.autor ?? 'Anónimo',
    texto: comentario.texto ?? '',
    puntaje: comentario.calificacion ?? 0,
    creadaEn: comentario.creado_en.toISOString(),
  };
}

export const resenasResolver: Resolvers = {
  Query: {
    resenas: async () => {
      const comentarios = await comentariosService.listar();
      return comentarios.map(mapearResena);
    },
  },
  Mutation: {
    crearResena: async (_parent, args, context) => {
      if (!context.usuario) {
        throw new GraphQLError('Debés iniciar sesión para crear una reseña.', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }

      const resultado = crearResenaSchema.safeParse({
        texto: args.texto,
        puntaje: args.puntaje,
      });

      if (!resultado.success) {
        const mensaje = resultado.error.issues[0]?.message ?? 'Datos inválidos.';
        throw new GraphQLError(mensaje, {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const creada = await comentariosService.crear({
        autor: context.usuario.usuario,
        texto: resultado.data.texto,
        calificacion: resultado.data.puntaje,
      });

      return mapearResena(creada);
    },
  },
};
