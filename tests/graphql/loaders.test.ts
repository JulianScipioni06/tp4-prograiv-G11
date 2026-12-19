import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryResult } from 'pg';
import * as db from '../../src/db';
import * as loadersMod from '../../src/graphql/loaders';
import { crearLoaders } from '../../src/graphql/loaders';
import { obtenerSesion } from '../../src/middleware/sesion';
import { ejecutarGraphQL } from '../helpers';

vi.mock('../../src/db', () => ({
  pool: { end: vi.fn(async () => undefined) },
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
}));

vi.mock('../../src/middleware/sesion', () => ({
  obtenerSesion: vi.fn(),
  crearSesion: vi.fn(),
  destruirSesion: vi.fn(),
  sesiones: new Map(),
}));

interface ProductoRow {
  id: number;
  nombre: string;
  tipo: 'espresso' | 'filtrado' | 'pasteleria';
  variedad: string | null;
  tamano: string | null;
  gramos: number | null;
  precio_base: number | string;
  precio_por_gramo: number | string;
  descripcion: string;
  activo: boolean;
}

interface MesaRow {
  id: number;
  numero: number;
}

interface PedidoRow {
  id: number;
  mesa: string | null;
  cliente: string | null;
  estado: string;
  total: number | string;
  creado_en: string;
}

interface PedidoItemRow {
  id: number;
  pedido_id: number;
  producto_id: number;
  cantidad: number;
  precio_unitario: number | string;
  producto_nombre: string;
}

interface ProductoGql {
  id: string;
  nombre: string;
  precio: number;
  tipo: string;
}

interface MesaGql {
  id: string;
  numero: number;
  pedidos?: PedidoGql[];
}

interface ItemPedidoGql {
  cantidad: number;
  producto: ProductoGql;
}

interface PedidoGql {
  id: string;
  mesa: MesaGql | null;
  estado: string;
  items: ItemPedidoGql[];
}

const productos: ProductoRow[] = [
  {
    id: 1,
    nombre: 'Espresso Chico Brasil',
    tipo: 'espresso',
    variedad: 'Brasil',
    tamano: 'chico',
    gramos: 18,
    precio_base: 2500,
    precio_por_gramo: 140,
    descripcion: 'Shot intenso.',
    activo: true,
  },
  {
    id: 2,
    nombre: 'Filtrado Colombia',
    tipo: 'filtrado',
    variedad: 'Colombia',
    tamano: 'mediano',
    gramos: 250,
    precio_base: 3000,
    precio_por_gramo: 12,
    descripcion: 'Filtrado suave.',
    activo: true,
  },
  {
    id: 3,
    nombre: 'Medialuna',
    tipo: 'pasteleria',
    variedad: null,
    tamano: null,
    gramos: null,
    precio_base: 2000,
    precio_por_gramo: 0,
    descripcion: 'Dulce.',
    activo: true,
  },
];

const mesas: MesaRow[] = [
  { id: 10, numero: 1 },
  { id: 20, numero: 2 },
];

const pedidos: PedidoRow[] = [
  { id: 100, mesa: '10', cliente: 'Ana', estado: 'abierto', total: 5000, creado_en: '2026-01-01T10:00:00.000Z' },
  { id: 101, mesa: '20', cliente: 'Beto', estado: 'abierto', total: 3000, creado_en: '2026-01-01T10:05:00.000Z' },
];

const itemsPedido: PedidoItemRow[] = [
  { id: 1000, pedido_id: 100, producto_id: 1, cantidad: 1, precio_unitario: 5020, producto_nombre: 'Espresso Chico Brasil' },
  { id: 1001, pedido_id: 100, producto_id: 2, cantidad: 2, precio_unitario: 6000, producto_nombre: 'Filtrado Colombia' },
  { id: 1002, pedido_id: 101, producto_id: 3, cantidad: 1, precio_unitario: 2000, producto_nombre: 'Medialuna' },
];

const queryMock = vi.mocked(db.query);
const obtenerSesionMock = vi.mocked(obtenerSesion);

function resultado<T>(rows: readonly T[]): QueryResult<T> {
  return {
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    rows: [...rows],
    fields: [],
  };
}

function esNumero(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor);
}

function idsDeParametro(params: unknown[]): number[] {
  const primero = params[0];
  if (Array.isArray(primero)) {
    return primero.filter(esNumero);
  }
  if (esNumero(primero)) {
    return [primero];
  }
  return [];
}

