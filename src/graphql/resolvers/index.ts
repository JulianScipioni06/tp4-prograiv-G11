import { lookup as lookupDns } from 'node:dns/promises';
import { GraphQLError } from 'graphql';
import { z } from 'zod';

import { crearSesion, destruirSesion } from '../../middleware/sesion';
import * as catalogo from '../../services/catalogo.service';
import * as comentarios from '../../services/comentarios.service';
import * as pedidos from '../../services/pedidos.service';
import * as reportes from '../../services/reportes.service';
import * as usuarios from '../../services/usuarios.service';
import type { Rol } from '../../tipos';
import type { ContextoGraphQL } from '../contexto';
import type { Resolvers, ResolversParentTypes } from '../generated/types';
import { crearLoaders } from '../loaders';
import {
  aErrorGraphQL,
  exigirSesion,
  limpiarIntentosLogin,
  validarPaginacion,
  verificarLimiteLogin,
} from '../seguridad';
import { catalogoResolvers } from './catalogo.resolver';
import { resenasResolver } from './resenas.resolver';

const HOSTS_PERMITIDOS = new Set(['localhost', '127.0.0.1', 'db']);

function errorCodigo(
  mensaje: string,
  code: 'BAD_USER_INPUT' | 'NOT_FOUND' | 'UNAUTHENTICATED' | 'FORBIDDEN'
): GraphQLError {
  return new GraphQLError(mensaje, { extensions: { code } });
}

function paginar<T>(filas: T[], paginacion: unknown): T[] {
  const { first, offset } = validarPaginacion(paginacion);
  return filas.slice(offset, offset + first);
}

function estadoServicio(valor?: string | null): string | undefined {
  if (!valor) return undefined;
  const mapa: Record<string, string> = {
    PENDIENTE: 'abierto',
    EN_PREPARACION: 'preparando',
    LISTO: 'listo',
    ENTREGADO: 'entregado',
    CANCELADO: 'cancelado',
  };
  return mapa[valor] ?? valor.toLowerCase();
}

function genero(tipo: string | null | undefined): string {
  return (tipo ?? '').toLowerCase();
}

function enRango(texto: string, min: number, max: number): boolean {
  return texto.length >= min && texto.length <= max;
}

function aEntero(valor: string): number {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < 1) {
    throw errorCodigo('El id debe ser un entero positivo.', 'BAD_USER_INPUT');
  }
  return numero;
}

const esquemaLogin = z.object({
  usuario: z.string().trim().min(1, 'El usuario es obligatorio.'),
  contrasena: z.string().min(1, 'La contraseña es obligatoria.'),
});

const esquemaResena = z.object({
  texto: z.string().trim().min(1, 'El texto es obligatorio.').max(1000),
  puntaje: z.number().int().min(1).max(5),
});

const esquemaCambioRol = z.object({
  usuarioId: z
    .string()
    .regex(/^\d+$/, 'El id del usuario debe ser un entero positivo.')
    .refine((valor) => Number(valor) > 0, 'El id del usuario debe ser un entero positivo.'),
  rol: z.enum(['ADMIN', 'BARISTA', 'MOZO', 'CLIENTE']),
});

const esquemaFechaIso = z
  .string()
  .refine((valor) => !Number.isNaN(Date.parse(valor)), 'La fecha debe tener formato ISO.');

const esquemaReporte = z
  .object({
    desde: esquemaFechaIso.nullable().optional(),
    hasta: esquemaFechaIso.nullable().optional(),
  })
  .refine(
    ({ desde, hasta }) =>
      !desde || !hasta || Date.parse(desde) <= Date.parse(hasta),
    'La fecha desde no puede ser posterior a la fecha hasta.'
  );

