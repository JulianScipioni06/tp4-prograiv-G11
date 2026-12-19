/** @vitest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function leer(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');
}

describe('migracion-frontend - sitio publico (app.js/index.html)', () => {
  const app = leer('src/public/js/app.js');
  const html = leer('src/public/index.html');

  it('CA-1: index.html carga app.js como módulo para permitir importar graphql.js', () => {
    expect(html).toMatch(/<script\s+type="module"\s+src="\/js\/app\.js"><\/script>/);
  });

  it('CA-2: app.js no hace fetch directo a /api ni /graphql y usa el cliente graphql.js', () => {
    expect(app).toMatch(/import\s*\{\s*consultar\s*\}\s*from\s*['"]\.\/graphql\.js['"]/);
    expect(app).not.toMatch(/\bfetch\s*\(/);
    expect(app).not.toMatch(/\/api\//);
  });

  it('CA-3: app.js define operaciones GraphQL nombradas como constantes', () => {
    expect(app).toMatch(/const\s+QUERY_PRODUCTOS\s*=\s*`query\s+Productos/);
    expect(app).toMatch(/const\s+QUERY_RESENAS\s*=\s*`query\s+Resenas/);
    expect(app).toMatch(/const\s+MUTATION_CREAR_PEDIDO\s*=\s*`mutation\s+CrearPedido/);
    expect(app).toMatch(/const\s+MUTATION_CREAR_RESENA\s*=\s*`mutation\s+CrearResena/);
  });

  it('CA-4: app.js pasa datos del usuario en variables y no interpola valores en operaciones', () => {
    expect(app).toMatch(/consultar\(QUERY_PRODUCTOS,\s*\{/);
    expect(app).toMatch(/consultar\(MUTATION_CREAR_PEDIDO,\s*\{/);
    expect(app).toMatch(/consultar\(MUTATION_CREAR_RESENA,\s*\{/);
    expect(app).not.toMatch(/query\s+Productos[`'\s\S]*\$\{/,);
    expect(app).not.toMatch(/mutation\s+CrearPedido[`'\s\S]*\$\{/);
    expect(app).not.toMatch(/mutation\s+CrearResena[`'\s\S]*\$\{/);
  });

  it('CA-5: catálogo pide solo campos necesarios y no pide gramosCafe', () => {
    const queryProductos = app.match(/const\s+QUERY_PRODUCTOS\s*=\s*`([\s\S]*?)`;/)?.[1] ?? '';
    expect(queryProductos).toContain('productos');
    expect(queryProductos).toContain('nombre');
    expect(queryProductos).toContain('precio');
    expect(queryProductos).not.toContain('gramosCafe');
  });

  it('CA-5: lista de reseñas pide solo campos necesarios', () => {
    const queryResenas = app.match(/const\s+QUERY_RESENAS\s*=\s*`([\s\S]*?)`;/)?.[1] ?? '';
    expect(queryResenas).toContain('resenas');
    expect(queryResenas).toContain('texto');
    expect(queryResenas).toContain('puntaje');
    expect(queryResenas).toContain('creadaEn');
    expect(queryResenas).not.toContain('gramosCafe');
  });

  it('CA-6: app.js maneja errores de GraphQL mostrando error.message', () => {
    expect(app).toMatch(/catch\s*\((err|error)\)/);
    expect(app).toMatch(/error\.message|err\.message/);
  });

  it('CA-7: app.js no usa innerHTML para renderizar datos o mensajes', () => {
    expect(app).not.toMatch(/innerHTML/);
    expect(app).toMatch(/textContent/);
  });

  it('CA-8: crear pedido conserva carrito ante error (no vacía antes de confirmar éxito)', () => {
    // el vaciado del carrito debe ocurrir sólo después de obtener data exitosa
    expect(app).toMatch(/const\s+data\s*=\s*await\s+consultar\(MUTATION_CREAR_PEDIDO/);
    expect(app).toMatch(/data\?\.crearPedido|data\.crearPedido/);
    const vaciadoIdx = app.indexOf('estado.carrito = []');
    const exitoIdx = app.indexOf('crearPedido');
    expect(vaciadoIdx).toBeGreaterThan(-1);
    expect(exitoIdx).toBeGreaterThan(-1);
    expect(vaciadoIdx).toBeGreaterThan(exitoIdx);
  });
});
