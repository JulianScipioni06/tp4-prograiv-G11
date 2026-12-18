import type { Request, Response } from 'express';
import { obtenerSesion } from '../middleware/sesion';
﻿import type { Request, Response } from 'express';
import { crearLoaders, type Loaders } from './loaders';

export interface UsuarioSesion {
  id: number;
  usuario: string;
  rol: 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE';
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

export async function crearContexto(
  req: Request,
  res: Response
): Promise<ContextoGraphQL> {
    const cargada = obtenerSesion(req);
    const sesion = (req as Request & { usuario?: UsuarioSesionExpress }).usuario ??
      (cargada?.usuario as UsuarioSesionExpress | undefined);
    if (!sesion) return { req, res, usuario: null };

    const nombre = sesion.usuario ?? sesion.username ?? '';
    const rol = sesion.rol.toUpperCase();
    const roles = ['ADMIN', 'BARISTA', 'MOZO', 'CLIENTE'] as const;
    const rolValido = roles.find((valor) => valor === rol);

    return {
        req,
        res,
        usuario: {
            id: sesion.id,
            usuario: nombre,
            rol: rolValido ?? 'CLIENTE',
        },
    };
}
  const usuario = (req as Request & { usuario?: UsuarioSesion }).usuario ?? null;

  return {
    req,
    res,
    usuario,
    loaders: crearLoaders(),
  };
}
