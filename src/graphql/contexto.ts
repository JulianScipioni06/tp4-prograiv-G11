import type { Request, Response } from 'express';

export interface UsuarioSesion {
    id: number;
    usuario: string;
    rol: 'ADMIN' | 'BARISTA' | 'MOZO' | 'CLIENTE';
}

export interface ContextoGraphQL {
    req: Request;
    res: Response;
    usuario: UsuarioSesion | null;
}

export async function crearContexto(
    req: Request,
    res: Response
): Promise<ContextoGraphQL> {
    const usuario = (req as Request & { usuario?: UsuarioSesion }).usuario ?? null;

    return {
        req,
        res,
        usuario,
    };
}