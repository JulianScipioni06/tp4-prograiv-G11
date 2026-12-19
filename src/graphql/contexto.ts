import type { Request, Response } from 'express';
import { obtenerSesion } from '../middleware/sesion';
import { crearLoaders, type Loaders } from './loaders';

export interface UsuarioSesion {
  id: number;
  usuario: string;
  rol: 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE';
  nombre?: string;
}

interface UsuarioSesionExpress {
  id: number;
  username?: string;
  usuario?: string;
  rol: string;
}

export interface ContextoGraphQL {
  req: Request;
  res: Response;
  usuario: UsuarioSesion | null;
  loaders: Loaders;
  errorSesion?: unknown;
}

const ROLES: Record<string, UsuarioSesion['rol']> = {
  admin: 'ADMIN',
  barista: 'BARISTA',
  mozo: 'MOZO',
  cliente: 'CLIENTE',
};

function mapearRol(rol: string): UsuarioSesion['rol'] | null {
  return ROLES[rol] ?? null;
}

const ROLES = ['ADMIN', 'BARISTA', 'MOZO', 'CLIENTE'] as const;

export async function crearContexto(
  req: Request,
  res: Response
): Promise<ContextoGraphQL> {
  let usuario: UsuarioSesion | null = null;
  let errorSesion: unknown;

  try {
    const sesion = obtenerSesion(req);
    if (sesion) {
      const rol = mapearRol(sesion.usuario.rol);
      if (rol) {
        usuario = {
          id: sesion.usuario.id,
          usuario: sesion.usuario.username,
          rol,
        };
      }
    }
  } catch (error) {
    errorSesion = error;
  }

  return {
    req,
    res,
    usuario: {
      id: sesion.id,
      usuario: sesion.usuario ?? sesion.username ?? '',
      rol: rol ?? 'CLIENTE',
    },
    loaders: crearLoaders(),
    errorSesion,
  };
}
