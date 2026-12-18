import fs from 'node:fs';
import path from 'node:path';
import { ApolloServer } from '@apollo/server';
import type { QueryResult } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../../src/db';
import type { ContextoGraphQL, UsuarioSesion } from '../../src/graphql/contexto';
import { crearLoaders } from '../../src/graphql/loaders';
import { resolvers } from '../../src/graphql/resolvers';
import { formatearError } from '../../src/graphql/seguridad';

vi.mock('../../src/db', () => ({
  pool: { end: vi.fn(async () => undefined) },
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
}));

const typeDefs = fs.readFileSync(
  path.join(process.cwd(), 'src', 'graphql', 'schema.graphql'),
  'utf-8'
);

interface ErrorGraphQL {
  message: string;
  extensions?: { code?: string; stacktrace?: string[] };
}

interface Respuesta<T> {
  data?: T;
  errors: ErrorGraphQL[];
  cuerpo: string;
}

interface UsuarioGraphQL {
  id: string;
  usuario: string;
  rol: string;
}

interface ReporteGraphQL {
  origen: string;
  unidades: number;
  facturado: number;
}

interface FilaUsuario {
  id: number;
  username: string;
  password: string;
  rol: string;
  nombre: string | null;
}

interface FilaReporte {
  origen: string;
  unidades: number;
  facturado: number;
  fecha: string;
}

const CAMPOS_USUARIO = 'id usuario rol';

const Q_USUARIOS = `query Usuarios { usuarios { ${CAMPOS_USUARIO} } }`;

const M_CAMBIAR_ROL = `
  mutation CambiarRol($usuarioId: ID!, $rol: Rol!) {
    cambiarRol(usuarioId: $usuarioId, rol: $rol) { ${CAMPOS_USUARIO} }
  }
`;

const Q_REPORTE = `
  query Reporte($desde: String, $hasta: String) {
    reportePorOrigen(desde: $desde, hasta: $hasta) {
      origen
      unidades
      facturado
    }
  }
`;

const M_PROBAR_CONEXION = `
  mutation ProbarConexion($host: String!) {
    probarConexion(host: $host)
  }
`;

const admin: UsuarioSesion = {
  id: 1,
  usuario: 'admin',
  rol: 'ADMIN',
  nombre: 'Administrador',
};

const cliente: UsuarioSesion = {
  id: 3,
  usuario: 'cliente1',
  rol: 'CLIENTE',
  nombre: 'Cliente',
};

const mozo: UsuarioSesion = {
  id: 4,
  usuario: 'mozo1',
  rol: 'MOZO',
  nombre: 'Mozo',
};

const barista: UsuarioSesion = {
  id: 2,
  usuario: 'barista1',
  rol: 'BARISTA',
  nombre: 'Barista',
};

const ROLES_DB = ['admin', 'barista', 'mozo', 'cliente'];

const queryMock = vi.mocked(db.query);
let filasUsuarios: FilaUsuario[];
let filasReporte: FilaReporte[];
let fallarInterno: boolean;

function resultado(filas: readonly object[], command = 'SELECT'): QueryResult<object> {
  return {
    command,
    rowCount: filas.length,
    oid: 0,
    rows: [...filas],
    fields: [],
  };
}

function textoFecha(valor: unknown): string {
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return typeof valor === 'string' ? valor.slice(0, 10) : '';
}

function crearContexto(usuario: UsuarioSesion | null): ContextoGraphQL {
  return {
    req: {} as ContextoGraphQL['req'],
    res: {} as ContextoGraphQL['res'],
    usuario,
    loaders: crearLoaders(),
  };
}

async function ejecutar<T>(
  query: string,
  variables: Record<string, unknown> = {},
  usuario: UsuarioSesion | null = null
): Promise<Respuesta<T>> {
  const server = new ApolloServer<ContextoGraphQL>({
    typeDefs,
    resolvers,
    formatError: formatearError,
  });

  const respuesta = await server.executeOperation(
    { query, variables },
    { contextValue: crearContexto(usuario) }
  );

  if (respuesta.body.kind !== 'single') {
    throw new Error('Se esperaba una respuesta GraphQL de tipo single');
  }

  const single = respuesta.body.singleResult;
  return {
    data: single.data as T | undefined,
    errors: (single.errors ?? []) as unknown as ErrorGraphQL[],
    cuerpo: JSON.stringify(single),
  };
}

