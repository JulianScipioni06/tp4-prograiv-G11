import fs from 'node:fs';
import path from 'node:path';
import { ApolloServer } from '@apollo/server';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { formatearError } from '../../src/graphql/seguridad';
import { resolvers } from '../../src/graphql/resolvers';
import type { ContextoGraphQL, UsuarioSesion } from '../../src/graphql/contexto';
import type { Comentario } from '../../src/tipos';
import * as comentariosService from '../../src/services/comentarios.service';
import { crearLoaders } from '../../src/graphql/loaders';

vi.mock('../../src/services/comentarios.service', () => ({
  listar: vi.fn(),
  crear: vi.fn(),
  eliminar: vi.fn(),
}));

const typeDefs = fs.readFileSync(
  path.join(process.cwd(), 'src', 'graphql', 'schema.graphql'),
  'utf-8'
);

function crearServidor(): ApolloServer<ContextoGraphQL> {
  return new ApolloServer<ContextoGraphQL>({
    typeDefs,
    resolvers,
    formatError: formatearError,
  });
}

function crearContexto(usuario: UsuarioSesion | null): ContextoGraphQL {
  return {
    req: {} as ContextoGraphQL['req'],
    res: {} as ContextoGraphQL['res'],
    usuario,
    loaders: crearLoaders(),
  };
}

interface ResenaGraphQL {
  id: string;
  autor: string;
  texto: string;
  puntaje: number;
  creadaEn: string;
}

interface ResenasData {
  resenas: ResenaGraphQL[];
}

interface CrearResenaData {
  crearResena: ResenaGraphQL;
}

interface GraphQLErrorBody {
  message: string;
  extensions?: { code?: string; stacktrace?: string[] };
}

function obtenerErrores(body: unknown): GraphQLErrorBody[] {
  if (!body || typeof body !== 'object' || !('singleResult' in body)) return [];
  const single = (body as { singleResult: { errors?: GraphQLErrorBody[] } }).singleResult;
  return single.errors ?? [];
}

function obtenerData<T>(body: unknown): T | undefined {
  if (!body || typeof body !== 'object' || !('singleResult' in body)) return undefined;
  const single = (body as { singleResult: { data?: T } }).singleResult;
  return single.data;
}

const usuarioAutenticado: UsuarioSesion = {
  id: 1,
  usuario: 'cliente1',
  rol: 'CLIENTE',
};

