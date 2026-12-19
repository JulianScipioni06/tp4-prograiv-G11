import { consultar } from './graphql.js';

const CARRITO_KEY = 'origen.carrito';

const QUERY_PRODUCTOS = `query Productos($filtro: FiltroProductos) {
  productos(filtro: $filtro) {
    id
    tipo
    nombre
    tamanio
    variedad { nombre descripcion }
    precio
    descripcion
  }
}`;

const QUERY_RESENAS = `query Resenas {
  resenas {
    id
    autor
    texto
    puntaje
    creadaEn
  }
}`;

const MUTATION_CREAR_PEDIDO = `mutation CrearPedido($input: NuevoPedidoInput!) {
  crearPedido(input: $input) {
    id
    total
    estado
    creadoEn
    mesa { numero }
  }
}`;

const MUTATION_CREAR_RESENA = `mutation CrearResena($texto: String!, $puntaje: Int!) {
  crearResena(texto: $texto, puntaje: $puntaje) {
    id
    autor
    texto
    puntaje
    creadaEn
  }
}`;

const estado = {
  tipo: '',
  variedad: '',
  q: '',
  carrito: cargarCarrito(),
};

function $(sel) { return document.querySelector(sel); }

function money(valor) {
  const n = Number(valor || 0);
  return n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
}

function crearEl(tag, clase, texto) {
  const el = document.createElement(tag);
  if (clase) el.className = clase;
  if (texto !== undefined && texto !== null) el.textContent = String(texto);
  return el;
}

function guardarCarrito() {
  try {
    localStorage.setItem(CARRITO_KEY, JSON.stringify(estado.carrito));
  } catch (e) { /* almacenamiento no disponible */ }
}

function cargarCarrito() {
  try {
    return JSON.parse(localStorage.getItem(CARRITO_KEY) || '[]') || [];
  } catch (e) {
    return [];
  }
}

function obtenerMensajeError(err) {
  if (err && typeof err.message === 'string' && err.message) return err.message;
  return 'Ocurrió un error. Intentá nuevamente.';
}

function mostrarFeedback(el, mensaje, ok) {
  if (!el) return;
  el.className = 'form-feedback ' + (ok ? 'is-ok' : 'is-error');
  el.textContent = mensaje;
}

function construirFiltro() {
  const filtro = {};
  if (estado.tipo) filtro.tipo = estado.tipo;
  if (estado.variedad) filtro.origen = estado.variedad;
  if (estado.q) filtro.texto = estado.q;
  return filtro;
}

async function cargarProductos() {
  const grid = $('#productos-grid');
  try {
    const filtro = construirFiltro();
    const data = Object.keys(filtro).length > 0
      ? await consultar(QUERY_PRODUCTOS, { filtro })
      : await consultar(QUERY_PRODUCTOS, {});
    const productos = Array.isArray(data?.productos) ? data.productos : [];
    renderProductos(productos);
    renderResultado(estado.q, productos.length);
  } catch (err) {
    mostrarErrorProductos(obtenerMensajeError(err));
  }
}

function renderProductos(productos) {
  const grid = $('#productos-grid');
  if (!grid) return;
  grid.replaceChildren();

  if (!productos || productos.length === 0) {
    grid.appendChild(crearEl('p', 'empty', 'No encontramos productos con esos filtros.'));
    return;
  }

  productos.forEach(function (p) {
    window.__productos[String(p.id)] = p;

    const card = crearEl('article', 'product-card');

    const top = crearEl('div', 'product-top');
    top.appendChild(crearEl('h3', 'product-name', p.nombre));
    top.appendChild(crearEl('span', 'product-price', money(p.precio)));
    card.appendChild(top);

    const tags = crearEl('div', 'product-tags');
    tags.appendChild(crearEl('span', 'tag', p.tipo));
    const nombreVariedad = p?.variedad?.nombre;
    if (nombreVariedad) tags.appendChild(crearEl('span', 'tag tag-origen', nombreVariedad));
    if (p.tamano) tags.appendChild(crearEl('span', 'tag', p.tamano));
    card.appendChild(tags);

    card.appendChild(crearEl('p', 'product-desc', p.descripcion || ''));

    const btn = crearEl('button', 'btn btn-ghost btn-agregar', 'Agregar');
    btn.type = 'button';
    btn.setAttribute('data-id', String(p.id));
    card.appendChild(btn);

    grid.appendChild(card);
  });
}

function renderResultado(textoBusqueda, total) {
  const el = $('#resultado-busqueda');
  if (!el) return;
  el.replaceChildren();

  if (textoBusqueda) {
    el.appendChild(document.createTextNode('Resultados para '));
    el.appendChild(crearEl('strong', null, textoBusqueda));
    el.appendChild(document.createTextNode(' · ' + total + ' producto(s)'));
  } else {
    el.textContent = total + ' producto(s) en el menú';
  }
}

