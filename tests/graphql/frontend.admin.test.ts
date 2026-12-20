/** @vitest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function leer(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');
}

describe('migracion-frontend - admin (admin.js/admin.html)', () => {
  const admin = leer('src/public/js/admin.js');
  const html = leer('src/public/admin.html');

  it('CA-1: admin.html carga admin.js como módulo para permitir importar graphql.js', () => {
    expect(html).toMatch(/<script\s+type="module"\s+src="\/js\/admin\.js"><\/script>/);
  });

  it('CA-2: admin.js usa el cliente graphql.js y no hace fetch a /graphql', () => {
    expect(admin).toMatch(/import\s*\{\s*consultar\s*\}\s*from\s*['"]\.\/graphql\.js['"]/);
    expect(admin).not.toMatch(/fetch\(\s*['"]\/graphql['"]/);
  });

  it('CA-2: admin.js no usa endpoints REST legacy de datos (solo se permite upload de imagen)', () => {
    expect(admin).not.toMatch(/fetch\(\s*API\s*\+/);
    expect(admin).not.toMatch(/['"]\/api\/auth\//);
    expect(admin).not.toMatch(/['"]\/api\/pedidos/);
    expect(admin).not.toMatch(/['"]\/api\/productos/);
    expect(admin).not.toMatch(/['"]\/api\/reportes/);
    expect(admin).not.toMatch(/['"]\/api\/admin\/usuarios/);
    expect(admin).not.toMatch(/['"]\/api\/admin\/cambiar-contrasena/);
    expect(admin).not.toMatch(/['"]\/api\/_diagnostico/);
  });

  it('CA-3: admin.js define operaciones GraphQL nombradas como constantes', () => {
    expect(admin).toMatch(/const\s+QUERY_YO\s*=\s*`query\s+Yo/);
    expect(admin).toMatch(/const\s+QUERY_PEDIDOS\s*=\s*`query\s+Pedidos/);
    expect(admin).toMatch(/const\s+MUTATION_CAMBIAR_ESTADO_PEDIDO\s*=\s*`mutation\s+CambiarEstadoPedido/);
    expect(admin).toMatch(/const\s+QUERY_USUARIOS\s*=\s*`query\s+Usuarios/);
    expect(admin).toMatch(/const\s+MUTATION_CAMBIAR_ROL\s*=\s*`mutation\s+CambiarRol/);
    expect(admin).toMatch(/const\s+QUERY_REPORTE_POR_ORIGEN\s*=\s*`query\s+ReportePorOrigen/);
    expect(admin).toMatch(/const\s+MUTATION_PROBAR_CONEXION\s*=\s*`mutation\s+ProbarConexion/);
  });

  it('CA-4: admin.js pasa valores del usuario en variables (estado, rol, host, filtros)', () => {
    expect(admin).toMatch(/consultar\(MUTATION_CAMBIAR_ESTADO_PEDIDO,\s*\{/);
    expect(admin).toMatch(/consultar\(MUTATION_CAMBIAR_ROL,\s*\{/);
    expect(admin).toMatch(/consultar\(MUTATION_PROBAR_CONEXION,\s*\{/);
    expect(admin).not.toMatch(/CambiarEstadoPedido[`'\s\S]*\$\{/);
    expect(admin).not.toMatch(/CambiarRol[`'\s\S]*\$\{/);
    expect(admin).not.toMatch(/ProbarConexion[`'\s\S]*\$\{/);
  });

  it('CA-5: lista de pedidos admin no pide items', () => {
    const queryPedidos = admin.match(/const\s+QUERY_PEDIDOS\s*=\s*`([\s\S]*?)`;/)?.[1] ?? '';
    expect(queryPedidos).toContain('pedidos');
    expect(queryPedidos).not.toMatch(/\bitems\s*\{/);
  });

  it('CA-6: admin.js maneja errors mostrando mensaje al usuario', () => {
    expect(admin).toMatch(/catch\s*\((err|error)\)/);
    expect(admin).toMatch(/error\.message|err\.message/);
  });

  it('CA-7: admin.js no usa innerHTML para datos o mensajes', () => {
    expect(admin).not.toMatch(/innerHTML/);
    expect(admin).toMatch(/textContent/);
  });

  it('CA-8: acciones admin preservan estado visible ante error (no vacía tabla antes de éxito del refresh)', () => {
    expect(admin).toMatch(/catch/);
    // no debe limpiar tabla/listado como primer paso incondicional del refresh; se espera patrón de conservar en error
    expect(admin).not.toMatch(/replaceChildren\(\);\s*await\s+consultar/);
  });

  it('CA-9: subida de imagen usa POST /api/admin/imagenes con FormData (excepción única)', () => {
    expect(admin).toMatch(/fetch\(\s*['"`]\/api\/admin\/imagenes['"`]/);
    expect(admin).toMatch(/new FormData\(\)|FormData/);
    expect(admin).toMatch(/method:\s*['"]POST['"]/);
  });
});