function configurarDbMock(): void {
  queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const sqlNorm = sql.toLowerCase();

    if (sqlNorm.includes('from productos') && sqlNorm.includes('any($1::int[])')) {
      const ids = idsDeParametro(params);
      return resultado(productos.filter((p) => ids.includes(p.id)));
    }

    if (sqlNorm.includes('from productos') && /where\s+id\s*=\s*\$1/.test(sqlNorm)) {
      const id = Number(params[0]);
      return resultado(productos.filter((p) => p.id === id));
    }

    if (sqlNorm.includes('from mesas') && sqlNorm.includes('any($1::int[])')) {
      const ids = idsDeParametro(params);
      return resultado(mesas.filter((m) => ids.includes(m.id)));
    }

    if (sqlNorm.includes('from mesas') && /where\s+id\s*=\s*\$1/.test(sqlNorm)) {
      const id = Number(params[0]);
      return resultado(mesas.filter((m) => m.id === id));
    }

    if (sqlNorm.includes('from pedidos') && sqlNorm.includes('any($1::int[])')) {
      const ids = idsDeParametro(params);
      return resultado(pedidos.filter((p) => ids.includes(Number(p.mesa))));
    }

    if (sqlNorm.includes('from pedidos') && /where\s+id\s*=\s*\$1/.test(sqlNorm)) {
      const id = Number(params[0]);
      return resultado(pedidos.filter((p) => p.id === id));
    }

    if (sqlNorm.includes('from pedidos') && sqlNorm.includes('where mesa')) {
      const mesa = String(params[0] ?? '');
      return resultado(pedidos.filter((p) => p.mesa === mesa));
    }

    if (sqlNorm.includes('from pedido_items') && sqlNorm.includes('any($1::int[])')) {
      const ids = idsDeParametro(params);
      return resultado(itemsPedido.filter((i) => ids.includes(i.pedido_id)));
    }

    if (sqlNorm.includes('from pedido_items') && /pedido_id\s*=\s*\$1/.test(sqlNorm)) {
      const pedidoId = Number(params[0]);
      return resultado(itemsPedido.filter((i) => i.pedido_id === pedidoId));
    }

    if (sqlNorm.includes('from pedidos')) {
      return resultado(pedidos);
    }

    return resultado([]);
  });
}

function llamadasSql(): Array<{ sql: string; params: unknown[] }> {
  return queryMock.mock.calls.map((llamada) => ({
    sql: String(llamada[0]),
    params: (llamada[1] ?? []) as unknown[],
  }));
}

function llamadasQueContienen(fragmento: string): Array<{ sql: string; params: unknown[] }> {
  const aguja = fragmento.toLowerCase();
  return llamadasSql().filter((l) => l.sql.toLowerCase().includes(aguja));
}

beforeEach(() => {
  queryMock.mockReset();
  obtenerSesionMock.mockReset();
  configurarDbMock();
  obtenerSesionMock.mockReturnValue({
    usuario: { id: 1, username: 'admin', rol: 'admin', nombre: 'Admin' },
    creadaEn: Date.now(),
    expiraEn: Date.now() + 60_000,
  });
});

