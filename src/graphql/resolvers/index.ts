import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Resolvers } from '../generated/types';
import { catalogoResolvers } from './catalogo.resolver';
import { sesionResolvers } from './sesion.resolver';
import { resenasResolver } from './resenas.resolver';
import { exigirSesion, validarPaginacion } from '../seguridad';
import type { ContextoGraphQL } from '../contexto';
import type { PedidoGql } from '../loaders';
import * as db from '../../db';
import * as usuariosService from '../../services/usuarios.service';
import * as reportesService from '../../services/reportes.service';
import * as pedidosService from '../../services/pedidos.service';
import type { Rol as RolDb } from '../../tipos';

const mesaIdSchema = z.coerce.number().int().positive({
  message: 'El id de mesa debe ser un entero positivo.',
});

const productoIdSchema = z.coerce.number().int().positive({
  message: 'El id del producto debe ser un entero positivo.',
});

const idPositivoSchema = z
  .string()
  .regex(/^[1-9]\d*$/, { message: 'El id debe ser un entero positivo.' });

const usuarioIdSchema = z.coerce.number().int().positive({
  message: 'El id de usuario debe ser un entero positivo.',
});

const ROLES_DB: Record<string, RolDb> = {
  ADMIN: 'admin',
  BARISTA: 'barista',
  MOZO: 'mozo',
  CLIENTE: 'cliente',
};

const ROLES_GQL: Record<RolDb, 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE'> = {
  admin: 'ADMIN',
  barista: 'BARISTA',
  mozo: 'MOZO',
  cliente: 'CLIENTE',
};

const HOSTS_PERMITIDOS = new Set(['localhost', '127.0.0.1', 'db']);

const esquemaFechasReporte = z
  .object({
    desde: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha "desde" debe tener formato YYYY-MM-DD.')
      .optional(),
    hasta: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha "hasta" debe tener formato YYYY-MM-DD.')
      .optional(),
  })
  .superRefine((valor, ctx) => {
    if (valor.desde && valor.hasta && valor.desde > valor.hasta) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'El rango de fechas es inválido: "desde" no puede ser mayor que "hasta".',
        path: ['desde'],
      });
    }
  });

function errorBadUserInput(mensaje: string): GraphQLError {
  return new GraphQLError(mensaje, { extensions: { code: 'BAD_USER_INPUT' } });
}

function validarEnteroPositivo(schema: z.ZodType<number>, valor: unknown): number {
  const resultado = schema.safeParse(valor);
  if (!resultado.success) {
    const mensaje = resultado.error.issues[0]?.message ?? 'El valor indicado no es válido.';
    throw errorBadUserInput(mensaje);
  }
  return resultado.data;
}

type PedidoParent = {
  __typename?: 'Pedido';
  id: string;
  mesaId: number | null;
  estado: PedidoGql['estado'];
  total: number;
  creadoEn: string;
  items: Array<{ productoId: number; cantidad: number; subtotal: number }>;
};

type ItemPedidoParent = {
  __typename?: 'ItemPedido';
  productoId: number;
  cantidad: number;
  subtotal: number;
};

function mapearPedido(pedido: PedidoGql): PedidoParent {
  return {
    id: pedido.id,
    estado: pedido.estado,
    total: pedido.total,
    creadoEn: pedido.creadoEn,
    mesaId: pedido.mesaId,
    items: pedido.items,
  };
}

interface PedidoRow {
  id: number | string;
  mesa: string | number | null;
  estado: string;
  total: number | string;
  creado_en: Date | string;
}

interface PedidoItemRow {
  pedido_id: number | string;
  producto_id: number | string;
  cantidad: number | string;
  precio_unitario: number | string;
}

const ESTADO_A_GRAPHQL: Record<string, PedidoGql['estado']> = {
  abierto: 'PENDIENTE',
  pendiente: 'PENDIENTE',
  preparando: 'EN_PREPARACION',
  en_preparacion: 'EN_PREPARACION',
  listo: 'LISTO',
  entregado: 'ENTREGADO',
  cancelado: 'CANCELADO',
};

const ESTADO_A_DB: Record<PedidoGql['estado'], string> = {
  PENDIENTE: 'abierto',
  EN_PREPARACION: 'preparando',
  LISTO: 'listo',
  ENTREGADO: 'entregado',
  CANCELADO: 'cancelado',
};