function mostrarErrorProductos(mensaje) {
  const grid = $('#productos-grid');
  if (!grid) return;
  if (grid.children && grid.children.length > 0) {
    const aviso = crearEl('p', 'form-feedback is-error', mensaje);
    grid.prepend(aviso);
    return;
  }
  grid.replaceChildren();
  grid.appendChild(crearEl('p', 'empty', 'No se pudo cargar el menú: ' + mensaje));
}

function agregarAlCarrito(productoId) {
  const id = String(productoId);
  const existente = estado.carrito.find(function (item) { return String(item.id) === id; });
  const producto = window.__productos[id];
  if (existente) {
    existente.cantidad += 1;
  } else {
    estado.carrito.push({
      id: id,
      nombre: producto ? producto.nombre : 'Producto',
      precio: producto ? Number(producto.precio || 0) : 0,
      cantidad: 1,
    });
  }
  guardarCarrito();
  renderCarrito();
}

function cambiarCantidad(indice, delta) {
  const item = estado.carrito[indice];
  if (!item) return;
  item.cantidad += delta;
  if (item.cantidad <= 0) estado.carrito.splice(indice, 1);
  guardarCarrito();
  renderCarrito();
}

function quitarDelCarrito(indice) {
  estado.carrito.splice(indice, 1);
  guardarCarrito();
  renderCarrito();
}

function renderCarrito() {
  const cont = $('#carrito');
  const lista = $('#resumen-carrito');
  const totalEl = $('#resumen-total');
  if (!cont || !lista || !totalEl) return;
  let total = 0;

  cont.replaceChildren();
  lista.replaceChildren();

  if (estado.carrito.length === 0) {
    cont.appendChild(crearEl('p', 'empty', 'El carrito está vacío.'));
    totalEl.textContent = money(0);
    return;
  }

  estado.carrito.forEach(function (item, i) {
    const subtotal = Number(item.precio) * Number(item.cantidad);
    total += subtotal;

    const row = crearEl('div', 'cart-item');
    const info = document.createElement('div');
    info.appendChild(crearEl('div', 'cart-item-name', item.nombre));
    info.appendChild(crearEl('div', 'cart-item-meta', money(item.precio) + ' c/u'));
    row.appendChild(info);

    const qty = crearEl('div', 'qty-control');
    const btnMenos = crearEl('button', null, '-');
    btnMenos.type = 'button';
    btnMenos.setAttribute('data-acc', 'menos');
    btnMenos.setAttribute('data-i', String(i));
    const spanCant = crearEl('span', null, item.cantidad);
    const btnMas = crearEl('button', null, '+');
    btnMas.type = 'button';
    btnMas.setAttribute('data-acc', 'mas');
    btnMas.setAttribute('data-i', String(i));
    qty.appendChild(btnMenos);
    qty.appendChild(spanCant);
    qty.appendChild(btnMas);
    row.appendChild(qty);

    const colPrecio = document.createElement('div');
    colPrecio.appendChild(crearEl('div', 'cart-item-price', money(subtotal)));
    const btnQuitar = crearEl('button', 'link-danger', 'Quitar');
    btnQuitar.type = 'button';
    btnQuitar.setAttribute('data-acc', 'quitar');
    btnQuitar.setAttribute('data-i', String(i));
    colPrecio.appendChild(btnQuitar);
    row.appendChild(colPrecio);
    cont.appendChild(row);

    const li = document.createElement('li');
    li.appendChild(crearEl('span', null, item.nombre + ' × ' + item.cantidad));
    li.appendChild(crearEl('span', null, money(subtotal)));
    lista.appendChild(li);
  });

  totalEl.textContent = money(total);
}

async function enviarPedido(evento) {
  evento.preventDefault();
  const feedback = $('#pedido-feedback');
  mostrarFeedback(feedback, 'Enviando...', false);
  feedback.className = 'form-feedback';

  const mesaValor = String($('#pedido-mesa').value || '').trim();
  const mesaId = Number.parseInt(mesaValor, 10);
  const items = estado.carrito.map(function (item) {
    return { productoId: String(item.id), cantidad: Number(item.cantidad) };
  });

  const input = { items };
  if (Number.isInteger(mesaId) && mesaId > 0) input.mesaId = mesaId;

  try {
    const data = await consultar(MUTATION_CREAR_PEDIDO, { input });
    const pedido = data?.crearPedido;
    if (!pedido) {
      throw new Error('No se recibió confirmación del pedido.');
    }
    mostrarFeedback(
      feedback,
      '¡Pedido #' + String(pedido.id) + ' recibido! Total ' + money(pedido.total) + '.',
      true
    );
    estado.carrito = [];
    guardarCarrito();
    renderCarrito();
    $('#form-pedido').reset();
  } catch (err) {
    mostrarFeedback(feedback, 'No pudimos enviar el pedido: ' + obtenerMensajeError(err), false);
  }
}

