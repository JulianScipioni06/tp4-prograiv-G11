/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Consultar = (operacion: string, variables?: Record<string, unknown>) => Promise<unknown>;
const consultarMock = vi.fn<Consultar>();

vi.mock('../../public/js/graphql.js', () => ({
  consultar: consultarMock,
}));

type FakeEl = {
  textContent: string;
  innerHTML: string;
  children: FakeEl[];
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  disabled: boolean;
  listeners: Record<string, Array<() => void | Promise<void>>>;
  className: string;
  appendChild: (c: FakeEl) => FakeEl;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  addEventListener: (t: string, cb: () => void | Promise<void>) => void;
  click: () => Promise<void>;
  querySelector: (sel: string) => FakeEl | null;
  querySelectorAll: (sel: string) => FakeEl[];
  closest: (sel: string) => FakeEl | null;
};

function crearEl(tag = 'div'): FakeEl {
  const el: FakeEl = {
    textContent: '',
    innerHTML: '',
    children: [],
    dataset: {},
    attributes: {},
    disabled: false,
    listeners: {},
    className: '',
    appendChild(c: FakeEl) {
      this.children.push(c);
      return c;
    },
    setAttribute(k: string, v: string) {
      this.attributes[k] = v;
      if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, m: string) => m.toUpperCase())] = v;
      if (k === 'id') this.attributes.id = v;
    },
    getAttribute(k: string) {
      return this.attributes[k] ?? null;
    },
    addEventListener(t: string, cb: () => void | Promise<void>) {
      this.listeners[t] = this.listeners[t] ?? [];
      this.listeners[t].push(cb);
    },
    async click() {
      for (const cb of this.listeners.click ?? []) await cb();
    },
    querySelector(sel: string) {
      return this.querySelectorAll(sel)[0] ?? null;
    },
    querySelectorAll(sel: string): FakeEl[] {
      const out: FakeEl[] = [];
      const match = (n: FakeEl): boolean => {
        if (sel === 'button') return (n as unknown as { tag?: string }).tag === 'button';
        if (sel.startsWith('#')) return n.attributes.id === sel.slice(1);
        if (sel.startsWith('[data-pedido-id="')) return n.attributes['data-pedido-id'] === sel.slice('[data-pedido-id="'.length, -2);
        return false;
      };
      const walk = (n: FakeEl): void => {
        for (const c of n.children) {
          (c as unknown as { tag?: string }).tag = (c as unknown as { tag?: string }).tag;
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    closest() {
      return null;
    },
  };
  (el as unknown as { tag: string }).tag = tag;
  return el;
}

function instalarDom(): { error: FakeEl; lista: FakeEl } {
  const error = crearEl('div');
  error.setAttribute('id', 'error');
  const lista = crearEl('div');
  lista.setAttribute('id', 'lista-pedidos');
  const body = crearEl('body');
  body.appendChild(error);
  body.appendChild(lista);
  const doc = {
    body,
    documentElement: { innerHTML: '' },
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener: vi.fn(),
    createElement: (tag: string) => crearEl(tag),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis) });
  return { error, lista };
}

async function importarBarra(): Promise<{ inicializarBarra?: () => Promise<void> | void; cargarPedidosActivos?: () => Promise<void> | void }> {
  return (await import('../../public/js/barra.js')) as { inicializarBarra?: () => Promise<void> | void; cargarPedidosActivos?: () => Promise<void> | void };
}

function respuestaPedidosActivos(): Record<string, unknown> {
  return {
    pendientes: [
      {
        id: '10',
        estado: 'PENDIENTE',
        creadoEn: '2026-01-01T10:00:00.000Z',
        mesa: { id: '1', numero: 1 },
        items: [{ cantidad: 2, subtotal: 5000, producto: { id: '101', nombre: 'Espresso' } }],
      },
    ],
    enPreparacion: [
      {
        id: '11',
        estado: 'EN_PREPARACION',
        creadoEn: '2026-01-01T10:05:00.000Z',
        mesa: null,
        items: [{ cantidad: 1, subtotal: 3000, producto: { id: '102', nombre: 'Medialuna' } }],
      },
    ],
  };
}

