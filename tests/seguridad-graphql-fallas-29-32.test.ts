    /** Fallas 29 a 32*/
    import { describe, expect, it } from 'vitest';

    import { obtenerApp } from './helpers';
    import { resolvers } from '../src/graphql/resolvers';
    import {
    codigosDe,
    crearAppProduccion,
    mensajesDe,
    postGraphql,
    } from './seguridad-graphql-utils';

    type ResolverMesaPedidos = (
    parent: unknown,
    args: unknown,
    contexto: unknown
    ) => Promise<unknown>;

    const mesaPedidos = resolvers.Mesa?.pedidos as unknown as ResolverMesaPedidos;
    const mesa = { id: '1', numero: 1 };

    describe('Seguridad GraphQL · falla 30', () => {
    it('CA-16: Mesa.pedidos rechaza a un anónimo con UNAUTHENTICATED', async () => {
        const contexto = { usuario: null };

        await expect(mesaPedidos(mesa, {}, contexto)).rejects.toMatchObject({
        extensions: { code: 'UNAUTHENTICATED' },
        });
    });

    it('CA-17: Mesa.pedidos rechaza a un CLIENTE con FORBIDDEN', async () => {
        const contexto = { usuario: { id: 1, usuario: 'cliente', rol: 'CLIENTE' } };

        await expect(mesaPedidos(mesa, {}, contexto)).rejects.toMatchObject({
        extensions: { code: 'FORBIDDEN' },
        });
    });
    });

    describe('Seguridad GraphQL · falla 31', () => {
    const campoMalEscrito = 'query CampoMalEscrito { yo { idd } }';

    it('CA-18: en producción el error no sugiere el nombre correcto del campo', async () => {
        const app = await crearAppProduccion();

        const res = await postGraphql(app, { query: campoMalEscrito });

        expect(codigosDe(res.body).length).toBeGreaterThan(0);
        expect(mensajesDe(res.body).join(' ')).not.toMatch(/did you mean|quisiste decir/i);
    });

    it('CA-19: fuera de producción la sugerencia sigue apareciendo', async () => {
        const app = await obtenerApp();

        const res = await postGraphql(app, { query: campoMalEscrito });

        expect(mensajesDe(res.body).join(' ')).toMatch(/did you mean/i);
    });
    });