async function cargarResenas() {
  const cont = $('#lista-resenas');
  if (!cont) return;
  try {
    const data = await consultar(QUERY_RESENAS);
    const comentarios = Array.isArray(data?.resenas) ? data.resenas : [];
    renderResenas(comentarios);
  } catch (err) {
    if (cont.children && cont.children.length > 0) {
      const aviso = crearEl('p', 'form-feedback is-error', obtenerMensajeError(err));
      cont.prepend(aviso);
      return;
    }
    cont.replaceChildren();
    cont.appendChild(crearEl('p', 'empty', 'No se pudieron cargar las reseñas: ' + obtenerMensajeError(err)));
  }
}

function renderResenas(comentarios) {
  const cont = $('#lista-resenas');
  if (!cont) return;
  cont.replaceChildren();

  if (!comentarios || comentarios.length === 0) {
    cont.appendChild(crearEl('p', 'empty', 'Todavía no hay reseñas. ¡Sé el primero!'));
    return;
  }

  comentarios.forEach(function (c) {
    let estrellas = '';
    for (let i = 0; i < Number(c.puntaje || 0); i++) estrellas += '★';

    const art = crearEl('article', 'review');
    const head = crearEl('div', 'review-head');
    head.appendChild(crearEl('span', 'review-author', c.autor || 'Anónimo'));
    head.appendChild(crearEl('span', 'review-stars', estrellas));
    art.appendChild(head);
    art.appendChild(crearEl('p', 'review-text', c.texto || ''));
    cont.appendChild(art);
  });
}

async function enviarResena(evento) {
  evento.preventDefault();
  const feedback = $('#resena-feedback');
  mostrarFeedback(feedback, 'Publicando...', false);
  feedback.className = 'form-feedback';

  const texto = String($('#resena-texto').value || '');
  const puntaje = Number($('#resena-calificacion').value);

  try {
    const data = await consultar(MUTATION_CREAR_RESENA, { texto, puntaje });
    if (!data?.crearResena) {
      throw new Error('No se recibió confirmación de la reseña.');
    }
    mostrarFeedback(feedback, '¡Gracias por tu reseña!', true);
    $('#form-resena').reset();
    await cargarResenas();
  } catch (err) {
    mostrarFeedback(feedback, 'No se pudo publicar: ' + obtenerMensajeError(err), false);
  }
}

function init() {
  window.__productos = {};

  document.querySelectorAll('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('is-active'); });
      chip.classList.add('is-active');
      estado.tipo = chip.getAttribute('data-tipo') || '';
      void cargarProductos();
    });
  });

  const filtroVariedad = $('#filtro-variedad');
  if (filtroVariedad) {
    filtroVariedad.addEventListener('change', function (e) {
      estado.variedad = e.target.value;
      void cargarProductos();
    });
  }

  let temporizador = null;
  const filtroBusqueda = $('#filtro-busqueda');
  if (filtroBusqueda) {
    filtroBusqueda.addEventListener('input', function (e) {
      estado.q = e.target.value;
      clearTimeout(temporizador);
      temporizador = setTimeout(function () { void cargarProductos(); }, 250);
    });
  }

  const grid = $('#productos-grid');
  if (grid) {
    grid.addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-agregar');
      if (!btn) return;
      agregarAlCarrito(btn.getAttribute('data-id'));
    });
  }

  const carrito = $('#carrito');
  if (carrito) {
    carrito.addEventListener('click', function (e) {
      const btn = e.target.closest('button');
      if (!btn) return;
      const i = Number(btn.getAttribute('data-i'));
      const accion = btn.getAttribute('data-acc');
      if (accion === 'mas') cambiarCantidad(i, 1);
      else if (accion === 'menos') cambiarCantidad(i, -1);
      else if (accion === 'quitar') quitarDelCarrito(i);
    });
  }

  const formPedido = $('#form-pedido');
  if (formPedido) formPedido.addEventListener('submit', function (e) { void enviarPedido(e); });
  const formResena = $('#form-resena');
  if (formResena) formResena.addEventListener('submit', function (e) { void enviarResena(e); });

  void cargarProductos();
  void cargarResenas();
  renderCarrito();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
