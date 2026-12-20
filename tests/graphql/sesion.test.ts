import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

interface UsuarioGraphQL {
  id: string;
  usuario: string;
  rol: 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE';
}

interface RespuestaYo {
  yo: UsuarioGraphQL | null;
}

interface RespuestaLogin {
  login: UsuarioGraphQL;
}

interface RespuestaLogout {
  logout: boolean;
}

const QUERY_YO = 'query Yo { yo { id usuario rol } }';
const MUTATION_LOGIN = `
  mutation Login($usuario: String!, $contrasena: String!) {
    login(usuario: $usuario, contrasena: $contrasena) {
      id
      usuario
      rol
    }
  }
`;
const MUTATION_LOGOUT = 'mutation { logout }';

const CREDENCIALES_VALIDAS = {
  usuario: 'admin',
  contrasena: 'Admin#Origen2026!',
};

function obtenerSetCookie(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie'];
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string');
  }
  if (typeof raw === 'string') {
    return [raw];
  }
  return [];
}

function cookieSid(headers: Record<string, unknown>): string | undefined {
  return obtenerSetCookie(headers).find((c) => c.startsWith('sid='));
}

function valorCookieSid(cookieHeader: string): string {
  return cookieHeader.split(';')[0];
}

async function obtenerApp() {
  const mod = await import('../../src/app');
  return mod.crearApp();
}

async function ejecutarGraphQL<T = Record<string, unknown>>(
  query: string,
  variables?: Record<string, unknown>,
  cookie?: string
) {
  const app = await obtenerApp();
  let req = request(app).post('/graphql').set('Content-Type', 'application/json');
  if (cookie) req = req.set('Cookie', cookie);
  const res = await req.send({ query, variables });
  return {
    status: res.status,
    body: res.body as {
      data?: T;
      errors?: Array<{ message: string; path?: string[]; extensions?: { code?: string } }>;
    },
    headers: res.headers as Record<string, unknown>,
  };
}

