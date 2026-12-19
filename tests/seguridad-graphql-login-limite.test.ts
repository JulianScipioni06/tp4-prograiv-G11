/**
 * Falla 26 — rate limit contado por intento de login (CA-10).
 *
 * Archivo aislado a propósito: el contador es en memoria y no debe compartirse
 * con las demás suites, igual que `seguridad-fuerza-bruta.test.ts` del TP4.
 * El servicio de usuarios se mockea para no depender de PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { obtenerApp } from './helpers';
import {
  aliasA,
  codigosDe,
  mensajesDe,
  postGraphql,
} from './seguridad-graphql-utils';

const CLAVE = 'Clave_2026!';
const USUARIOS = ['seg_graphql_login', 'seg_graphql_login_alias', 'seg_graphql_login_ok'] as const;

interface LoginData {
  login: { id: string } | null;
}

const cuentas = vi.hoisted(() => new Map<string, string>());

vi.mock('../src/services/usuarios.service', () => ({
  autenticar: vi.fn(async (username: string, password: string) => {
    if (cuentas.get(username) !== password) return null;
    return {
      id: 1,
      username,
      password,
      rol: 'barista' as const,
      nombre: 'Usuario de prueba GraphQL',
      creado_en: new Date(),
    };
  }),
  buscarPorUsername: vi.fn(async (username: string) => {
    const password = cuentas.get(username);
    if (password === undefined) return null;
    return {
      id: 1,
      username,
      password,
      rol: 'barista' as const,
      nombre: 'Usuario de prueba GraphQL',
      creado_en: new Date(),
    };
  }),
  listar: vi.fn(async () => []),
  actualizar: vi.fn(async () => null),
}));

const LOGIN = `mutation Login($usuario: String!, $contrasena: String!) {
  login(usuario: $usuario, contrasena: $contrasena) { id }
}`;

beforeAll(() => {
  for (const username of USUARIOS) cuentas.set(username, CLAVE);
});

afterAll(() => {
  cuentas.clear();
});

describe('Seguridad GraphQL · falla 26 (login por intento)', () => {
  it('CA-10: sexto intento fallido de login devuelve TOO_MANY_REQUESTS', async () => {
    const app = await obtenerApp();

    for (let intento = 1; intento <= 5; intento++) {
      const res = await postGraphql(app, {
        query: LOGIN,
        variables: { usuario: USUARIOS[0], contrasena: 'intento-fallido' },
      });
      expect(codigosDe(res.body)).toContain('UNAUTHENTICATED');
    }

    const bloqueado = await postGraphql(app, {
      query: LOGIN,
      variables: { usuario: USUARIOS[0], contrasena: 'intento-fallido' },
    });
    expect(codigosDe(bloqueado.body)).toContain('TOO_MANY_REQUESTS');
    expect(mensajesDe(bloqueado.body).join(' ')).toMatch(/demasiados intentos/i);
  });

  it('CA-10: seis alias de login en una sola request cuentan seis intentos', async () => {
    const app = await obtenerApp();
    const campos = Array.from(
      { length: 6 },
      (_, i) => `${aliasA(i)}: login(usuario: $usuario, contrasena: $contrasena) { id }`
    );
    const query = `mutation LoginAlias($usuario: String!, $contrasena: String!) {
      ${campos.join(' ')}
    }`;

    const res = await postGraphql(app, {
      query,
      variables: { usuario: USUARIOS[1], contrasena: 'intento-fallido' },
    });

    expect(codigosDe(res.body)).toContain('TOO_MANY_REQUESTS');
  });

  it('CA-10: un login correcto no consume el contador y otra clave tiene bucket propio', async () => {
    const app = await obtenerApp();

    for (let intento = 1; intento <= 4; intento++) {
      const fallido = await postGraphql(app, {
        query: LOGIN,
        variables: { usuario: USUARIOS[2], contrasena: 'intento-fallido' },
      });
      expect(codigosDe(fallido.body)).toContain('UNAUTHENTICATED');
    }

    const correcto = await postGraphql(app, {
      query: LOGIN,
      variables: { usuario: USUARIOS[2], contrasena: CLAVE },
    });
    const login = (correcto.body as { data?: LoginData }).data?.login;
    expect(login).not.toBeNull();
    expect(codigosDe(correcto.body)).not.toContain('TOO_MANY_REQUESTS');

    const siguiente = await postGraphql(app, {
      query: LOGIN,
      variables: { usuario: USUARIOS[2], contrasena: 'intento-fallido' },
    });
    expect(codigosDe(siguiente.body)).toContain('UNAUTHENTICATED');
    expect(codigosDe(siguiente.body)).not.toContain('TOO_MANY_REQUESTS');
  });
});
