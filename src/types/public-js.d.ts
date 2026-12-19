declare module '*/public/js/barra.js' {
  export function inicializarBarra(): Promise<unknown> | unknown;
  export function cargarPedidosActivos(): Promise<unknown> | unknown;
  export function avanzarEstadoPedido(id: string, estado: string): Promise<unknown>;
}