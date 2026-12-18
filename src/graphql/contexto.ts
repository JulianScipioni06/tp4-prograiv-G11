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
}

const ROLES = ['ADMIN', 'BARISTA', 'MOZO', 'CLIENTE'] as const;

export async function crearContexto(
  req: Request,
  res: Response
): Promise<ContextoGraphQL> {
  const sesion =
    (req as Request & { usuario?: UsuarioSesionExpress }).usuario ??
    (obtenerSesion(req)?.usuario as UsuarioSesionExpress | undefined);

  if (!sesion) {
    return { req, res, usuario: null, loaders: crearLoaders() };
  }

  const rol = ROLES.find((valor) => valor === sesion.rol.toUpperCase());

  return {
    req,
    res,
    usuario: {
      id: sesion.id,
      usuario: sesion.usuario ?? sesion.username ?? '',
      rol: rol ?? 'CLIENTE',
    },
    loaders: crearLoaders(),
  };
}