function codigoError(respuesta: Respuesta<unknown>): string | undefined {
  return respuesta.errors[0]?.extensions?.code;
}

function ultimaLlamadaSql(): { sql: string; parametros: unknown[] } {
  const llamadas = queryMock.mock.calls;
  const llamada = llamadas[llamadas.length - 1];
  if (!llamada) throw new Error('No se llamó a db.query');
  return { sql: llamada[0], parametros: llamada[1] ?? [] };
}

function codigosFuente(): string[] {
  const salida: string[] = [];

  function recorrer(directorio: string): void {
    for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
      const ruta = path.join(directorio, entrada.name);
      if (entrada.isDirectory()) {
        recorrer(ruta);
      } else if (entrada.name.endsWith('.ts')) {
        salida.push(fs.readFileSync(ruta, 'utf-8'));
      }
    }
  }

  recorrer(path.join(process.cwd(), 'src', 'graphql'));
  recorrer(path.join(process.cwd(), 'src', 'services'));
  return salida;
}

beforeEach(() => {
  queryMock.mockReset();
  fallarInterno = false;
  filasUsuarios = [
    { id: 1, username: 'admin', password: '$2b$10$hashAdmin', rol: 'admin', nombre: 'Administrador' },
    { id: 2, username: 'barista1', password: '$2b$10$hashBarista', rol: 'barista', nombre: 'Barista' },
    { id: 3, username: 'cliente1', password: '$2b$10$hashCliente', rol: 'cliente', nombre: 'Cliente' },
  ];
  filasReporte = [
    { origen: 'Brasil', unidades: 5, facturado: 12500, fecha: '2026-01-05' },
    { origen: 'Colombia', unidades: 3, facturado: 8400, fecha: '2026-02-10' },
  ];

  queryMock.mockImplementation(async (sql: string, parametros: unknown[] = []) => {
    if (fallarInterno) {
      const error = new Error(
        'ERROR: relation "secretos_internos" does not exist; SELECT password FROM usuarios WHERE id = 1'
      );
      error.stack = `${error.message}\n    at consultaPrivada (/src/db/secreto.ts:9:2)`;
      throw error;
    }

    const texto = sql.toLocaleLowerCase('es');

    if (texto.includes('update usuarios')) {
      const id = Number(parametros.find((valor) => Number(valor) === 2 || Number(valor) === 999));
      const fila = filasUsuarios.find((usuario) => usuario.id === id);
      if (!fila) return resultado([], 'UPDATE');
      const rol = ROLES_DB.find((valor) => parametros.includes(valor));
      if (rol) fila.rol = rol;
      return resultado([{ ...fila }], 'UPDATE');
    }

    if (texto.includes('from usuarios')) {
      return resultado(filasUsuarios.map((fila) => ({ ...fila })));
    }

    if (texto.includes('pedido_items') || texto.includes('from pedidos')) {
      const fechas = parametros.map(textoFecha).filter(Boolean);
      const desde = fechas.find((valor) => valor.startsWith('2026-01'));
      const hasta = fechas.find((valor) => valor.startsWith('2026-01-31'));
      const filas = filasReporte.filter(
        (fila) => (!desde || fila.fecha >= desde) && (!hasta || fila.fecha <= hasta)
      );
      return resultado(filas.map((fila) => ({ ...fila })));
    }

    return resultado([]);
  });
});

