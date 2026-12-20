import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryResult } from 'pg';
import * as db from '../../src/db';
import { CATALOGO, NOTAS_ORIGEN, calcularPrecio } from '../../src/catalogo';
import type { Producto } from '../../src/tipos';
import { ejecutarGraphQL } from '../helpers';

vi.mock('../../src/db', () => ({
  pool: { end: vi.fn(async () => undefined) },
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
}));

type TipoProductoDb = Producto['tipo'];

interface VariedadGraphQL {
  nombre: string;
  descripcion: string;
}

interface ProductoGraphQL {
  id: string;
  tipo: string;
  nombre: string;
  tamanio: string | null;
  gramosCafe: number | null;
  variedad: VariedadGraphQL | null;
  precio: number;
}

interface RespuestaProductos {
  productos: ProductoGraphQL[];
}

interface RespuestaProducto {
  producto: ProductoGraphQL | null;
}

const CAMPOS_PRODUCTO = `
  id
  tipo
  nombre
  tamanio
  gramosCafe
  precio
  variedad { nombre descripcion }
`;

const QUERY_PRODUCTOS = `query Productos($filtro: FiltroProductos) {
  productos(filtro: $filtro) { ${CAMPOS_PRODUCTO} }
}`;

const QUERY_PRODUCTO = `query Producto($id: ID!) {
  producto(id: $id) { ${CAMPOS_PRODUCTO} }
}`;

const TIPOS_DB: readonly TipoProductoDb[] = ['espresso', 'filtrado', 'pasteleria'];
const ORIGENES_DB: readonly string[] = Object.keys(NOTAS_ORIGEN);

const filas: Producto[] = CATALOGO.map((producto, indice) => ({
  ...producto,
  id: indice + 1,
  activo: true,
}));

function filaPorNombre(nombre: string): Producto {
  const fila = filas.find((producto) => producto.nombre === nombre);
  if (!fila) throw new Error(`No hay fixture para el producto "${nombre}"`);
  return fila;
}

const filaConNumericoComoTexto: Producto = {
  ...filaPorNombre('Espresso Mediano Brasil'),
  precio_base: '2500.00',
  precio_por_gramo: '140.00',
};

function resultado(filasDevueltas: readonly Producto[]): QueryResult<Producto> {
  return {
    command: 'SELECT',
    rowCount: filasDevueltas.length,
    oid: 0,
    rows: [...filasDevueltas],
    fields: [],
  };
}

function esTipoDb(valor: unknown): valor is TipoProductoDb {
  return typeof valor === 'string' && TIPOS_DB.some((tipo) => tipo === valor);
}

function filtrarFilas(
  filasBase: readonly Producto[],
  parametros: readonly unknown[]
): Producto[] {
  let salida = filasBase.filter((fila) => fila.activo);

  const tipo = parametros.find(esTipoDb);
  const origen = parametros.find(
    (valor): valor is string =>
      typeof valor === 'string' && ORIGENES_DB.some((nombre) => nombre === valor)
  );
  const texto = parametros.find(
    (valor): valor is string =>
      typeof valor === 'string' &&
      valor.length >= 2 &&
      valor.startsWith('%') &&
      valor.endsWith('%')
  );
  const precioMax = parametros.find((valor): valor is number => typeof valor === 'number');

  if (tipo !== undefined) salida = salida.filter((fila) => fila.tipo === tipo);
  if (origen !== undefined) salida = salida.filter((fila) => fila.variedad === origen);
  if (texto !== undefined) {
    const aguja = texto.slice(1, -1).toLocaleLowerCase('es');
    salida = salida.filter(
      (fila) =>
        fila.nombre.toLocaleLowerCase('es').includes(aguja) ||
        fila.descripcion.toLocaleLowerCase('es').includes(aguja)
    );
  }
  if (precioMax !== undefined) {
    salida = salida.filter((fila) => calcularPrecio(fila) <= precioMax);
  }

  return salida;
}

const queryMock = vi.mocked(db.query);
let filasActuales: Producto[];

beforeEach(() => {
  queryMock.mockReset();
  filasActuales = filas;
  queryMock.mockImplementation(async (sql: string, parametros: unknown[] = []) => {
    if (/where\s+id\s*=\s*\$1/i.test(sql)) {
      const id = Number(parametros[0]);
      return resultado(filasActuales.filter((fila) => fila.id === id));
    }
    return resultado(filtrarFilas(filasActuales, parametros));
  });
});