const TRANSICIONES_VALIDAS: Record<string, string[]> = {
  abierto: ['preparando', 'cancelado'],
  preparando: ['listo'],
  listo: ['entregado'],
  entregado: [],
  cancelado: [],
};

function normalizarEstadoDb(estado: string): string {
  const e = estado.trim().toLowerCase();
  if (e === 'pendiente') return 'abierto';
  if (e === 'en_preparacion') return 'preparando';
  return e;
}

function errorNotFound(mensaje: string): GraphQLError {
  return new GraphQLError(mensaje, { extensions: { code: 'NOT_FOUND' } });
}

export const resolvers: Resolvers<ContextoGraphQL> = {
  ...catalogoResolvers,
  ...sesionResolvers,
  ...resenasResolver,
  Query: {
    ...catalogoResolvers.Query,
    ...sesionResolvers.Query,
    ...resenasResolver.Query,
    producto: async (_parent: unknown, args: { id: string }, context: ContextoGraphQL) => {
      const id = validarEnteroPositivo(productoIdSchema, args.id);
      const producto = await context.loaders.productosPorId.load(id);
      return producto;
    },
    pedido: async (_parent: unknown, args: { id: string }, context: ContextoGraphQL) => {
      const parsed = idPositivoSchema.safeParse(args.id);
      if (!parsed.success) {
        throw errorBadUserInput('El id del pedido debe ser un entero positivo.');
      }
      const id = Number(parsed.data);
      const pedido = await pedidosService.obtenerPedidoGraphQL(id);
      if (!pedido) return null;
      return mapearPedido({
        id: String(pedido.id),
        mesaId: pedido.mesa === null || pedido.mesa === '' ? null : Number(pedido.mesa),
        estado: ESTADO_A_GRAPHQL[String(pedido.estado)] ?? 'PENDIENTE',
        total: Number(pedido.total),
        creadoEn: new Date(pedido.creado_en).toISOString(),
        items: (pedido.items ?? []).map((item) => ({
          productoId: Number(item.producto_id),
          cantidad: Number(item.cantidad),
          subtotal: Number(item.cantidad) * Number(item.precio_unitario),
        })),
      });
    },
    pedidos: async (
      _parent: unknown,
      args: { mesaId?: number | null; estado?: PedidoGql['estado'] | null; paginacion?: { first?: number | null; offset?: number | null } | null },
      context: ContextoGraphQL
    ) => {
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const paginacion = validarPaginacion(args.paginacion ?? {});
      let mesa: string | undefined;
      if (args.mesaId !== null && args.mesaId !== undefined) {
        const mesaId = validarEnteroPositivo(mesaIdSchema, args.mesaId);
        mesa = String(mesaId);
      }
      const { rows } = await db.query<PedidoRow>('SELECT * FROM pedidos ORDER BY id DESC');
      let filtradas = rows;
      if (mesa !== undefined) {
        filtradas = filtradas.filter((r) => String(r.mesa) === mesa);
      }
      if (args.estado) {
        const estadoDb = ESTADO_A_DB[args.estado];
        filtradas = filtradas.filter((r) => normalizarEstadoDb(String(r.estado)) === estadoDb);
      }
      const pagina = filtradas.slice(paginacion.offset, paginacion.offset + paginacion.first);
      const ids = pagina.map((r) => Number(r.id));

      const itemsPorPedido = new Map<number, Array<{ productoId: number; cantidad: number; subtotal: number }>>();
      if (ids.length > 0) {
        const { rows: itemsRows } = await db.query<PedidoItemRow>(
          `SELECT pedido_id, producto_id, cantidad, precio_unitario
           FROM pedido_items
           WHERE pedido_id = ANY($1::int[])`,
          [ids]
        );
        for (const item of itemsRows) {
          const pedidoId = Number(item.pedido_id);
          const actuales = itemsPorPedido.get(pedidoId) ?? [];
          const cantidad = Number(item.cantidad);
          const precioUnitario = Number(item.precio_unitario);
          actuales.push({
            productoId: Number(item.producto_id),
            cantidad,
            subtotal: cantidad * precioUnitario,
          });
          itemsPorPedido.set(pedidoId, actuales);
        }
      }

      return pagina.map((row) => {
        const pedido: PedidoGql = {
          id: String(row.id),
          mesaId: row.mesa === null || row.mesa === '' ? null : Number(row.mesa),
          estado: ESTADO_A_GRAPHQL[normalizarEstadoDb(String(row.estado))] ?? 'PENDIENTE',
          total: Number(row.total),
          creadoEn: new Date(row.creado_en).toISOString(),
          items: itemsPorPedido.get(Number(row.id)) ?? [],
        };
        return mapearPedido(pedido);
      });
    },
    usuarios: async (_parent: unknown, _args: unknown, context: ContextoGraphQL) => {
      exigirSesion(context, 'ADMIN');
      const usuarios = await usuariosService.listar();
      return usuarios.map((usuario) => ({
        id: String(usuario.id),
        usuario: usuario.username,
        rol: ROLES_GQL[usuario.rol],
      }));
    },
    reportePorOrigen: async (
      _parent: unknown,
      args: { desde?: string | null; hasta?: string | null },
      context: ContextoGraphQL
    ) => {
      exigirSesion(context, 'ADMIN');
      const parsed = esquemaFechasReporte.safeParse({
        desde: args.desde ?? undefined,
        hasta: args.hasta ?? undefined,
      });
      if (!parsed.success) {
        const mensaje = parsed.error.issues[0]?.message ?? 'Las fechas indicadas no son válidas.';
        throw errorBadUserInput(mensaje);
      }
      const desde = parsed.data.desde ? new Date(`${parsed.data.desde}T00:00:00.000Z`) : undefined;
      const hasta = parsed.data.hasta ? new Date(`${parsed.data.hasta}T23:59:59.999Z`) : undefined;
      const filas = await reportesService.reportePorOrigen(desde, hasta);
      return filas.map((fila) => ({
        origen: String(fila.origen),
        unidades: Number(fila.unidades),
        facturado: Number(fila.facturado),
      }));
    },
  } as unknown as Resolvers<ContextoGraphQL>['Query'],
  Mutation: {
    ...sesionResolvers.Mutation,
    ...resenasResolver.Mutation,
    crearPedido: (async (
      _parent: unknown,
      args: { input: { mesaId?: number | null; items: Array<{ productoId: string; cantidad: number }> } },
      _context: ContextoGraphQL
    ) => {
      const inputSchema = z.object({
        mesaId: z.number().int().positive({ message: 'El id de mesa debe ser un entero positivo.' }).nullable().optional(),
        items: z.array(z.object({
          productoId: z.coerce.number().int().positive({ message: 'El id del producto debe ser un entero positivo.' }),
          cantidad: z.number().int().min(1, { message: 'La cantidad debe ser mayor a 0.' }).max(20, { message: 'La cantidad máxima por ítem es 20.' }),
        })).min(1, { message: 'El pedido debe incluir al menos un ítem.' }).max(20, { message: 'El pedido no puede tener más de 20 ítems.' }),
      }).strict();

      const parsed = inputSchema.safeParse(args.input ?? {});
      if (!parsed.success) {
        const mensaje = parsed.error.issues[0]?.message ?? 'Los datos del pedido no son válidos.';
        throw errorBadUserInput(mensaje);
      }
      try {
        const creado = await pedidosService.crearPedidoGraphQL({
          mesaId: parsed.data.mesaId ?? null,
          items: parsed.data.items.map((item) => ({ productoId: item.productoId, cantidad: item.cantidad })),
        });
        return mapearPedido({
          id: String(creado.id),
          mesaId: creado.mesaId,
          estado: creado.estado,
          total: creado.total,
          creadoEn: creado.creadoEn,
          items: creado.items,
        });
      } catch (error) {
        if (error instanceof pedidosService.ErrorPedidoNegocio) {
          throw errorBadUserInput(error.message);
        }
        throw error;
      }
    }) as unknown as NonNullable<Resolvers<ContextoGraphQL>['Mutation']>['crearPedido'],
    cambiarEstadoPedido: (async (
      _parent: unknown,
      args: { id: string; estado: PedidoGql['estado'] },
      context: ContextoGraphQL
    ) => {
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const parsedId = idPositivoSchema.safeParse(args.id);
      if (!parsedId.success) {
        throw errorBadUserInput('El id del pedido debe ser un entero positivo.');
      }
      const id = Number(parsedId.data);
      const estadoDestinoDb = ESTADO_A_DB[args.estado];
      if (!estadoDestinoDb) {
        throw errorBadUserInput('El estado indicado no es válido.');
      }

      const actual = await pedidosService.obtenerPedidoGraphQL(id);
      if (!actual) {
        throw errorNotFound('Pedido no encontrado.');
      }

      const estadoActualDb = normalizarEstadoDb(String(actual.estado));
      const permitidos = TRANSICIONES_VALIDAS[estadoActualDb] ?? [];
      if (!permitidos.includes(estadoDestinoDb)) {
        throw errorBadUserInput('La transición de estado no es válida.');
      }

      const actualizado = await pedidosService.cambiarEstado(id, estadoDestinoDb);
      if (!actualizado) {
        throw errorNotFound('Pedido no encontrado.');
      }

      const completo = await pedidosService.obtenerPedidoGraphQL(id);
      if (!completo) {
        throw errorNotFound('Pedido no encontrado.');
      }
      return mapearPedido({
        id: String(completo.id),
        mesaId: completo.mesa === null || completo.mesa === '' ? null : Number(completo.mesa),
        estado: ESTADO_A_GRAPHQL[normalizarEstadoDb(String(completo.estado))] ?? 'PENDIENTE',
        total: Number(completo.total),
        creadoEn: new Date(completo.creado_en).toISOString(),
        items: (completo.items ?? []).map((item) => ({
          productoId: Number(item.producto_id),
          cantidad: Number(item.cantidad),
          subtotal: Number(item.cantidad) * Number(item.precio_unitario),
        })),
      });
    }) as unknown as NonNullable<Resolvers<ContextoGraphQL>['Mutation']>['cambiarEstadoPedido'],
    cambiarRol: async (
      _parent: unknown,
      args: { usuarioId: string; rol: string },
      context: ContextoGraphQL
    ) => {
      exigirSesion(context, 'ADMIN');
      const usuarioId = validarEnteroPositivo(usuarioIdSchema, args.usuarioId);
      const rolDb = ROLES_DB[args.rol];
      if (!rolDb) {
        throw errorBadUserInput('El rol indicado no es válido.');
      }
      if (context.usuario?.id === usuarioId) {
        throw errorBadUserInput('No podés cambiar tu propio rol.');
      }
      const actualizado = await usuariosService.cambiarRol(usuarioId, rolDb);
      if (!actualizado) {
        throw new GraphQLError('El usuario indicado no existe.', {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      return {
        id: String(actualizado.id),
        usuario: actualizado.username,
        rol: ROLES_GQL[actualizado.rol],
      };
    },
    probarConexion: async (_parent: unknown, args: { host: string }, context: ContextoGraphQL) => {
      exigirSesion(context, 'ADMIN');
      const host = args.host.trim();
      if (!host || !HOSTS_PERMITIDOS.has(host)) {
        throw errorBadUserInput('El host indicado no está permitido.');
      }
      return host === 'localhost' || host === '127.0.0.1' || host === 'db';
    },
  },
  Pedido: {
    mesa: async (parent: PedidoParent, _args: unknown, context: ContextoGraphQL) => {
      const mesaId = parent.mesaId;
      if (mesaId === null || mesaId === undefined) return null;
      const id = validarEnteroPositivo(mesaIdSchema, mesaId);
      return context.loaders.mesasPorId.load(id);
    },
    items: (parent: PedidoParent) => {
      return parent.items.map((item) => ({
        cantidad: item.cantidad,
        subtotal: item.subtotal,
        productoId: item.productoId,
      }));
    },
  } as unknown as Resolvers<ContextoGraphQL>['Pedido'],
  Mesa: {
    pedidos: async (parent: { id: string }, args: { estado?: PedidoGql['estado'] | null; paginacion?: { first?: number | null; offset?: number | null } | null }, context: ContextoGraphQL) => {
      exigirSesion(context, 'ADMIN', 'BARISTA', 'MOZO');
      const paginacion = validarPaginacion(args.paginacion ?? {});
      const estado = args.estado ?? null;
      const mesaId = validarEnteroPositivo(mesaIdSchema, parent.id);
      const pedidos = await context.loaders.pedidosPorMesa.load({
        mesaId,
        estado,
        first: paginacion.first,
        offset: paginacion.offset,
      });
      return pedidos.map(mapearPedido);
    },
  } as unknown as Resolvers<ContextoGraphQL>['Mesa'],
  ItemPedido: {
    producto: async (parent: ItemPedidoParent, _args: unknown, context: ContextoGraphQL) => {
      const id = validarEnteroPositivo(productoIdSchema, parent.productoId);
      const producto = await context.loaders.productosPorId.load(id);
      if (!producto) {
        throw new GraphQLError('El producto indicado no existe.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return producto;
    },
  } as unknown as Resolvers<ContextoGraphQL>['ItemPedido'],
};