describe('F9 - Administración', () => {
  it('CA-1: usuarios sin sesión devuelve UNAUTHENTICATED y no consulta la base', async () => {
    const res = await ejecutar<{ usuarios: UsuarioGraphQL[] | null }>(Q_USUARIOS);

    expect(codigoError(res)).toBe('UNAUTHENTICATED');
    expect(res.data?.usuarios ?? null).toBeNull();
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('CA-2: usuarios con rol CLIENTE devuelve FORBIDDEN y no expone la lista', async () => {
    const res = await ejecutar<{ usuarios: UsuarioGraphQL[] | null }>(Q_USUARIOS, {}, cliente);

    expect(codigoError(res)).toBe('FORBIDDEN');
    expect(res.data?.usuarios ?? null).toBeNull();
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('CA-3: ADMIN lista usuarios con id/usuario/rol sin exponer password ni hash', async () => {
    const res = await ejecutar<{ usuarios: UsuarioGraphQL[] | null }>(Q_USUARIOS, {}, admin);

    expect(res.errors).toHaveLength(0);
    expect(res.data?.usuarios).toEqual([
      { id: '1', usuario: 'admin', rol: 'ADMIN' },
      { id: '2', usuario: 'barista1', rol: 'BARISTA' },
      { id: '3', usuario: 'cliente1', rol: 'CLIENTE' },
    ]);
    expect(res.cuerpo).not.toMatch(/password|hash|\$2[aby]\$/i);
  });

  it('CA-4: cambiarRol sin sesión es UNAUTHENTICATED y con rol MOZO es FORBIDDEN', async () => {
    const sinSesion = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(M_CAMBIAR_ROL, {
      usuarioId: '2',
      rol: 'MOZO',
    });
    const conMozo = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: '2', rol: 'MOZO' },
      mozo
    );

    expect(codigoError(sinSesion)).toBe('UNAUTHENTICATED');
    expect(codigoError(conMozo)).toBe('FORBIDDEN');
    expect(filasUsuarios.find((fila) => fila.id === 2)?.rol).toBe('barista');
  });

  it('CA-5: cambiarRol rechaza usuarioId inválido, rol inválido y el auto-cambio con BAD_USER_INPUT', async () => {
    const idInvalido = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: 'abc', rol: 'MOZO' },
      admin
    );
    const idCero = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: '0', rol: 'MOZO' },
      admin
    );
    const rolInvalido = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: '2', rol: 'INVALIDO' },
      admin
    );
    const autoCambio = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: String(admin.id), rol: 'CLIENTE' },
      admin
    );

    expect(codigoError(idInvalido)).toBe('BAD_USER_INPUT');
    expect(codigoError(idCero)).toBe('BAD_USER_INPUT');
    expect(codigoError(rolInvalido)).toBe('BAD_USER_INPUT');
    expect(codigoError(autoCambio)).toBe('BAD_USER_INPUT');
    expect(autoCambio.errors[0]?.message).toMatch(/propio rol|tu rol|cambiarte/i);
    expect(filasUsuarios.find((fila) => fila.id === 1)?.rol).toBe('admin');
    expect(filasUsuarios.find((fila) => fila.id === 2)?.rol).toBe('barista');
  });

  it('CA-6: cambiarRol actualiza a otro usuario o devuelve NOT_FOUND si no existe', async () => {
    const exitoso = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: '2', rol: 'MOZO' },
      admin
    );

    expect(exitoso.errors).toHaveLength(0);
    expect(exitoso.data?.cambiarRol).toEqual({ id: '2', usuario: 'barista1', rol: 'MOZO' });
    const { sql } = ultimaLlamadaSql();
    expect(sql.toLocaleLowerCase('es')).toContain('update usuarios');
    expect(sql).toContain('$1');
    expect(sql).not.toContain('password');

    const inexistente = await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
      M_CAMBIAR_ROL,
      { usuarioId: '999', rol: 'CLIENTE' },
      admin
    );

    expect(codigoError(inexistente)).toBe('NOT_FOUND');
    expect(inexistente.errors[0]?.message).toMatch(/no existe|inexistente/i);
  });

  it('CA-7: reportePorOrigen sin sesión es UNAUTHENTICATED y con rol BARISTA es FORBIDDEN', async () => {
    const sinSesion = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(Q_REPORTE, {
      desde: '2026-01-01',
      hasta: '2026-01-31',
    });
    const conBarista = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(
      Q_REPORTE,
      { desde: '2026-01-01', hasta: '2026-01-31' },
      barista
    );

    expect(codigoError(sinSesion)).toBe('UNAUTHENTICATED');
    expect(codigoError(conBarista)).toBe('FORBIDDEN');
    expect(sinSesion.data?.reportePorOrigen ?? null).toBeNull();
    expect(conBarista.data?.reportePorOrigen ?? null).toBeNull();
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('CA-8: reportePorOrigen rechaza fechas no ISO y rango invertido con BAD_USER_INPUT', async () => {
    const fechaInvalida = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(
      Q_REPORTE,
      { desde: 'no-es-una-fecha' },
      admin
    );
    const rangoInvertido = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(
      Q_REPORTE,
      { desde: '2026-02-01', hasta: '2026-01-01' },
      admin
    );

    expect(codigoError(fechaInvalida)).toBe('BAD_USER_INPUT');
    expect(codigoError(rangoInvertido)).toBe('BAD_USER_INPUT');
    expect(fechaInvalida.errors[0]?.message.length).toBeGreaterThan(0);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('CA-9: ADMIN obtiene reporte por origen sin rango y con rango usando SQL parametrizado', async () => {
    const sinRango = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(
      Q_REPORTE,
      {},
      admin
    );

    expect(sinRango.errors).toHaveLength(0);
    expect(sinRango.data?.reportePorOrigen).toHaveLength(2);

    const conRango = await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(
      Q_REPORTE,
      { desde: '2026-01-01', hasta: '2026-01-31' },
      admin
    );

    expect(conRango.errors).toHaveLength(0);
    expect(conRango.data?.reportePorOrigen).toEqual([
      { origen: 'Brasil', unidades: 5, facturado: 12500 },
    ]);

    const { sql, parametros } = ultimaLlamadaSql();
    expect(sql).toMatch(/\$\d+/);
    expect(sql).not.toContain('2026-01-01');
    expect(parametros.map(textoFecha)).toContain('2026-01-01');
    expect(parametros.map(textoFecha)).toContain('2026-01-31');
  });

  it('CA-10: probarConexión sin sesión es UNAUTHENTICATED y con rol CLIENTE es FORBIDDEN', async () => {
    const sinSesion = await ejecutar<{ probarConexion: boolean | null }>(M_PROBAR_CONEXION, {
      host: 'localhost',
    });
    const conCliente = await ejecutar<{ probarConexion: boolean | null }>(
      M_PROBAR_CONEXION,
      { host: 'localhost' },
      cliente
    );

    expect(codigoError(sinSesion)).toBe('UNAUTHENTICATED');
    expect(codigoError(conCliente)).toBe('FORBIDDEN');
    expect(sinSesion.data?.probarConexion ?? null).toBeNull();
    expect(conCliente.data?.probarConexion ?? null).toBeNull();
  });

  it('CA-11: probarConexión rechaza host vacío y hosts fuera de la lista blanca con BAD_USER_INPUT', async () => {
    const hosts = ['', '8.8.8.8', 'example.com', 'localhost; rm -rf /', 'db && whoami'];

    for (const host of hosts) {
      const res = await ejecutar<{ probarConexion: boolean | null }>(
        M_PROBAR_CONEXION,
        { host },
        admin
      );
      expect(codigoError(res)).toBe('BAD_USER_INPUT');
      expect(res.data?.probarConexion ?? null).toBeNull();
    }
  });

  it('CA-12: probarConexión con host permitido devuelve Boolean sin usar child_process ni shell', async () => {
    const fuente = codigosFuente().join('\n');
    expect(fuente).not.toMatch(/child_process|\bexec\(|\bspawn\(|execSync|spawnSync/);

    for (const host of ['localhost', '127.0.0.1', 'db']) {
      const res = await ejecutar<{ probarConexion: boolean | null }>(
        M_PROBAR_CONEXION,
        { host },
        admin
      );
      expect(res.errors).toHaveLength(0);
      expect(typeof res.data?.probarConexion).toBe('boolean');
    }
  });

  it('CA-13: errores internos en operaciones ADMIN devuelven INTERNAL_SERVER_ERROR sin detalles', async () => {
    fallarInterno = true;

    const respuestas = [
      await ejecutar<{ usuarios: UsuarioGraphQL[] | null }>(Q_USUARIOS, {}, admin),
      await ejecutar<{ cambiarRol: UsuarioGraphQL | null }>(
        M_CAMBIAR_ROL,
        { usuarioId: '2', rol: 'MOZO' },
        admin
      ),
      await ejecutar<{ reportePorOrigen: ReporteGraphQL[] | null }>(Q_REPORTE, {}, admin),
    ];

    for (const res of respuestas) {
      expect(codigoError(res)).toBe('INTERNAL_SERVER_ERROR');
      expect(res.errors[0]?.message).toBe('Error interno del servidor');
      expect(res.errors[0]?.extensions?.stacktrace).toBeUndefined();
      expect(res.cuerpo).not.toMatch(/secretos_internos|consultaPrivada|SELECT password|\/src\/db/i);
    }
  });
});
