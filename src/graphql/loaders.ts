import DataLoader from 'dataloader';
import * as db from '../db';
import { calcularPrecio } from '../catalogo';
import type { Producto } from '../tipos';

export interface ProductoLoaderValue {
  id: number;
  tipo: 'EXPRESO' | 'FILTRADO' | 'PASTELERIA';
  nombre: string;
  tamanio: string | null;
  gramosCafe: number | null;
  variedad: { nombre: string; descripcion: string } | null;
  precio: number;
}

export interface MesaLoaderValue {
  id: number;
  numero: number;
}

const TIPO_A_GRAPHQL: Record<string, 'EXPRESO' | 'FILTRADO' | 'PASTELERIA'> = {
  espresso: 'EXPRESO',
  filtrado: 'FILTRADO',
  pasteleria: 'PASTELERIA',
};

const NOTAS_ORIGEN: Record<string, string> = {
  Brasil: 'Acidez baja, cuerpo denso, notas de avellana.',
  Colombia: 'Acidez media, cuerpo equilibrado, notas cítricas y florales.',
  Etiopía: 'Acidez muy viva, cuerpo ligero, notas frutales.',
  Etiopia: 'Acidez muy viva, cuerpo ligero, notas frutales.',
};

function mapearProducto(producto: Producto): ProductoLoaderValue {
  const tipo = TIPO_A_GRAPHQL[producto.tipo] ?? 'EXPRESO';
  const nombreVariedad = producto.variedad ?? null;
  return {
    id: producto.id,
    tipo,
    nombre: producto.nombre,
    tamanio: producto.tamano ?? null,
    gramosCafe: producto.gramos ?? null,
    variedad: nombreVariedad
      ? {
          nombre: nombreVariedad,
          descripcion: NOTAS_ORIGEN[nombreVariedad] ?? '',
        }
      : null,
    precio: calcularPrecio(producto),
  };
}

export function crearLoaders() {
  const productosPorId = new DataLoader<number, ProductoLoaderValue | null>(async (ids) => {
    const { rows } = await db.query<Producto>(
      'SELECT * FROM productos WHERE id = ANY($1::int[])',
      [ids as number[]]
    );
    const porId = new Map<number, ProductoLoaderValue>();
    for (const row of rows) {
      porId.set(row.id, mapearProducto(row));
    }
    return ids.map((id) => porId.get(id) ?? null);
  });

  const mesasPorId = new DataLoader<number, MesaLoaderValue | null>(async (ids) => {
    const { rows } = await db.query<MesaLoaderValue>(
      'SELECT id, numero FROM mesas WHERE id = ANY($1::int[])',
      [ids as number[]]
    );
    const porId = new Map<number, MesaLoaderValue>();
    for (const row of rows) {
      porId.set(Number(row.id), { id: Number(row.id), numero: Number(row.numero) });
    }
    return ids.map((id) => porId.get(id) ?? null);
  });

  return { productosPorId, mesasPorId };
}

export type Loaders = ReturnType<typeof crearLoaders>;