describe('F7 - Reseñas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('CA-1: resenas devuelve la lista completa con campos mapeados y ordenada de más nueva a más vieja', async () => {
    const filas: Comentario[] = [
      {
        id: 2,
        autor: 'Ana',
        texto: 'Excelente café',
        calificacion: 5,
        creado_en: new Date('2026-05-02T10:00:00.000Z'),
      },
      {
        id: 1,
        autor: 'Luis',
        texto: 'Muy rico',
        calificacion: 4,
        creado_en: new Date('2026-05-01T10:00:00.000Z'),
      },
    ];
    vi.mocked(comentariosService.listar).mockResolvedValue(filas);

    const server = crearServidor();
    const response = await server.executeOperation<ResenasData>(
      {
        query: `
          query Resenas {
            resenas {
              id
              autor
              texto
              puntaje
              creadaEn
            }
          }
        `,
      },
      { contextValue: crearContexto(null) }
    );

    expect(response.body.kind).toBe('single');
    const errors = obtenerErrores(response.body);
    expect(errors).toHaveLength(0);
    const data = obtenerData<ResenasData>(response.body);
    expect(data?.resenas).toEqual([
      {
        id: '2',
        autor: 'Ana',
        texto: 'Excelente café',
        puntaje: 5,
        creadaEn: '2026-05-02T10:00:00.000Z',
      },
      {
        id: '1',
        autor: 'Luis',
        texto: 'Muy rico',
        puntaje: 4,
        creadaEn: '2026-05-01T10:00:00.000Z',
      },
    ]);
    expect(comentariosService.listar).toHaveBeenCalledTimes(1);
  });

  it('CA-2: resenas devuelve [] cuando no hay reseñas', async () => {
    vi.mocked(comentariosService.listar).mockResolvedValue([]);

    const server = crearServidor();
    const response = await server.executeOperation<ResenasData>(
      { query: 'query { resenas { id autor texto puntaje creadaEn } }' },
      { contextValue: crearContexto(null) }
    );

    expect(response.body.kind).toBe('single');
    const errors = obtenerErrores(response.body);
    expect(errors).toHaveLength(0);
    const data = obtenerData<ResenasData>(response.body);
    expect(data?.resenas).toEqual([]);
  });

  it('CA-3: crearResena con sesión e input válido crea y devuelve la reseña', async () => {
    const creada: Comentario = {
      id: 10,
      autor: 'cliente1',
      texto: 'Un café de especialidad impecable',
      calificacion: 5,
      creado_en: new Date('2026-05-10T12:30:00.000Z'),
    };
    vi.mocked(comentariosService.crear).mockResolvedValue(creada);

    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
              autor
              texto
              puntaje
              creadaEn
            }
          }
        `,
        variables: { texto: 'Un café de especialidad impecable', puntaje: 5 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    expect(response.body.kind).toBe('single');
    const errors = obtenerErrores(response.body);
    expect(errors).toHaveLength(0);
    const data = obtenerData<CrearResenaData>(response.body);
    expect(data?.crearResena).toEqual({
      id: '10',
      autor: 'cliente1',
      texto: 'Un café de especialidad impecable',
      puntaje: 5,
      creadaEn: '2026-05-10T12:30:00.000Z',
    });
    expect(comentariosService.crear).toHaveBeenCalledWith({
      autor: 'cliente1',
      texto: 'Un café de especialidad impecable',
      calificacion: 5,
    });
  });

  it('CA-4: crearResena sin sesión devuelve UNAUTHENTICATED y no crea la reseña', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: 'Hola', puntaje: 4 },
      },
      { contextValue: crearContexto(null) }
    );

    expect(response.body.kind).toBe('single');
    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('UNAUTHENTICATED');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-5: crearResena rechaza texto vacío con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: '', puntaje: 4 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(errors[0].message.length).toBeGreaterThan(0);
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-5: crearResena rechaza texto de más de 500 caracteres con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const textoLargo = 'a'.repeat(501);
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: textoLargo, puntaje: 4 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-6: crearResena rechaza puntaje menor a 1 con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: 'Texto válido', puntaje: 0 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-6: crearResena rechaza puntaje mayor a 5 con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: 'Texto válido', puntaje: 6 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-6: crearResena rechaza puntaje no entero con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
            }
          }
        `,
        variables: { texto: 'Texto válido', puntaje: 3.5 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-7: crearResena rechaza campos faltantes o tipos inválidos con BAD_USER_INPUT', async () => {
    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation {
            crearResena(texto: "hola") {
              id
            }
          }
        `,
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('BAD_USER_INPUT');
    expect(comentariosService.crear).not.toHaveBeenCalled();
  });

  it('CA-8: error interno en resenas no expone detalles', async () => {
    vi.mocked(comentariosService.listar).mockRejectedValue(new Error('SQL: password=supersecreto'));

    const server = crearServidor();
    const response = await server.executeOperation<ResenasData>(
      { query: 'query { resenas { id } }' },
      { contextValue: crearContexto(null) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(errors[0].message).toBe('Error interno del servidor');
    expect(errors[0].message).not.toContain('supersecreto');
    expect(errors[0].message).not.toContain('SQL');
    expect(errors[0].extensions?.stacktrace).toBeUndefined();
  });

  it('CA-9: crearResena almacena texto con markup tal cual (sin sanitizar)', async () => {
    const textoConMarkup = '<script>alert(1)</script>';
    const creada: Comentario = {
      id: 11,
      autor: 'cliente1',
      texto: textoConMarkup,
      calificacion: 3,
      creado_en: new Date('2026-05-11T12:30:00.000Z'),
    };
    vi.mocked(comentariosService.crear).mockResolvedValue(creada);

    const server = crearServidor();
    const response = await server.executeOperation<CrearResenaData>(
      {
        query: `
          mutation CrearResena($texto: String!, $puntaje: Int!) {
            crearResena(texto: $texto, puntaje: $puntaje) {
              id
              autor
              texto
              puntaje
              creadaEn
            }
          }
        `,
        variables: { texto: textoConMarkup, puntaje: 3 },
      },
      { contextValue: crearContexto(usuarioAutenticado) }
    );

    const errors = obtenerErrores(response.body);
    expect(errors).toHaveLength(0);
    const data = obtenerData<CrearResenaData>(response.body);
    expect(comentariosService.crear).toHaveBeenCalledWith({
      autor: 'cliente1',
      texto: textoConMarkup,
      calificacion: 3,
    });
    expect(data?.crearResena.texto).toBe(textoConMarkup);
  });
});
