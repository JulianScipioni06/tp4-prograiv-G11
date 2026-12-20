import { expect, test, type APIRequestContext } from '@playwright/test';

const USUARIO_BARISTA = {
  usuario: process.env.E2E_BARISTA_USER ?? 'barista',
  contrasena: process.env.E2E_BARISTA_PASSWORD ?? 'Barista#Origen2026!',
};

const LOGIN_MUTATION = `
  mutation Login($usuario: String!, $contrasena: String!) {
    login(usuario: $usuario, contrasena: $contrasena) {
      id
      usuario
      rol
    }
  }
`;

const CREAR_PEDIDO_MUTATION = `
  mutation CrearPedido($input: NuevoPedidoInput!) {
    crearPedido(input: $input) {
      id
      estado
      total
      mesa { id numero }
    }
  }
`;

const PRODUCTOS_QUERY = `
  query Productos {
    productos(paginacion: { first: 10, offset: 0 }) {
      id
      nombre
      precio
    }
  }
`;

async function graphql<T>(
  request: APIRequestContext,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const respuesta = await request.post('/graphql', {
    headers: { 'content-type': 'application/json' },
    data: { query, variables },
  });
  expect(respuesta.ok()).toBeTruthy();
  const body = (await respuesta.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };
  expect(body.errors, JSON.stringify(body.errors)).toBeUndefined();
  expect(body.data).toBeDefined();
  return body.data as T;
}

async function iniciarSesionBarista(request: APIRequestContext): Promise<void> {
  const data = await graphql<{ login: { usuario: string; rol: string } }>(
    request,
    LOGIN_MUTATION,
    USUARIO_BARISTA,
  );
  expect(data.login.usuario).toBe(USUARIO_BARISTA.usuario);
}

async function obtenerProductoId(request: APIRequestContext): Promise<string> {
  const data = await graphql<{ productos: Array<{ id: string; nombre: string }> }>(
    request,
    PRODUCTOS_QUERY,
  );
  expect(data.productos.length).toBeGreaterThan(0);
  return data.productos[0].id;
}

async function crearPedidoPorApi(
  request: APIRequestContext,
  productoId: string,
): Promise<string> {
  const data = await graphql<{
    crearPedido: { id: string; estado: string; mesa: { numero: number } | null };
  }>(request, CREAR_PEDIDO_MUTATION, {
    input: {
      mesaId: 1,
      items: [{ productoId, cantidad: 1 }],
    },
  });
  expect(data.crearPedido.estado).toBe('PENDIENTE');
  return data.crearPedido.id;
}

async function consultarEstado(
  request: APIRequestContext,
  id: string,
): Promise<string | null | undefined> {
  const data = await graphql<{ pedido: { id: string; estado: string } | null }>(
    request,
    `query Pedido($id: ID!) { pedido(id: $id) { id estado } }`,
    { id },
  );
  return data.pedido?.estado;
}

test.describe('Pedidos E2E - Cafetería Origen', () => {
  test('cliente arma un pedido y recibe confirmación con estado PENDIENTE', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('origen.carrito'));

    await page.goto('/');

    const primerAgregar = page.locator('#productos-grid .btn-agregar').first();
    await expect(primerAgregar).toBeVisible();
    await primerAgregar.click();

    const itemCarrito = page.locator('#carrito .cart-item');
    await expect(itemCarrito).toHaveCount(1);

    await page.locator('#pedido-mesa').fill('1');
    await page.locator('#pedido-cliente').fill('Ana E2E');
    await page.locator('#form-pedido button[type="submit"]').click();

    const feedback = page.locator('#pedido-feedback');
    await expect(feedback).toHaveClass(/is-ok/);
    await expect(feedback).toContainText(/Pedido #\d+ recibido!/);

    const texto = (await feedback.textContent()) ?? '';
    const match = texto.match(/Pedido #(\d+) recibido!/);
    expect(match).not.toBeNull();
    const pedidoId = match?.[1] as string;

    await expect.poll(() => consultarEstado(page.request, pedidoId)).toBe('PENDIENTE');
    await expect(itemCarrito).toHaveCount(0);
  });

  test('barista inicia sesión, ve la cola y avanza un pedido hasta LISTO', async ({ page }) => {
    const productoId = await obtenerProductoId(page.request);
    const pedidoId = await crearPedidoPorApi(page.request, productoId);

    await iniciarSesionBarista(page.request);
    await page.goto('/barra.html');
    await expect(page.locator('h1')).toHaveText('Pedidos activos');

    const tarjeta = page.locator(`[data-pedido-id="${pedidoId}"]`);
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta.locator('h3')).toContainText(`Pedido ${pedidoId} - PENDIENTE`);
    await expect(tarjeta).toContainText('Mesa 1');

    await tarjeta.locator('button[data-estado-destino="EN_PREPARACION"]').click();
    await expect(tarjeta.locator('h3')).toContainText(`Pedido ${pedidoId} - EN_PREPARACION`);
    await expect(tarjeta.locator('button[data-estado-destino="LISTO"]')).toBeVisible();

    await tarjeta.locator('button[data-estado-destino="LISTO"]').click();

    await expect.poll(() => consultarEstado(page.request, pedidoId)).toBe('LISTO');
    await expect(page.locator(`[data-pedido-id="${pedidoId}"]`)).toHaveCount(0);
  });
});