describe('DataLoaders GraphQL', () => {
  it('CA-1: productosPorId agrupa múltiples ids en una sola consulta SQL por request', async () => {
    const loaders = crearLoaders();

    const [p1, p2, p3] = await Promise.all([
      loaders.productosPorId.load(1),
      loaders.productosPorId.load(2),
      loaders.productosPorId.load(3),
    ]);

    expect(p1?.id).toBe('1');
    expect(p2?.id).toBe('2');
    expect(p3?.id).toBe('3');

    const consultasProductos = llamadasQueContienen('from productos').filter((l) =>
      l.sql.toLowerCase().includes('any($1::int[])')
    );
    expect(consultasProductos).toHaveLength(1);
    expect(consultasProductos[0]?.params[0]).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('CA-1: Query.producto usa batching por request (aliases) y no hace una consulta por producto', async () => {
    const res = await ejecutarGraphQL<{ p1: ProductoGql | null; p2: ProductoGql | null }>(
      `query {
        p1: producto(id: "1") { id nombre }
        p2: producto(id: "2") { id nombre }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.p1?.id).toBe('1');
    expect(res.body.data?.p2?.id).toBe('2');

    const consultasProductos = llamadasQueContienen('from productos');
    expect(consultasProductos).toHaveLength(1);
    expect(consultasProductos[0]?.sql.toLowerCase()).toContain('any($1::int[])');
  });

  it('CA-1: Pedido.mesa usa DataLoader y agrupa consultas de mesas en el mismo request', async () => {
    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa { id numero }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedidosRes = res.body.data?.pedidos ?? [];
    expect(pedidosRes).toHaveLength(2);
    expect(pedidosRes.map((p) => p.mesa?.id)).toEqual(['10', '20']);

    const consultasMesas = llamadasQueContienen('from mesas').filter((l) =>
      l.sql.toLowerCase().includes('any($1::int[])')
    );
    expect(consultasMesas).toHaveLength(1);
    expect(consultasMesas[0]?.params[0]).toEqual(expect.arrayContaining([10, 20]));
  });

  it('CA-1: Mesa.pedidos usa DataLoader y no ejecuta una consulta por mesa', async () => {
    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa {
            id
            pedidos { id }
          }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const mesasRes = (res.body.data?.pedidos ?? []).map((p) => p.mesa);
    expect(mesasRes.filter((m): m is MesaGql => m !== null)).toHaveLength(2);

    const consultasPedidosPorMesa = llamadasQueContienen('from pedidos').filter((l) => {
      const sql = l.sql.toLowerCase();
      return sql.includes('any($1::int[])') && (sql.includes('mesa') || sql.includes('mesa_id'));
    });
    expect(consultasPedidosPorMesa).toHaveLength(1);
  });

  it('CA-1: ItemPedido.producto usa DataLoader y agrupa productos por ids en el mismo request', async () => {
    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          items {
            cantidad
            producto { id nombre }
          }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const idsProducto = (res.body.data?.pedidos ?? [])
      .flatMap((p) => p.items)
      .map((i) => i.producto.id);
    expect(idsProducto).toEqual(expect.arrayContaining(['1', '2', '3']));

    const consultasProductos = llamadasQueContienen('from productos').filter((l) =>
      l.sql.toLowerCase().includes('any($1::int[])')
    );
    expect(consultasProductos).toHaveLength(1);
  });

  it('CA-2: dos requests independientes no comparten instancia de DataLoader ni resultados cacheados', async () => {
    const crearLoadersSpy = vi.spyOn(loadersMod, 'crearLoaders');

    const r1 = await ejecutarGraphQL<{ producto: ProductoGql | null }>(
      'query { producto(id: "1") { id nombre } }'
    );
    const r2 = await ejecutarGraphQL<{ producto: ProductoGql | null }>(
      'query { producto(id: "1") { id nombre } }'
    );

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.errors).toBeUndefined();
    expect(r2.body.errors).toBeUndefined();
    expect(r1.body.data?.producto?.id).toBe('1');
    expect(r2.body.data?.producto?.id).toBe('1');

    expect(crearLoadersSpy.mock.results.length).toBeGreaterThanOrEqual(2);
    const instancias = crearLoadersSpy.mock.results
      .filter((r): r is { type: 'return'; value: unknown } => r.type === 'return')
      .map((r) => r.value);
    expect(instancias.length).toBeGreaterThanOrEqual(2);
    expect(instancias[0]).not.toBe(instancias[1]);

    const consultasProductoPorId = llamadasQueContienen('from productos').filter((l) => {
      const sql = l.sql.toLowerCase();
      return sql.includes('id = $1') || sql.includes('any($1::int[])');
    });
    expect(consultasProductoPorId).toHaveLength(2);

    crearLoadersSpy.mockRestore();
  });

  it('CA-3: el conteo de queries SQL no escala N+1 al resolver relaciones para múltiples padres', async () => {
    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa {
            id
            numero
            pedidos { id estado }
          }
          items {
            cantidad
            producto { id nombre }
          }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();

    const consultasProductos = llamadasQueContienen('from productos').filter((l) =>
      l.sql.toLowerCase().includes('any($1::int[])')
    );
    const consultasMesas = llamadasQueContienen('from mesas').filter((l) =>
      l.sql.toLowerCase().includes('any($1::int[])')
    );
    const consultasPedidosPorMesa = llamadasQueContienen('from pedidos').filter((l) => {
      const sql = l.sql.toLowerCase();
      return sql.includes('any($1::int[])') && (sql.includes('mesa') || sql.includes('mesa_id'));
    });

    expect(consultasProductos).toHaveLength(1);
    expect(consultasMesas).toHaveLength(1);
    expect(consultasPedidosPorMesa).toHaveLength(1);

    const consultasProductosPorIdIndividual = llamadasQueContienen('from productos').filter((l) =>
      /where\s+id\s*=\s*\$1/i.test(l.sql)
    );
    const consultasMesasPorIdIndividual = llamadasQueContienen('from mesas').filter((l) =>
      /where\s+id\s*=\s*\$1/i.test(l.sql)
    );
    expect(consultasProductosPorIdIndividual).toHaveLength(0);
    expect(consultasMesasPorIdIndividual).toHaveLength(0);
  });

  it('CA-4: Query.producto con id inexistente devuelve null sin errores', async () => {
    const res = await ejecutarGraphQL<{ producto: ProductoGql | null }>(
      'query { producto(id: "999999") { id nombre } }'
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.producto).toBeNull();
  });

  it('CA-4: Pedido.mesa inexistente devuelve null y Mesa.pedidos devuelve [] sin errores internos', async () => {
    queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
      const sqlNorm = sql.toLowerCase();
      if (sqlNorm.includes('from pedidos') && /where\s+id\s*=\s*\$1/.test(sqlNorm)) {
        return resultado([{ id: 200, mesa: '999', cliente: 'Zoe', estado: 'abierto', total: 1000, creado_en: '2026-01-01T10:00:00.000Z' }]);
      }
      if (sqlNorm.includes('from pedido_items')) {
        return resultado([]);
      }
      if (sqlNorm.includes('from pedidos') && sqlNorm.includes('any($1::int[])')) {
        return resultado([]);
      }
      if (sqlNorm.includes('from pedidos') && !sqlNorm.includes('where')) {
        return resultado([{ id: 200, mesa: '999', cliente: 'Zoe', estado: 'abierto', total: 1000, creado_en: '2026-01-01T10:00:00.000Z' }]);
      }
      if (sqlNorm.includes('from mesas') && sqlNorm.includes('any($1::int[])')) {
        return resultado([]);
      }
      if (sqlNorm.includes('from mesas')) {
        return resultado([]);
      }
      return resultado([]);
    });

    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa {
            id
            numero
            pedidos { id }
          }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const pedido = res.body.data?.pedidos?.[0];
    expect(pedido?.mesa).toBeNull();
  });

  it('CA-4: Mesa.pedidos devuelve lista vacía cuando no hay pedidos para la mesa', async () => {
    queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
      const sqlNorm = sql.toLowerCase();
      if (sqlNorm.includes('from pedidos') && !sqlNorm.includes('any($1::int[])') && !/where\s+id\s*=\s*\$1/.test(sqlNorm)) {
        return resultado([{ id: 100, mesa: '10', cliente: 'Ana', estado: 'abierto', total: 5000, creado_en: '2026-01-01T10:00:00.000Z' }]);
      }
      if (sqlNorm.includes('from pedido_items')) {
        return resultado([]);
      }
      if (sqlNorm.includes('from mesas')) {
        return resultado([{ id: 10, numero: 1 }]);
      }
      if (sqlNorm.includes('from pedidos') && sqlNorm.includes('any($1::int[])')) {
        return resultado([]);
      }
      return resultado([]);
    });

    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa {
            id
            pedidos { id }
          }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const mesa = res.body.data?.pedidos?.[0]?.mesa;
    expect(mesa?.id).toBe('10');
    expect(mesa?.pedidos).toEqual([]);
  });

  it('CA-5: falla interna en un batch del loader devuelve INTERNAL_SERVER_ERROR genérico sin filtrar SQL ni stack', async () => {
    const errorInterno = new Error('SQLSTATE 42P01: relation "mesas_secretas" does not exist');
    errorInterno.stack = `${errorInterno.message}\n    at Loader (/src/graphql/loaders.ts:55:11)`;
    queryMock.mockImplementation(async (sql: string) => {
      const sqlNorm = sql.toLowerCase();
      if (sqlNorm.includes('from mesas')) {
        throw errorInterno;
      }
      if (sqlNorm.includes('from pedidos') && !sqlNorm.includes('any($1::int[])') && !/where\s+id\s*=\s*\$1/.test(sqlNorm)) {
        return resultado([{ id: 100, mesa: '10', cliente: 'Ana', estado: 'abierto', total: 5000, creado_en: '2026-01-01T10:00:00.000Z' }]);
      }
      if (sqlNorm.includes('from pedido_items')) {
        return resultado([]);
      }
      return resultado([]);
    });

    const res = await ejecutarGraphQL<{ pedidos: PedidoGql[] }>(
      `query {
        pedidos {
          id
          mesa { id numero }
        }
      }`
    );

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeDefined();
    expect(res.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.body.errors?.[0]?.message).toBe('Error interno del servidor');

    const texto = JSON.stringify(res.body);
    expect(texto).not.toContain('SQLSTATE');
    expect(texto).not.toContain('mesas_secretas');
    expect(texto).not.toContain('loaders.ts');
    expect(texto).not.toContain('stack');
  });
});
