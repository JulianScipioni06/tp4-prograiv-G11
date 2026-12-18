import DataLoader from 'dataloader';
import * as db from '../db';
import { calcularPrecio } from '../catalogo';
import type { Producto as ProductoDb } from '../tipos';
import type { Producto, Mesa } from './generated/types';

type ProductoGql = Omit<Producto, '__typename'>;
type MesaGql = Pick<Mesa, 'id' | 'numero'>;

const TIPO_A_GRAPHQL: Record<ProductoDb['tipo'], ProductoGql['tipo']> = {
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

function mapearProducto(producto: ProductoDb): ProductoGql {
  const nombreVariedad = producto.variedad ?? null;
  return {
    id: String(producto.id),
    tipo: TIPO_A_GRAPHQL[producto.tipo],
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
  const productosPorId = new DataLoader<number, ProductoGql | null>(async (ids) => {
    const idsNormalizados = ids.map((id) => Number(id));
    const idsValidos = idsNormalizados.filter((id) => Number.isInteger(id) && id > 0);

    const porId = new Map<number, ProductoGql>();
    if (idsValidos.length > 0) {
      const { rows } = await db.query<ProductoDb>(
        'SELECT * FROM productos WHERE id = ANY($1::int[])',
        [idsValidos]
      );
      for (const row of rows) {
        porId.set(Number(row.id), mapearProducto(row));
      }
    }

    return idsNormalizados.map((id) => porId.get(id) ?? null);
  });

  const mesasPorId = new DataLoader<number, MesaGql | null>(async (ids) => {
    const idsNormalizados = ids.map((id) => Number(id));
    const idsValidos = idsNormalizados.filter((id) => Number.isInteger(id) && id > 0);

    const porId = new Map<number, MesaGql>();
    if (idsValidos.length > 0) {
      const { rows } = await db.query<{ id: number | string; numero: number | string }>(
        'SELECT id, numero FROM mesas WHERE id = ANY($1::int[])',
        [idsValidos]
      );
      for (const row of rows) {
        const id = Number(row.id);
        porId.set(id, { id: String(id), numero: Number(row.numero) });
      }
    }

    return idsNormalizados.map((id) => porId.get(id) ?? null);
  });

  return { productosPorId, mesasPorId };
}

export type Loaders = ReturnType<typeof crearLoaders>;
export type { ProductoGql, MesaGql };