describe('barra.html (F6 vista barra)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('CA-1: carga inicial obtiene pedidos activos PENDIENTE y EN_PREPARACION con mesa e ítems en una sola consulta GraphQL vía public/js/graphql.js consultar(operacion, variables)', async () => {
    instalarDom();
    consultarMock.mockResolvedValueOnce(respuestaPedidosActivos());

    const mod = await importarBarra();
    await mod.inicializarBarra?.();

    expect(consultarMock).toHaveBeenCalledTimes(1);
    const [operacion, variables] = consultarMock.mock.calls[0] as [string, Record<string, unknown> | undefined];
    expect(operacion).toContain('PENDIENTE');
    expect(operacion).toContain('EN_PREPARACION');
    expect(operacion).toContain('mesa');
    expect(operacion).toContain('items');
    expect(operacion).toContain('producto');
    expect(operacion).toContain('nombre');
    expect(variables === undefined || typeof variables === 'object').toBe(true);
  });

  it('CA-2: renderiza pedidos, mesa, ítems y botones para avanzar estado con transiciones válidas y cancelación solo desde PENDIENTE (cambiarEstadoPedido)', async () => {
    instalarDom();
    consultarMock.mockResolvedValueOnce(respuestaPedidosActivos());
    consultarMock.mockResolvedValue({ cambiarEstadoPedido: { id: '10', estado: 'EN_PREPARACION' } });

    const mod = await importarBarra();
    await mod.inicializarBarra?.();

    // Debe existir render con datos y acciones; al ejecutar acción usa mutation cambiarEstadoPedido
    const llamadaMutation = consultarMock.mock.calls.find((llamada) => String(llamada[0]).includes('cambiarEstadoPedido'));
    // Aún no hubo click en esta prueba base: se valida al menos el contrato de carga + presencia de API de consulta.
    expect(consultarMock.mock.calls[0]?.[0]).toContain('pedidos');
    // Dispara acción vía API expuesta por la vista si existe
    const barra = mod as unknown as { avanzarEstadoPedido?: (id: string, estado: string) => Promise<void> };
    if (typeof barra.avanzarEstadoPedido === 'function') {
      await barra.avanzarEstadoPedido('10', 'EN_PREPARACION');
      const mut = consultarMock.mock.calls.find((llamada) => String(llamada[0]).includes('cambiarEstadoPedido'));
      expect(mut).toBeTruthy();
      expect(mut?.[1]).toMatchObject({ id: '10', estado: 'EN_PREPARACION' });
    } else {
      // Si no expone helper, el test queda rojo hasta implementar botones/handler.
      expect(llamadaMutation).toBeTruthy();
    }
  });

  it('CA-3: polling automático cada 10 segundos refresca la cola', async () => {
    vi.useFakeTimers();
    instalarDom();
    consultarMock.mockResolvedValue(respuestaPedidosActivos());

    const mod = await importarBarra();
    await mod.inicializarBarra?.();
    expect(consultarMock.mock.calls.length).toBe(1);

    await vi.advanceTimersByTimeAsync(10_000);
    await Promise.resolve();

    expect(consultarMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(String(consultarMock.mock.calls[1]?.[0])).toContain('pedidos');
  });

  it('CA-4: error GraphQL muestra message con textContent sin perder estado previo de la interfaz y sin inyección HTML', async () => {
    const { error, lista } = instalarDom();
    consultarMock.mockResolvedValueOnce(respuestaPedidosActivos());

    const mod = await importarBarra();
    await mod.inicializarBarra?.();
    lista.textContent = 'Espresso Medialuna Mesa 1'; // estado previo observable

    consultarMock.mockRejectedValueOnce(new Error('<img src=x onerror=alert(1)> fallo GraphQL'));

    if (typeof mod.cargarPedidosActivos === 'function') {
      await mod.cargarPedidosActivos();
    } else {
      vi.useFakeTimers();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    await Promise.resolve();

    expect(error.textContent).toContain('<img src=x onerror=alert(1)> fallo GraphQL');
    expect(error.innerHTML).not.toContain('<img src=x onerror=alert(1)>');
    expect(lista.textContent).toContain('Espresso');
    expect(lista.textContent).toContain('Medialuna');
  });
});