describe('Sesión GraphQL', () => {
  beforeAll(async () => {
    const { prepararBase } = await import('../helpers');
    await prepararBase();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    const { sesiones } = await import('../../src/middleware/sesion');
    sesiones.clear();
  });

  it('CA-4: yo devuelve null sin sesión', async () => {
    const res = await ejecutarGraphQL<RespuestaYo>(QUERY_YO);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.yo).toBeNull();
  });

  it('CA-4: yo con sesión válida devuelve id, usuario y rol', async () => {
    const app = await obtenerApp();
    const loginRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send({ query: MUTATION_LOGIN, variables: CREDENCIALES_VALIDAS });

    expect(loginRes.body.errors).toBeUndefined();
    const sid = cookieSid(loginRes.headers as Record<string, unknown>);
    expect(sid).toBeDefined();

    const yoRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', valorCookieSid(sid as string))
      .send({ query: QUERY_YO });

    expect(yoRes.status).toBe(200);
    expect(yoRes.body.errors).toBeUndefined();
    expect(yoRes.body.data?.yo).toMatchObject({ usuario: 'admin', rol: 'ADMIN' });
    expect(yoRes.body.data?.yo?.id).toEqual(expect.any(String));
  });

  it('CA-4: yo con sid inválido/expirado devuelve null sin errores', async () => {
    const res = await ejecutarGraphQL<RespuestaYo>(QUERY_YO, undefined, 'sid=sesion-invalida-o-expirada');

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.yo).toBeNull();
  });

  it('CA-2: login con usuario inexistente devuelve UNAUTHENTICATED con mensaje genérico', async () => {
    const res = await ejecutarGraphQL<RespuestaLogin>(MUTATION_LOGIN, {
      usuario: 'no_existe_123',
      contrasena: 'cualquier-cosa',
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors?.[0]?.message).toBe('Usuario o contraseña incorrectos.');
    expect(res.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    expect(cookieSid(res.headers)).toBeUndefined();
  });

  it('CA-2: login con contraseña incorrecta devuelve el mismo UNAUTHENTICATED genérico', async () => {
    const res = await ejecutarGraphQL<RespuestaLogin>(MUTATION_LOGIN, {
      usuario: CREDENCIALES_VALIDAS.usuario,
      contrasena: 'clave-incorrecta',
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors?.[0]?.message).toBe('Usuario o contraseña incorrectos.');
    expect(res.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    expect(cookieSid(res.headers)).toBeUndefined();
  });

  it('CA-2: login con campos vacíos/faltantes devuelve BAD_USER_INPUT en castellano', async () => {
    const casos: Record<string, unknown>[] = [
      { usuario: '', contrasena: 'algo' },
      { usuario: 'admin', contrasena: '' },
      { usuario: '   ', contrasena: 'algo' },
    ];

    for (const variables of casos) {
      const res = await ejecutarGraphQL<RespuestaLogin>(MUTATION_LOGIN, variables);
      expect(res.status).toBe(200);
      expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
      expect(res.body.errors?.[0]?.message).toEqual(expect.any(String));
      expect(res.body.errors?.[0]?.message.length).toBeGreaterThan(0);
      expect(res.body.errors?.[0]?.message).toMatch(/usuario|contraseña|obligatori/i);
      expect(cookieSid(res.headers)).toBeUndefined();
    }
  });

  it('CA-1: login válido devuelve usuario y setea cookie sid con atributos seguros', async () => {
    const res = await ejecutarGraphQL<RespuestaLogin>(MUTATION_LOGIN, CREDENCIALES_VALIDAS);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.login).toMatchObject({ usuario: 'admin', rol: 'ADMIN' });
    expect(res.body.data?.login.id).toEqual(expect.any(String));

    const sid = cookieSid(res.headers);
    expect(sid).toBeDefined();
    const sidValor = (sid as string).toLowerCase();
    expect(sidValor).toContain('httponly');
    expect(sidValor).toContain('samesite=lax');
    expect(sidValor).toContain('path=/');

    const valor = valorCookieSid(sid as string).replace(/^sid=/, '');
    expect(valor).not.toMatch(/^sesion_\d+$/);
    expect(valor.length).toBeGreaterThan(20);

    const { sesiones } = await import('../../src/middleware/sesion');
    expect(sesiones.size).toBeGreaterThan(0);
  });

  it('CA-1: tras login válido, yo con la cookie devuelta retorna el mismo usuario', async () => {
    const app = await obtenerApp();
    const loginRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send({ query: MUTATION_LOGIN, variables: CREDENCIALES_VALIDAS });

    expect(loginRes.body.errors).toBeUndefined();
    const sid = cookieSid(loginRes.headers as Record<string, unknown>);
    expect(sid).toBeDefined();

    const yoRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', valorCookieSid(sid as string))
      .send({ query: QUERY_YO });

    expect(yoRes.status).toBe(200);
    expect(yoRes.body.errors).toBeUndefined();
    expect(yoRes.body.data?.yo).toEqual(loginRes.body.data?.login);
  });

  it('CA-3: logout con sesión válida devuelve true, borra sesión en servidor y limpia cookie', async () => {
    const app = await obtenerApp();
    const loginRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send({ query: MUTATION_LOGIN, variables: CREDENCIALES_VALIDAS });

    const sid = cookieSid(loginRes.headers as Record<string, unknown>);
    expect(sid).toBeDefined();
    const cookie = valorCookieSid(sid as string);
    const { sesiones } = await import('../../src/middleware/sesion');
    expect(sesiones.size).toBeGreaterThan(0);

    const logoutRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', cookie)
      .send({ query: MUTATION_LOGOUT });

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.errors).toBeUndefined();
    expect(logoutRes.body.data?.logout).toBe(true);

    const setCookies = obtenerSetCookie(logoutRes.headers as Record<string, unknown>);
    const sidCookie = setCookies.find((c) => c.startsWith('sid='));
    expect(sidCookie).toBeDefined();
    const sidCookieLower = (sidCookie as string).toLowerCase();
    const valorBorrado = valorCookieSid(sidCookie as string).replace(/^sid=/, '');
    const tieneMaxAgeCero = sidCookieLower.includes('max-age=0');
    const tieneExpiresPasado = sidCookieLower.includes('expires=');
    expect(valorBorrado === '' || tieneMaxAgeCero || tieneExpiresPasado).toBe(true);
    expect(sidCookieLower).toContain('httponly');
    expect(sidCookieLower).toContain('samesite=lax');
    expect(sidCookieLower).toContain('path=/');

    expect(sesiones.has(cookie.replace(/^sid=/, ''))).toBe(false);
  });

  it('CA-3: después de logout la query yo con la misma cookie devuelve null', async () => {
    const app = await obtenerApp();
    const loginRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send({ query: MUTATION_LOGIN, variables: CREDENCIALES_VALIDAS });

    const sid = cookieSid(loginRes.headers as Record<string, unknown>) as string;
    const cookie = valorCookieSid(sid);

    const logoutRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', cookie)
      .send({ query: MUTATION_LOGOUT });
    expect(logoutRes.body.data?.logout).toBe(true);

    const yoRes = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', cookie)
      .send({ query: QUERY_YO });

    expect(yoRes.status).toBe(200);
    expect(yoRes.body.errors).toBeUndefined();
    expect(yoRes.body.data?.yo).toBeNull();
  });

  it('CA-5: error interno en login no expone stack ni detalles', async () => {
    const usuariosService = await import('../../src/services/usuarios.service');
    vi.spyOn(usuariosService, 'autenticar').mockImplementationOnce(() => {
      const err = new Error('SELECT password FROM usuarios WHERE username=$1 fallo interno');
      err.stack = `${err.message}\n    at autenticar (/src/services/usuarios.service.ts:42:3)`;
      throw err;
    });

    const res = await ejecutarGraphQL<RespuestaLogin>(MUTATION_LOGIN, CREDENCIALES_VALIDAS);

    expect(res.status).toBe(200);
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');

    const texto = JSON.stringify(res.body);
    expect(texto).not.toContain('SQLSTATE');
    expect(texto).not.toContain('SELECT password');
    expect(texto).not.toContain('usuarios.service.ts');
    expect(texto).not.toContain('stack');
  });

  it('CA-5: error interno en yo/logout no expone detalles internos', async () => {
    const sesionModule = await import('../../src/middleware/sesion');

    vi.spyOn(sesionModule, 'obtenerSesion').mockImplementationOnce(() => {
      const err = new Error('Fallo interno leyendo Map de sesiones: detalle secreto');
      err.stack = `${err.message}\n    at obtenerSesion (/src/middleware/sesion.ts:77:3)`;
      throw err;
    });

    const app = await obtenerApp();
    const resYo = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', 'sid=algo')
      .send({ query: QUERY_YO });

    expect(resYo.status).toBe(200);
    expect(resYo.body.errors).toHaveLength(1);
    expect(resYo.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(resYo.body.errors?.[0]?.message).toBe('Error interno del servidor');
    const textoYo = JSON.stringify(resYo.body);
    expect(textoYo).not.toContain('detalle secreto');
    expect(textoYo).not.toContain('sesion.ts');
    expect(textoYo).not.toContain('stack');

    vi.spyOn(sesionModule, 'destruirSesion').mockImplementationOnce(() => {
      const err = new Error('Fallo interno destruyendo sesion: SQL secreto');
      err.stack = `${err.message}\n    at destruirSesion (/src/middleware/sesion.ts:99:3)`;
      throw err;
    });

    const resLogout = await request(app)
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .set('Cookie', 'sid=algo')
      .send({ query: MUTATION_LOGOUT });

    expect(resLogout.status).toBe(200);
    expect(resLogout.body.errors).toHaveLength(1);
    expect(resLogout.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(resLogout.body.errors?.[0]?.message).toBe('Error interno del servidor');
    const textoLogout = JSON.stringify(resLogout.body);
    expect(textoLogout).not.toContain('SQL secreto');
    expect(textoLogout).not.toContain('sesion.ts');
    expect(textoLogout).not.toContain('stack');
  });
});
