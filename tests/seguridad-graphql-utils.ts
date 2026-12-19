/** Utilidades tipadas para la batería GraphQL de seguridad (CA-1..CA-15). */
import express from 'express';
import type { Express } from 'express';
import request from 'supertest';
import type { Response } from 'supertest';

import { crearApp } from '../src/app';
import { crearSesion } from '../src/middleware/sesion';
import type { Rol } from '../src/tipos';

export interface ErrorGraphQL {
  message: string;
  path?: string[];
  extensions?: { code?: string } & Record<string, unknown>;
}

/** Lee `errors[].extensions.code` sin asumir que el cuerpo tiene la forma esperada. */
export function codigosDe(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) return [];
  const errores = (body as { errors?: unknown }).errors;
  if (!Array.isArray(errores)) return [];

  const codigos: string[] = [];
  for (const error of errores) {
    if (typeof error !== 'object' || error === null) continue;
    const code = (error as ErrorGraphQL).extensions?.code;
    if (typeof code === 'string') codigos.push(code);
  }
  return codigos;
}

/** Lee `errors[].message` sin asumir que el cuerpo tiene la forma esperada. */
export function mensajesDe(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) return [];
  const errores = (body as { errors?: unknown }).errors;
  if (!Array.isArray(errores)) return [];

  const mensajes: string[] = [];
  for (const error of errores) {
    if (typeof error !== 'object' || error === null) continue;
    const message = (error as ErrorGraphQL).message;
    if (typeof message === 'string') mensajes.push(message);
  }
  return mensajes;
}

/** Serializa una respuesta para buscar filtraciones (stack, SQL, rutas). */
export function textoDe(body: unknown): string {
  try {
    return JSON.stringify(body);
  } catch {
    return String(body);
  }
}

/**
 * Cookie `sid` de una sesión real del servidor.
 *
 * Se crea con un mini-app de Express en vez de construir un Request/Response
 * falso: `crearSesion` necesita `res.cookie()` y el parser de cookies del req.
 */
export async function cookieSesion(rol: Rol): Promise<string> {
  const appSesion = express();
  appSesion.get('/sesion', (req, res) => {
    crearSesion(req, res, {
      id: 1,
      username: `seg_graphql_${rol}`,
      rol,
      nombre: 'Usuario de prueba GraphQL',
    });
    res.json({ ok: true });
  });

  const res = await request(appSesion).get('/sesion');
  const crudas = res.headers['set-cookie'] as unknown as string[] | undefined;
  if (!crudas || crudas.length === 0) {
    throw new Error('No se pudo crear la cookie de sesión de prueba.');
  }
  return crudas.map((cookie) => cookie.split(';')[0]).join('; ');
}

type CrearAppConOpciones = (opciones?: { nodeEnv?: string }) => Promise<Express>;

/**
 * App en modo producción.
 *
 * La implementación definitiva acepta `{ nodeEnv }` (ver design.md). Mientras
 * tanto se fuerza también `process.env.NODE_ENV` para que el código actual,
 * que aún no acepta opciones, se construya en modo producción. El cast es
 * seguro en tiempo de ejecución: una función con menos parámetros puede
 * recibir más argumentos.
 */
export async function crearAppProduccion(): Promise<Express> {
  const crear = crearApp as CrearAppConOpciones;
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    return await crear({ nodeEnv: 'production' });
  } finally {
    if (original === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = original;
    }
  }
}

/** Envía una operación a una app específica, con tipado sin `any`. */
export async function postGraphql(
  app: Express,
  cuerpo: { query: string; variables?: Record<string, unknown> },
  cookie?: string
): Promise<Response> {
  let req = request(app).post('/graphql').set('Content-Type', 'application/json');
  if (cookie) req = req.set('Cookie', cookie);
  return req.send(cuerpo);
}

/** Genera alias `a`, `b`, ... `z`, `aa`, ... para armar queries con N alias. */
export function aliasA(n: number): string {
  let indice = n;
  let nombre = '';
  do {
    nombre = String.fromCharCode(97 + (indice % 26)) + nombre;
    indice = Math.floor(indice / 26) - 1;
  } while (indice >= 0);
  return nombre;
}
