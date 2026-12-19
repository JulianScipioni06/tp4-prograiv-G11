import { consultar } from './graphql.js';

const OPERACION_ACTIVOS = `query PedidosActivosBarra {
  pendientes: pedidos(estado: PENDIENTE, paginacion: { first: 50, offset: 0 }) {
    id
    estado
    creadoEn
    mesa { id numero }
    items { cantidad subtotal producto { id nombre } }
  }
  enPreparacion: pedidos(estado: EN_PREPARACION, paginacion: { first: 50, offset: 0 }) {
    id
    estado
    creadoEn
    mesa { id numero }
    items { cantidad subtotal producto { id nombre } }
  }
}`;

const OPERACION_CAMBIAR_ESTADO = `mutation CambiarEstadoPedido($id: ID!, $estado: EstadoPedido!) {
  cambiarEstadoPedido(id: $id, estado: $estado) {
    id
    estado
  }
}`;

let intervaloId;

function obtenerElemento(id) {
  if (typeof document === 'undefined') return null;
  if (document.querySelector) return document.querySelector(`#${id}`);
  return null;
}

function limpiarElemento(el) {
  if (!el) return;
  el.textContent = '';
  if (Array.isArray(el.children)) {
    el.children.length = 0;
  }
}

function mostrarError(mensaje) {
  const contenedor = obtenerElemento('error');
  if (!contenedor) return;
  contenedor.textContent = mensaje;
}

function limpiarError() {
  const contenedor = obtenerElemento('error');
  if (!contenedor) return;
  contenedor.textContent = '';
}

function normalizarPedidos(data) {
  const pendientes = Array.isArray(data?.pendientes) ? data.pendientes : [];
  const enPreparacion = Array.isArray(data?.enPreparacion) ? data.enPreparacion : [];
  return [...pendientes, ...enPreparacion];
}

function textoMesa(mesa) {
  if (!mesa) return 'Retiro en barra';
  const numero = mesa.numero ?? mesa.id;
  return `Mesa ${numero}`;
}

function crearBoton(texto, id, estadoDestino) {
  const boton = document.createElement('button');
  boton.textContent = texto;
  boton.setAttribute('data-id', String(id));
  boton.setAttribute('data-estado-destino', String(estadoDestino));
  boton.addEventListener('click', async () => {
    boton.disabled = true;
    try {
      await avanzarEstadoPedido(String(id), String(estadoDestino));
    } finally {
      boton.disabled = false;
    }
  });
  return boton;
}

function renderizarPedidos(pedidos) {
  const lista = obtenerElemento('lista-pedidos');
  if (!lista) return;
  limpiarElemento(lista);

  if (pedidos.length === 0) {
    const vacio = document.createElement('div');
    vacio.textContent = 'Sin pedidos activos';
    lista.appendChild(vacio);
    return;
  }

  for (const pedido of pedidos) {
    const tarjeta = document.createElement('article');
    tarjeta.setAttribute('data-pedido-id', String(pedido.id));

    const titulo = document.createElement('h3');
    titulo.textContent = `Pedido ${pedido.id} - ${pedido.estado}`;
    tarjeta.appendChild(titulo);

    const mesa = document.createElement('p');
    mesa.textContent = textoMesa(pedido.mesa);
    tarjeta.appendChild(mesa);

    const items = Array.isArray(pedido.items) ? pedido.items : [];
    const listaItems = document.createElement('ul');
    for (const item of items) {
      const li = document.createElement('li');
      const nombre = item?.producto?.nombre ?? 'Producto';
      const cantidad = item?.cantidad ?? 0;
      li.textContent = `${cantidad} x ${nombre}`;
      listaItems.appendChild(li);
    }
    tarjeta.appendChild(listaItems);

    const acciones = document.createElement('div');
    if (pedido.estado === 'PENDIENTE') {
      acciones.appendChild(crearBoton('Preparar', pedido.id, 'EN_PREPARACION'));
      acciones.appendChild(crearBoton('Cancelar', pedido.id, 'CANCELADO'));
    } else if (pedido.estado === 'EN_PREPARACION') {
      acciones.appendChild(crearBoton('Marcar listo', pedido.id, 'LISTO'));
    }
    tarjeta.appendChild(acciones);

    lista.appendChild(tarjeta);
  }
}

export async function cargarPedidosActivos() {
  try {
    const data = await consultar(OPERACION_ACTIVOS);
    const pedidos = normalizarPedidos(data);
    renderizarPedidos(pedidos);
    limpiarError();
    return pedidos;
  } catch (err) {
    const mensaje = err instanceof Error && err.message ? err.message : 'No se pudieron cargar los pedidos.';
    mostrarError(mensaje);
    return undefined;
  }
}

export async function avanzarEstadoPedido(id, estado) {
  const actual = String(estado);
  const transicionesValidas = {
    PENDIENTE: ['EN_PREPARACION', 'CANCELADO'],
    EN_PREPARACION: ['LISTO'],
  };
  const origen = undefined;
  if (origen && !transicionesValidas[origen]?.includes(actual)) {
    throw new Error('Transición de estado no válida.');
  }
  if (actual === 'CANCELADO' && origen && origen !== 'PENDIENTE') {
    throw new Error('Solo se puede cancelar desde PENDIENTE.');
  }

  const data = await consultar(OPERACION_CAMBIAR_ESTADO, { id: String(id), estado: actual });
  await cargarPedidosActivos();
  return data;
}

export async function inicializarBarra() {
  await cargarPedidosActivos();
  if (typeof setInterval === 'function') {
    intervaloId = setInterval(() => {
      void cargarPedidosActivos();
    }, 10000);
  }
  return intervaloId;
}
