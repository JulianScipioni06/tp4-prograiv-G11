import { GraphQLError } from 'graphql';
import { z } from 'zod';

import { NOTAS_ORIGEN } from '../../catalogo';
import * as catalogoService from '../../services/catalogo.service';
import type { FiltrosCatalogo } from '../../services/catalogo.service';
import type {
  Producto as ProductoGraphQL,
  QueryProductoArgs,
  QueryProductosArgs,
  Resolvers,
  TipoProducto as TipoProductoGraphQL,
  Variedad as VariedadGraphQL,
} from '../generated/types';
import type {
  ProductoConPrecio,
  TipoProducto,
  Variedad as VariedadDominio,
} from '../../tipos';

const TIPOS_DB: Record<TipoProductoGraphQL, TipoProducto> = {
  EXPRESO: 'espresso',
  FILTRADO: 'filtrado',
  PASTELERIA: 'pasteleria',
};

const TIPOS_GQL: Record<TipoProducto, TipoProductoGraphQL> = {
  espresso: 'EXPRESO',
  filtrado: 'FILTRADO',
  pasteleria: 'PASTELERIA',
};

const filtroSchema = z
  .object({
    tipo: z
      .enum(['EXPRESO', 'FILTRADO', 'PASTELERIA'], {
        error: 'El tipo de producto no es válido.',
      })
      .nullish(),
    origen: z.string({ error: 'El origen debe ser texto.' }).nullish(),
    texto: z.string({ error: 'El texto de búsqueda debe ser texto.' }).nullish(),
    precioMax: z
      .number({ error: 'El precio máximo debe ser un número entero.' })
      .int({ error: 'El precio máximo debe ser un número entero.' })
      .nonnegative({ error: 'El precio máximo no puede ser negativo.' })
      .nullish(),
  })
  .strict();

const idSchema = z
  .string({ error: 'El ID de producto debe ser texto.' })
  .regex(/^[1-9]\d*$/, { error: 'El ID de producto debe ser un entero positivo.' })
  .refine((valor) => Number.isSafeInteger(Number(valor)), {
    error: 'El ID de producto debe ser un entero positivo.',
  });

function errorDeZod(error: z.ZodError): GraphQLError {
  const mensaje = error.issues[0]?.message ?? 'Los datos enviados no son válidos.';
  return new GraphQLError(mensaje, { extensions: { code: 'BAD_USER_INPUT' } });
}

function validarFiltro(filtro: QueryProductosArgs['filtro']): z.infer<typeof filtroSchema> {
  const resultado = filtroSchema.safeParse(filtro ?? {});
  if (!resultado.success) throw errorDeZod(resultado.error);
  return resultado.data;
}

function validarId(id: QueryProductoArgs['id']): string {
  const resultado = idSchema.safeParse(id);
  if (!resultado.success) throw errorDeZod(resultado.error);
  return resultado.data;
}

function mapearVariedad(variedad: VariedadDominio | null): VariedadGraphQL | null {
  if (variedad === null) return null;
  return { nombre: variedad, descripcion: NOTAS_ORIGEN[variedad] };
}

function mapearProducto(fila: ProductoConPrecio): ProductoGraphQL {
  return {
    id: String(fila.id),
    tipo: TIPOS_GQL[fila.tipo],
    nombre: fila.nombre,
    tamanio: fila.tamano,
    gramosCafe: fila.gramos,
    precio: fila.precio,
    variedad: mapearVariedad(fila.variedad),
  };
}

export const catalogoResolvers: Resolvers = {
  Query: {
    productos: async (_parent, args) => {
      const filtro = validarFiltro(args.filtro);
      const filtros: FiltrosCatalogo = {};

      if (filtro.tipo) filtros.tipo = TIPOS_DB[filtro.tipo];
      if (filtro.origen) filtros.variedad = filtro.origen;
      if (filtro.texto) filtros.q = filtro.texto;
      if (filtro.precioMax !== null && filtro.precioMax !== undefined) {
        filtros.precioMax = filtro.precioMax;
      }

      const filas = await catalogoService.listar(filtros);
      return filas.map(mapearProducto);
    },
    producto: async (_parent, args: QueryProductoArgs) => {
      const id = validarId(args.id);
      const fila = await catalogoService.obtener(id);
      return fila === null ? null : mapearProducto(fila);
    },
  },
};
