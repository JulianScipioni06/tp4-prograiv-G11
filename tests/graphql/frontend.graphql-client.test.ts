/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('migracion-frontend - cliente graphql.js', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function importarCliente(): Promise<{ consultar: (operacion: string, variables?: Record<string, unknown>) => Promise<unknown> }> {
    return await import('../../public/js/graphql.js') as { consultar: (operacion: string, variables?: Record<string, unknown>) => Promise<unknown> };
  }

  it('CA-1: consultar envía POST /graphql con query+variables y credentials include y devuelve data', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ data: { productos: [{ id: '1' }] } }),
    });
    const { consultar } = await importarCliente();

    const data = await consultar('query Productos { productos { id } }', { filtro: { texto: 'cafe' } });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/graphql');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      query: 'query Productos { productos { id } }',
      variables: { filtro: { texto: 'cafe' } },
    });
    expect(data).toEqual({ productos: [{ id: '1' }] });
  });

  it('CA-6: consultar rechaza con message y code cuando GraphQL responde errors aunque HTTP sea 200', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        errors: [{ message: 'El carrito está vacío.', extensions: { code: 'BAD_USER_INPUT' } }],
      }),
    });
    const { consultar } = await importarCliente();

    await expect(consultar('mutation CrearPedido($input: CrearPedidoInput!) { crearPedido(input: $input) { id } }', { input: {} }))
      .rejects.toMatchObject({ message: 'El carrito está vacío.', code: 'BAD_USER_INPUT' });
  });

  it('CA-6: consultar rechaza con mensaje claro ante JSON inválido o fallo de red', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => {
        throw new Error('invalid json');
      },
    });
    const { consultar } = await importarCliente();

    await expect(consultar('query Yo { yo { id } }')).rejects.toMatchObject({
      message: expect.stringMatching(/respuesta inv[aá]lida|error/i),
    });

    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(consultar('query Yo { yo { id } }')).rejects.toBeInstanceOf(Error);
  });
});