const esquemaPedido = z.object({
  mesaId: z.number().int().min(1).optional(),
  items: z
    .array(
      z.object({
        productoId: z.string().regex(/^\d+$/),
        cantidad: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(30),
});

const esquemaHost = z.object({
  host: z
    .string()
    .trim()
    .min(1, 'El host es obligatorio.')
    .max(255, 'El host es demasiado largo.')
    .refine((host) => HOSTS_PERMITIDOS.has(host), 'El host no está permitido.'),
});

function validar<T>(esquema: z.ZodType<T>, valor: unknown): T {
  const resultado = esquema.safeParse(valor);
  if (!resultado.success) throw aErrorGraphQL(resultado.error);
  return resultado.data;
}

function fechaFin(valor: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    return new Date(`${valor}T23:59:59.999Z`);
  }
  return new Date(valor);
}

function formatearResena(resena: {
  id: number;
  autor: string | null;
  texto: string | null;
  calificacion: number | null;
}) {
  return {
    id: String(resena.id),
    autor: resena.autor ?? 'Anónimo',
    texto: resena.texto ?? '',
    puntaje: resena.calificacion ?? 0,
    creadaEn: new Date().toISOString(),
  };
}

function formatearPedido(pedido: {
  id: number;
  mesa: string | null;
  estado: string;
  total: number | string;
  creado_en: Date;
}) {
  const estado = pedido.estado.toUpperCase().replace(/ABIERTO/, 'PENDIENTE');
  return {
    id: String(pedido.id),
    mesa: pedido.mesa
      ? { id: pedido.mesa, numero: Number(pedido.mesa), pedidos: [] as never[] }
      : null,
    estado: estado as
      | 'PENDIENTE'
      | 'EN_PREPARACION'
      | 'LISTO'
      | 'ENTREGADO'
      | 'CANCELADO',
    total: Number(pedido.total),
    creadoEn: pedido.creado_en.toISOString(),
    items: [] as never[],
  };
}

type ItemPedidoPadre = {
  productoId: string;
  cantidad: number;
  subtotal: number;
};

type PedidoParentRuntime = ResolversParentTypes['Pedido'] & {
  mesaId?: number | null;
  mesa?: { id?: string | number | null } | null;
  items?: Array<
    | ItemPedidoPadre
    | (ResolversParentTypes['ItemPedido'] & {
        productoId?: string | number;
        producto?: { id?: string | number | null };
      })
  >;
};

type ItemPedidoParentRuntime = ResolversParentTypes['ItemPedido'] & {
  productoId?: string | number;
  producto?: { id?: string | number | null } | null;
};

function comoItemPedidoParent(item: ItemPedidoPadre): ResolversParentTypes['ItemPedido'] {
  return item as unknown as ResolversParentTypes['ItemPedido'];
}

function comoMesaParent(mesa: { id: string; numero: number }): ResolversParentTypes['Mesa'] {
  return mesa as unknown as ResolversParentTypes['Mesa'];
}

function comoProductoParent(producto: {
  id: string;
  tipo: 'EXPRESO' | 'FILTRADO' | 'PASTELERIA';
  nombre: string;
  tamanio?: string | null;
  gramosCafe?: number | null;
  variedad?: { nombre: string; descripcion: string } | null;
  precio: number;
}): ResolversParentTypes['Producto'] {
  return producto as unknown as ResolversParentTypes['Producto'];
}

function leerMesaId(parent: ResolversParentTypes['Pedido']): number | null {
  const valor = parent as PedidoParentRuntime;
  if (typeof valor.mesaId === 'number' && Number.isInteger(valor.mesaId) && valor.mesaId > 0) {
    return valor.mesaId;
  }
  if (valor.mesaId === null) {
    return null;
  }

  const idMesa = valor.mesa?.id;
  if (typeof idMesa === 'number' && Number.isInteger(idMesa) && idMesa > 0) {
    return idMesa;
  }
  if (typeof idMesa === 'string' && /^\d+$/.test(idMesa)) {
    return Number(idMesa);
  }
  return null;
}

function leerItems(parent: ResolversParentTypes['Pedido']): ItemPedidoPadre[] {
  const valor = parent as PedidoParentRuntime;
  if (!Array.isArray(valor.items)) {
    return [];
  }

  return valor.items.flatMap((item) => {
    const productoId = leerProductoId(item as unknown as ResolversParentTypes['ItemPedido']);
    if (!Number.isInteger(productoId) || productoId <= 0) {
      return [];
    }
    return [
      {
        productoId: String(productoId),
        cantidad: item.cantidad,
        subtotal: item.subtotal,
      },
    ];
  });
}

function leerProductoId(parent: ResolversParentTypes['ItemPedido']): number {
  const valor = parent as ItemPedidoParentRuntime;
  if (
    typeof valor.productoId === 'number' &&
    Number.isInteger(valor.productoId) &&
    valor.productoId > 0
  ) {
    return valor.productoId;
  }
  if (typeof valor.productoId === 'string' && /^\d+$/.test(valor.productoId)) {
    return Number(valor.productoId);
  }

  const idProducto = valor.producto?.id;
  if (typeof idProducto === 'number' && Number.isInteger(idProducto) && idProducto > 0) {
    return idProducto;
  }
  if (typeof idProducto === 'string' && /^\d+$/.test(idProducto)) {
    return Number(idProducto);
  }
  return NaN;
}

export const resolvers: Resolvers = {
  ...catalogoResolvers,
  Query: {
    ...catalogoResolvers.Query,
    ...resenasResolver.Query,
    yo: (_parent, _args, context) => {
      if (!context.usuario) return null;
      return {
        id: String(context.usuario.id),
        usuario: context.usuario.usuario,
        rol: context.usuario.rol.toUpperCase() as 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE',
      };
    },

    productos: async (_parent, args, context) => {
      validarPaginacion(args.paginacion);
      exigirSesion(context);
      const filtro = args.filtro ?? {};
      const filtros: { q?: string; variedad?: string } = {};
      if (filtro.texto) filtros.q = filtro.texto;
      if (filtro.origen) filtros.variedad = filtro.origen;
      if (filtro.tipo) filtros.q = filtros.q ?? genero(filtro.tipo as string | null | undefined);
      const productos = await catalogo.listar(filtros);
      return paginar(productos, args.paginacion).map((producto) => ({
        id: String(producto.id),
        tipo: genero(producto.tipo as string | null | undefined) as 'EXPRESO' | 'FILTRADO' | 'PASTELERIA',
        nombre: producto.nombre,
        tamanio: producto.tamano ?? null,
        gramosCafe: producto.gramos ?? null,
        variedad: producto.variedad
          ? { nombre: producto.variedad, descripcion: producto.descripcion ?? '' }
          : null,
        precio: producto.precio,
      }));
    },

    producto: async (_parent, args, context) => {
      exigirSesion(context);
      const id = aEntero(args.id);
      const producto = await catalogo.obtener(id);
      if (!producto) return null;
      return {
        id: String(producto.id),
        tipo: genero(producto.tipo as string | null | undefined) as 'EXPRESO' | 'FILTRADO' | 'PASTELERIA',
        nombre: producto.nombre,
        tamanio: producto.tamano ?? null,
        gramosCafe: producto.gramos ?? null,
        variedad: producto.variedad
          ? { nombre: producto.variedad, descripcion: producto.descripcion ?? '' }
          : null,
        precio: producto.precio,
      };
    },

    pedido: async (_parent, args, context) => {
      exigirSesion(context);
      const pedido = await pedidos.obtenerConItems(aEntero(args.id));
      return pedido ? formatearPedido(pedido) : null;
    },

    pedidos: async (_parent, args, context) => {
      validarPaginacion(args.paginacion);
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const mesa = args.mesaId === null || args.mesaId === undefined
        ? undefined
        : String(args.mesaId);
      const lista = await pedidos.listar(mesa);
      const estado = estadoServicio(args.estado);
      const filtrados = estado ? lista.filter((p) => p.estado === estado) : lista;
      return paginar(filtrados, args.paginacion).map(formatearPedido);
    },

    resenas: async (_parent, args, context) => {
      validarPaginacion(args.paginacion);
      exigirSesion(context);
      const lista = await comentarios.listar();
      return paginar(lista, args.paginacion).map(formatearResena);
    },

    reportePorOrigen: async (_parent, args, context) => {
      exigirSesion(context, 'ADMIN');
      const datos = validar(esquemaReporte, args);
      const desde = datos.desde ? new Date(datos.desde) : undefined;
      const hasta = datos.hasta ? fechaFin(datos.hasta) : undefined;
      const filas = await reportes.reportePorOrigen(desde, hasta);
      return filas.map((fila) => ({
        origen: fila.origen,
        unidades: Number(fila.unidades),
        facturado: Number(fila.facturado),
      }));
    },

    usuarios: async (_parent, args, context) => {
      validarPaginacion(args.paginacion);
      exigirSesion(context, 'ADMIN');
      const lista = await usuarios.listar();
      return paginar(lista, args.paginacion).map((usuario) => ({
        id: String(usuario.id),
        usuario: usuario.username,
        rol: usuario.rol.toUpperCase() as 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE',
      }));
    },
  },

  Mesa: {
    pedidos: async (parent, args, context) => {
      validarPaginacion(args.paginacion);
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const lista = await pedidos.listar(String(parent.id));
      const estado = estadoServicio(args.estado);
      const filtrados = estado ? lista.filter((p) => p.estado === estado) : lista;
      return paginar(filtrados, args.paginacion).map(formatearPedido);
    },
  },

  Mutation: {
    login: async (_parent, args, context: ContextoGraphQL) => {
      const datos = validar(esquemaLogin, args);
      verificarLimiteLogin(context.req, datos.usuario);

      const usuario = await usuarios.autenticar(datos.usuario, datos.contrasena);
      if (!usuario) {
        throw errorCodigo('Usuario o contraseña incorrectos.', 'UNAUTHENTICATED');
      }
      limpiarIntentosLogin(context.req, datos.usuario);
      crearSesion(context.req, context.res, {
        id: usuario.id,
        username: usuario.username,
        rol: usuario.rol,
        nombre: usuario.nombre,
      });
      return {
        id: String(usuario.id),
        usuario: usuario.username,
        rol: usuario.rol.toUpperCase() as 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE',
      };
    },

    logout: (_parent, _args, context) => {
      exigirSesion(context);
      destruirSesion(context.req);
      return true;
    },

    crearPedido: async (_parent, args, context) => {
      exigirSesion(context);
      const datos = validar(esquemaPedido, args.input);
      const pedido = await pedidos.crear({
        mesa: String(datos.mesaId ?? 1),
        cliente: context.usuario?.usuario ?? 'cliente',
        items: datos.items.map((item) => ({
          productoId: aEntero(item.productoId),
          cantidad: item.cantidad,
        })),
      });
      if (!pedido) throw errorCodigo('No se pudo crear el pedido.', 'NOT_FOUND');
      return formatearPedido(pedido);
    },

    cambiarEstadoPedido: async (_parent, args, context) => {
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const id = aEntero(args.id);
      const estado = estadoServicio(args.estado) ?? args.estado.toLowerCase();
      const pedido = await pedidos.cambiarEstado(id, estado);
      if (!pedido) throw errorCodigo('Pedido no encontrado.', 'NOT_FOUND');
      return formatearPedido(pedido);
    },

    crearResena: async (_parent, args, context) => {
      exigirSesion(context);
      const datos = validar(esquemaResena, args);
      if (!enRango(datos.texto, 1, 1000)) {
        throw errorCodigo('El texto de la reseña es demasiado largo.', 'BAD_USER_INPUT');
      }
      const resena = await comentarios.crear({
        autor: context.usuario?.usuario ?? 'Anónimo',
        texto: datos.texto,
        calificacion: datos.puntaje,
      });
      return formatearResena(resena);
    },

    cambiarRol: async (_parent, args, context) => {
      exigirSesion(context, 'ADMIN');
      const datos = validar(esquemaCambioRol, args);
      const usuarioId = Number(datos.usuarioId);
      if (context.usuario && usuarioId === context.usuario.id) {
        throw errorCodigo('No podés cambiar tu propio rol.', 'BAD_USER_INPUT');
      }
      const rol = datos.rol.toLowerCase() as Rol;
      const usuario = await usuarios.cambiarRol(usuarioId, rol);
      if (!usuario) throw errorCodigo('El usuario indicado no existe.', 'NOT_FOUND');
      return {
        id: String(usuario.id),
        usuario: usuario.username,
        rol: usuario.rol.toUpperCase() as 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE',
      };
    },

    probarConexion: async (_parent, args, context) => {
      exigirSesion(context, 'ADMIN');
      const datos = validar(esquemaHost, args);
      try {
        await lookupDns(datos.host);
        return true;
      } catch {
        return false;
      }
    },
  },

  Pedido: {
    mesa: async (parent, _args, context) => {
      const mesaId = leerMesaId(parent);
      if (mesaId === null) {
        return null;
      }

      const loaders = (context as Partial<ContextoGraphQL>).loaders ?? crearLoaders();
      const mesa = await loaders.mesasPorId.load(mesaId);
      if (!mesa) {
        return null;
      }

      return comoMesaParent({ id: mesa.id, numero: mesa.numero });
    },
    items: (parent) => {
      return leerItems(parent).map(comoItemPedidoParent);
    },
  },

  ItemPedido: {
    producto: async (parent, _args, context) => {
      const productoId = leerProductoId(parent);
      if (!Number.isInteger(productoId) || productoId <= 0) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const loaders = (context as Partial<ContextoGraphQL>).loaders ?? crearLoaders();
      const producto = await loaders.productosPorId.load(productoId);
      if (!producto) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      return comoProductoParent(producto);
    },
  },
};