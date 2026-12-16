import { after } from 'node:test';
import request from 'supertest';
import type { Express } from 'express';
import bcrypt from 'bcryptjs';
import { crearApp } from '../src/app';
import * as db from '../src/db';
import { inicializarBase } from '../src/inicializar';
import type { ProductoConPrecio, Rol } from '../src/tipos';

let appCache: Express | null = null;

export async function obtenerApp(): Promise<Express> {
  if (!appCache) {
    appCache = await crearApp();
  }
  return appCache;
}

/** Compatibilidad temporal para imports viejos de los tests REST del TP4 */
export const app = {} as Express;

/** Agente de supertest (conserva las cookies entre peticiones). */
export type Agente = ReturnType<typeof request.agent>;

/** Cuerpo JSON de una petición. */
type Cuerpo = Record<string, unknown>;

after(async () => {
  await db.pool.end();
});

// ============================================================================
// HELPERS NUEVOS PARA GRAPHQL (VITEST + SUPERTEST)
// ============================================================================

export async function ejecutarGraphQL<T = Record<string, unknown>>(
  query: string,
  variables?: Record<string, unknown>,
  cookie?: string
) {
  const expressApp = await obtenerApp();
  let req = request(expressApp)
    .post('/graphql')
    .set('Content-Type', 'application/json');

  if (cookie) {
    req = req.set('Cookie', cookie);
  }

  const res = await req.send({ query, variables });
  return {
    status: res.status,
    body: res.body as {
      data?: T;
      errors?: Array<{ message: string; path?: string[]; extensions?: { code?: string } }>;
    },
    headers: res.headers,
  };
}

// ============================================================================
// HELPERS LEGACY DEL TP4 (Para reutilizar base/usuarios al migrar tests)
// ============================================================================

export async function prepararBase(): Promise<void> {
  await inicializarBase();
}

export function agente(): Agente {
  return request.agent(app);
}

export async function tokenCsrf(agenteHttp: Agente): Promise<string | null> {
  const rutas = ['/api/csrf-token', '/api/auth/csrf-token', '/api/auth/csrf', '/api/csrf'];
  for (const ruta of rutas) {
    try {
      const res = await agenteHttp.get(ruta);
      if (res.status === 200 && res.body) {
        if (res.body.token) return res.body.token;
        if (res.body.csrfToken) return res.body.csrfToken;
      }
    } catch {
      /* ruta inexistente */
    }
  }
  return null;
}

export async function postConToken(agenteHttp: Agente, url: string, cuerpo?: Cuerpo) {
  const token = await tokenCsrf(agenteHttp);
  const payload: Cuerpo = Object.assign({}, cuerpo || {});
  if (token) payload._csrf = token;
  return agenteHttp.post(url).send(payload);
}

export async function putConToken(agenteHttp: Agente, url: string, cuerpo?: Cuerpo) {
  const token = await tokenCsrf(agenteHttp);
  const payload: Cuerpo = Object.assign({}, cuerpo || {});
  if (token) payload._csrf = token;
  return agenteHttp.put(url).send(payload);
}

export async function patchConToken(agenteHttp: Agente, url: string, cuerpo?: Cuerpo) {
  const token = await tokenCsrf(agenteHttp);
  const payload: Cuerpo = Object.assign({}, cuerpo || {});
  if (token) payload._csrf = token;
  return agenteHttp.patch(url).send(payload);
}

export async function deleteConToken(agenteHttp: Agente, url: string) {
  const token = await tokenCsrf(agenteHttp);
  const urlConToken = token ? `${url}?_csrf=${encodeURIComponent(token)}` : url;
  return agenteHttp.delete(urlConToken);
}

export async function login(agenteHttp: Agente, username: string, password: string) {
  const token = await tokenCsrf(agenteHttp);
  const cuerpo: Cuerpo = { username, password };
  if (token) cuerpo._csrf = token;
  return agenteHttp.post('/api/auth/login').send(cuerpo);
}

export async function productoPorNombre(nombre: string): Promise<ProductoConPrecio> {
  const res = await agente().get('/api/productos');
  const productos: ProductoConPrecio[] = res.body.productos || [];
  const encontrado = productos.find((p) => p.nombre === nombre);
  if (!encontrado) throw new Error(`El producto "${nombre}" no está en el catálogo`);
  return encontrado;
}

export async function crearUsuarioDePrueba(username: string, password: string, rol: Rol = 'barista') {
  const { rows: muestra } = await db.query(
    "SELECT password FROM usuarios WHERE password LIKE '$2%' LIMIT 1"
  );
  const usaHash = muestra.length > 0;

  let valor = password;
  if (usaHash) {
    valor = await bcrypt.hash(password, 12);
  }

  await db.query(
    `INSERT INTO usuarios (username, password, rol, nombre)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE SET password = EXCLUDED.password, rol = EXCLUDED.rol`,
    [username, valor, rol, 'Usuario de prueba']
  );

  const res = await login(agente(), username, password);
  const { rows } = await db.query('SELECT id FROM usuarios WHERE username = $1', [username]);

  const id: number | null = rows[0] ? rows[0].id : null;
  return { res, id, hash: usaHash };
}

export async function borrarUsuarioDePrueba(username: string): Promise<void> {
  await db.query('DELETE FROM usuarios WHERE username = $1', [username]);
}

export function cookieCruda(res: request.Response): string {
  const setCookie = res.headers['set-cookie'] as unknown as string[] | undefined;
  if (!setCookie || !setCookie.length) return '';
  return setCookie[0];
}

export const MARCA_PRUEBA = '__seguridad__';

export async function limpiarDatosDePrueba(): Promise<void> {
  await db.query('DELETE FROM pedidos WHERE cliente = $1', [MARCA_PRUEBA]);
  await db.query('DELETE FROM comentarios WHERE autor = $1', [MARCA_PRUEBA]);
  await db.query("DELETE FROM usuarios WHERE username LIKE 'sec\\_%'");
}