function llamadaSql(): { sql: string; parametros: unknown[] } {
  const llamada = queryMock.mock.calls[0];
  if (!llamada) throw new Error('No se llamó a db.query');
  return { sql: llamada[0], parametros: llamada[1] ?? [] };
}

describe('Catálogo GraphQL', () => {
  it('CA-1: productos sin filtro responde una lista (puede estar vacía) y el campo existe', async () => {
    filasActuales = [];

    const res = await ejecutarGraphQL<RespuestaProductos>('query { productos { id } }');

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(Array.isArray(res.body.data?.productos)).toBe(true);
    expect(res.body.data?.productos).toEqual([]);
  });

  it('CA-1: productos devuelve el catálogo activo completo con todos los campos mapeados y en el orden del servicio', async () => {
    const res = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS);

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();

    const productos = res.body.data?.productos ?? [];
    expect(productos).toHaveLength(filas.length);
    expect(productos.map((producto) => producto.nombre)).toEqual(
      filas.map((fila) => fila.nombre)
    );

    const porId = new Map(filas.map((fila) => [String(fila.id), fila]));
    const tiposGql: Record<TipoProductoDb, string> = {
      espresso: 'EXPRESO',
      filtrado: 'FILTRADO',
      pasteleria: 'PASTELERIA',
    };

    for (const producto of productos) {
      const fila = porId.get(producto.id);
      expect(fila).toBeDefined();
      if (!fila) continue;

      expect(producto.tipo).toBe(tiposGql[fila.tipo]);
      expect(producto.nombre).toBe(fila.nombre);
      expect(producto.tamanio).toBe(fila.tamano);
      expect(producto.gramosCafe).toBe(fila.gramos);
      expect(producto.precio).toBe(calcularPrecio(fila));

      if (fila.variedad === null) {
        expect(producto.variedad).toBeNull();
      } else {
        expect(producto.variedad).toEqual({
          nombre: fila.variedad,
          descripcion: NOTAS_ORIGEN[fila.variedad],
        });
      }
    }

    const { sql } = llamadaSql();
    expect(sql).toContain('WHERE activo = true');
    expect(sql).toContain('ORDER BY tipo, variedad NULLS FIRST, id');
  });

  it('CA-2: productos filtra por tipo, origen y texto simultáneamente', async () => {
    const res = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { tipo: 'EXPRESO', origen: 'Brasil', texto: 'Espresso' },
    });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();

    const productos = res.body.data?.productos ?? [];
    const esperados = filtrarFilas(filas, ['espresso', 'Brasil', '%Espresso%']);
    expect(productos.map((producto) => producto.nombre)).toEqual(
      esperados.map((fila) => fila.nombre)
    );
    expect(productos).toHaveLength(3);
    expect(
      productos.every(
        (producto) => producto.tipo === 'EXPRESO' && producto.variedad?.nombre === 'Brasil'
      )
    ).toBe(true);

    const { sql, parametros } = llamadaSql();
    expect(sql).toContain('tipo = $1');
    expect(sql).toContain('variedad = $2');
    expect(sql).toContain('ILIKE $3');
    expect(parametros).toContain('espresso');
    expect(parametros).toContain('Brasil');
    expect(parametros).toContain('%Espresso%');
  });

  it('CA-2: un payload con comillas en texto no altera la SQL ni amplía resultados', async () => {
    const payload = "'; DROP TABLE productos; --";

    const res = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { texto: payload },
    });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.productos).toEqual([]);

    const { sql, parametros } = llamadaSql();
    expect(sql).not.toContain('DROP TABLE');
    expect(sql).not.toContain(payload);
    expect(sql).toContain('ILIKE $1');
    expect(parametros).toContain(`%${payload}%`);
  });

  it('CA-2: productos(filtro: {precioMax: N}) devuelve sólo productos con precio calculado <= N usando parámetros', async () => {
    const precioMax = 5000;

    const res = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { precioMax },
    });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();

    const productos = res.body.data?.productos ?? [];
    const esperados = filas.filter((fila) => calcularPrecio(fila) <= precioMax);
    expect(productos.map((producto) => producto.nombre)).toEqual(
      esperados.map((fila) => fila.nombre)
    );
    expect(productos.every((producto) => producto.precio <= precioMax)).toBe(true);

    const { sql, parametros } = llamadaSql();
    const marcador = sql.match(/<=\s*\$(\d+)/);
    expect(marcador).not.toBeNull();
    expect(Number(marcador?.[1])).toBe(parametros.indexOf(precioMax) + 1);
    expect(parametros).toContain(precioMax);
  });

  it('CA-2: la condición de precioMax coincide con calcularPrecio()', async () => {
    filasActuales = [filaConNumericoComoTexto];
    const limite = calcularPrecio(filaConNumericoComoTexto);
    expect(limite).toBe(6280);

    const dentro = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { precioMax: limite },
    });
    expect(dentro.body.errors).toBeUndefined();
    expect(dentro.body.data?.productos.map((producto) => producto.precio)).toEqual([limite]);

    const fuera = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { precioMax: limite - 1 },
    });
    expect(fuera.body.errors).toBeUndefined();
    expect(fuera.body.data?.productos).toEqual([]);

    const sql = llamadaSql().sql.toLocaleLowerCase('es');
    expect(sql).toContain('coalesce(gramos, 0)');
    expect(sql).toContain('coalesce(precio_por_gramo, 0)');
    expect(sql).toContain('coalesce(precio_base, 0)');
  });

  it('CA-3: precio devuelve gramos * precio_por_gramo + precio_base (ej. 27*140+2500 = 6280) en productos y en producto(id)', async () => {
    const fila = filaPorNombre('Espresso Mediano Brasil');
    expect(calcularPrecio(fila)).toBe(6280);

    const lista = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { texto: fila.nombre },
    });
    expect(lista.body.errors).toBeUndefined();
    const desdeLista = lista.body.data?.productos.find(
      (producto) => producto.nombre === fila.nombre
    );
    expect(desdeLista?.precio).toBe(6280);

    const individual = await ejecutarGraphQL<RespuestaProducto>(QUERY_PRODUCTO, {
      id: String(fila.id),
    });
    expect(individual.body.errors).toBeUndefined();
    expect(individual.body.data?.producto?.id).toBe(String(fila.id));
    expect(individual.body.data?.producto?.precio).toBe(6280);
  });

  it('CA-4: producto(id: "999999") devuelve null sin errores', async () => {
    const res = await ejecutarGraphQL<RespuestaProducto>(QUERY_PRODUCTO, {
      id: '999999',
    });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data?.producto).toBeNull();

    const { sql, parametros } = llamadaSql();
    expect(sql.toLocaleLowerCase('es')).toContain('where id = any($1::int[])');
    expect(String((parametros[0] as number[])[0])).toBe('999999');
  });

  it('CA-4: producto(id: "abc") devuelve BAD_USER_INPUT y no consulta la base', async () => {
    const res = await ejecutarGraphQL<RespuestaProducto>(QUERY_PRODUCTO, {
      id: 'abc',
    });

    expect(res.status).toBe(200);
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(queryMock.mock.calls).toHaveLength(0);
  });

  it('CA-5: un error de DB en productos/producto no expone stack trace, SQL ni parámetros', async () => {
    const errorInterno = new Error(
      'ERROR: relation "productos_secreto" does not exist; SELECT password FROM usuarios WHERE id = 42'
    );
    errorInterno.stack = `${errorInterno.message}\n    at consultaInterna (/src/db.ts:12:3)`;
    queryMock.mockRejectedValue(errorInterno);

    const respuestas = [
      await ejecutarGraphQL<RespuestaProductos>('query { productos { id } }'),
      await ejecutarGraphQL<RespuestaProducto>(QUERY_PRODUCTO, { id: '1' }),
    ];

    for (const respuesta of respuestas) {
      expect(respuesta.status).toBe(200);
      expect(respuesta.body.errors).toHaveLength(1);
      expect(respuesta.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
      expect(respuesta.body.errors?.[0]?.message).toBe('Error interno del servidor');

      const texto = JSON.stringify(respuesta.body);
      expect(texto).not.toContain('productos_secreto');
      expect(texto).not.toContain('SELECT password');
      expect(texto).not.toContain('consultaInterna');
    }
  });

  it('CA-2: precioMax negativo devuelve BAD_USER_INPUT con mensaje en castellano', async () => {
    const res = await ejecutarGraphQL<RespuestaProductos>(QUERY_PRODUCTOS, {
      filtro: { precioMax: -1 },
    });

    expect(res.status).toBe(200);
    expect(res.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(res.body.errors?.[0]?.message).toMatch(/precio|negativo|entero|válido|mayor/i);
    expect(queryMock.mock.calls).toHaveLength(0);
  });
});
