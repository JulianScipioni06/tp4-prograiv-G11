import { consultar } from './graphql.js';

const QUERY_YO = `query Yo {
  yo {
    id
    usuario
    rol
  }
}`;

const MUTATION_LOGIN = `mutation Login($usuario: String!, $contrasena: String!) {
  login(usuario: $usuario, contrasena: $contrasena) {
    id
    usuario
    rol
  }
}`;

const MUTATION_LOGOUT = `mutation Logout {
  logout
}`;

const QUERY_PEDIDOS = `query Pedidos($paginacion: PaginacionInput) {
  pedidos(paginacion: $paginacion) {
    id
    estado
    total
    creadoEn
    mesa { numero }
  }
}`;

const QUERY_PRODUCTOS = `query ProductosAdmin($paginacion: PaginacionInput) {
  productos(paginacion: $paginacion) {
    id
    nombre
    tipo
    precio
    variedad { nombre }
  }
}`;

const QUERY_USUARIOS = `query Usuarios($paginacion: PaginacionInput) {
  usuarios(paginacion: $paginacion) {
    id
    usuario
    rol
  }
}`;

const QUERY_REPORTE_POR_ORIGEN = `query ReportePorOrigen($desde: String, $hasta: String) {
  reportePorOrigen(desde: $desde, hasta: $hasta) {
    origen
    unidades
    facturado
  }
}`;

const MUTATION_CAMBIAR_ESTADO_PEDIDO = `mutation CambiarEstadoPedido($id: ID!, $estado: EstadoPedido!) {
  cambiarEstadoPedido(id: $id, estado: $estado) {
    id
    estado
  }
}`;

const MUTATION_CAMBIAR_ROL = `mutation CambiarRol($usuarioId: ID!, $rol: Rol!) {
  cambiarRol(usuarioId: $usuarioId, rol: $rol) {
    id
    usuario
    rol
  }
}`;

const MUTATION_PROBAR_CONEXION = `mutation ProbarConexion($host: String!) {
  probarConexion(host: $host)
}`;

let usuario = null;

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

function money(valor) {
  return Number(valor || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
}

function crearEl(tag, clase, texto) {
  const el = document.createElement(tag);
  if (clase) el.className = clase;
  if (texto !== undefined && texto !== null) el.textContent = String(texto);
  return el;
}

function obtenerMensajeError(err) {
  if (err && typeof err.message === 'string' && err.message) return err.message;
  return 'Ocurrió un error. Intentá nuevamente.';
}

function feedback(el, mensaje, ok) {
  if (!el) return;
  el.className = 'form-feedback ' + (ok ? 'is-ok' : 'is-error');
  el.textContent = mensaje;
}

function renderKpis(contenedor, kpis) {
  if (!contenedor) return;
  contenedor.replaceChildren();
  kpis.forEach(function (k) {
    const card = crearEl('div', 'kpi');
    card.appendChild(crearEl('div', 'kpi-label', k.label));
    card.appendChild(crearEl('div', 'kpi-value', k.value));
    contenedor.appendChild(card);
  });
}

function construirTabla(columnas, filas) {
  const frag = document.createDocumentFragment();
  const thead = document.createElement('thead');
  const trHead = document.createElement('tr');
  columnas.forEach(function (col) {
    const th = crearEl('th', col.clase || null, col.texto);
    trHead.appendChild(th);
  });
  thead.appendChild(trHead);
  frag.appendChild(thead);

  const tbody = document.createElement('tbody');
  filas.forEach(function (tr) { tbody.appendChild(tr); });
  frag.appendChild(tbody);
  return frag;
}

function mostrarNoDisponible(mensaje) {
  return mensaje || 'Esta acción no está disponible en la API GraphQL.';
}

function renderTablaPedidos(tabla, filas, conAcciones) {
  if (!tabla) return;
  tabla.replaceChildren();
  if (!filas || filas.length === 0) {
    tabla.appendChild(crearEl('p', 'empty', 'No hay pedidos.'));
    return;
  }

  const columnas = [
    { texto: '#' },
    { texto: 'Mesa' },
    { texto: 'Estado' },
    { texto: 'Total', clase: 'num' },
    { texto: 'Fecha' },
  ];
  if (conAcciones) columnas.push({ texto: 'Acciones' });

  const trs = filas.map(function (p) {
    const tr = document.createElement('tr');
    tr.appendChild(crearEl('td', null, p.id));
    const mesaTexto = p?.mesa?.numero != null ? String(p.mesa.numero) : 'Barra';
    tr.appendChild(crearEl('td', null, mesaTexto));

    const tdEstado = document.createElement('td');
    tdEstado.appendChild(crearEl('span', 'badge badge-' + String(p.estado || '').toLowerCase(), p.estado || ''));
    tr.appendChild(tdEstado);

    tr.appendChild(crearEl('td', 'num', money(p.total)));
    tr.appendChild(crearEl('td', null, p.creadoEn ? new Date(p.creadoEn).toLocaleString('es-AR') : '-'));

    if (conAcciones) {
      const tdAcc = document.createElement('td');
      const sel = crearEl('select', 'sel-estado');
      sel.setAttribute('data-pedido', String(p.id));
      ['PENDIENTE', 'EN_PREPARACION', 'LISTO', 'ENTREGADO', 'CANCELADO'].forEach(function (e) {
        const opt = crearEl('option', null, e);
        opt.value = e;
        if (e === p.estado) opt.selected = true;
        sel.appendChild(opt);
      });
      tdAcc.appendChild(sel);
      tr.appendChild(tdAcc);
    }
    return tr;
  });

  tabla.appendChild(construirTabla(columnas, trs));
}

async function iniciarSesion(evento) {
  evento.preventDefault();
  const caja = $('#login-feedback');
  feedback(caja, 'Iniciando sesión...', true);
  try {
    const data = await consultar(MUTATION_LOGIN, {
      usuario: String($('#login-usuario').value || ''),
      contrasena: String($('#login-password').value || ''),
    });
    usuario = data?.login || null;
    if (!usuario) throw new Error('No se recibió el usuario de sesión.');
    mostrarPanel();
  } catch (err) {
    feedback(caja, 'No pudimos iniciar sesión: ' + obtenerMensajeError(err), false);
  }
}

async function cerrarSesion() {
  try {
    await consultar(MUTATION_LOGOUT);
  } catch (err) {
    // se limpia la vista local igualmente
  }
  usuario = null;
  const login = $('#vista-login');
  const panel = $('#vista-panel');
  if (login) login.hidden = false;
  if (panel) panel.hidden = true;
  const adminUser = $('#admin-user');
  if (adminUser) adminUser.textContent = '';
}

function mostrarPanel() {
  const login = $('#vista-login');
  const panel = $('#vista-panel');
  if (login) login.hidden = true;
  if (panel) panel.hidden = false;

  const adminUser = $('#admin-user');
  if (adminUser) {
    adminUser.replaceChildren();
    adminUser.appendChild(document.createTextNode('Sesión de '));
    adminUser.appendChild(crearEl('strong', null, usuario?.usuario || ''));
    adminUser.appendChild(document.createTextNode(' · rol: '));
    adminUser.appendChild(crearEl('strong', null, usuario?.rol || ''));
  }

  const bienvenida = $('#panel-bienvenida');
  if (bienvenida) bienvenida.textContent = 'Hola, ' + (usuario?.usuario || 'usuario');
  void cargarTodo();
}

async function cargarTodo() {
  await Promise.all([cargarResumen(), cargarPedidos(), cargarProductos(), cargarReportes(), cargarUsuarios()]);
}

async function cargarResumen() {
  const kpis = $('#kpis');
  try {
    const data = await consultar(QUERY_PEDIDOS, { paginacion: { first: 50, offset: 0 } });
    const pedidos = Array.isArray(data?.pedidos) ? data.pedidos : [];
    const total = pedidos.reduce(function (acc, p) { return acc + Number(p.total || 0); }, 0);
    renderKpis(kpis, [
      { label: 'Pedidos visibles', value: String(pedidos.length) },
      { label: 'Facturación visible', value: money(total) },
      { label: 'Más vendido', value: 'Ver reportes' },
      { label: 'Unidades por tipo', value: 'Ver catálogo' },
    ]);
    renderTablaPedidos($('#tabla-ultimos'), pedidos.slice(0, 5), false);
  } catch (err) {
    renderKpis(kpis, [
      { label: 'Pedidos visibles', value: '-' },
      { label: 'Facturación visible', value: '-' },
      { label: 'Estado', value: obtenerMensajeError(err) },
      { label: 'Detalle', value: 'No disponible' },
    ]);
  }
}

async function cargarPedidos() {
  const tabla = $('#tabla-pedidos');
  try {
    const data = await consultar(QUERY_PEDIDOS, { paginacion: { first: 50, offset: 0 } });
    const pedidos = Array.isArray(data?.pedidos) ? data.pedidos : [];
    renderTablaPedidos(tabla, pedidos, true);
  } catch (err) {
    if (tabla && (!tabla.children || tabla.children.length === 0)) {
      tabla.replaceChildren();
      tabla.appendChild(crearEl('p', 'empty', 'No se pudieron cargar los pedidos: ' + obtenerMensajeError(err)));
    }
  }
}

async function cambiarEstado(evento) {
  const select = evento.target.closest('.sel-estado');
  if (!select) return;
  const id = String(select.getAttribute('data-pedido') || '');
  const estadoPedido = String(select.value || '');
  try {
    await consultar(MUTATION_CAMBIAR_ESTADO_PEDIDO, { id, estado: estadoPedido });
    await cargarPedidos();
    await cargarResumen();
  } catch (err) {
    window.alert('No se pudo cambiar el estado: ' + obtenerMensajeError(err));
    await cargarPedidos();
  }
}

async function cargarProductos() {
  const tabla = $('#tabla-productos');
  try {
    const data = await consultar(QUERY_PRODUCTOS, { paginacion: { first: 100, offset: 0 } });
    const productos = Array.isArray(data?.productos) ? data.productos : [];
    if (!tabla) return;
    tabla.replaceChildren();
    const columnas = [
      { texto: '#' },
      { texto: 'Nombre' },
      { texto: 'Tipo' },
      { texto: 'Origen' },
      { texto: 'Precio', clase: 'num' },
      { texto: 'Acciones' },
    ];
    const trs = productos.map(function (p) {
      const tr = document.createElement('tr');
      tr.appendChild(crearEl('td', null, p.id));
      tr.appendChild(crearEl('td', null, p.nombre));
      tr.appendChild(crearEl('td', null, p.tipo));
      tr.appendChild(crearEl('td', null, p?.variedad?.nombre || '-'));
      tr.appendChild(crearEl('td', 'num', money(p.precio)));
      const tdAcc = document.createElement('td');
      const btn = crearEl('button', 'link-danger', 'No disponible');
      btn.type = 'button';
      btn.setAttribute('data-accion-no-disponible', 'producto');
      tdAcc.appendChild(btn);
      tr.appendChild(tdAcc);
      return tr;
    });
    tabla.appendChild(construirTabla(columnas, trs));
  } catch (err) {
    if (tabla && (!tabla.children || tabla.children.length === 0)) {
      tabla.replaceChildren();
      tabla.appendChild(crearEl('p', 'empty', 'No se pudieron cargar los productos: ' + obtenerMensajeError(err)));
    }
  }
}

async function guardarProducto(evento) {
  evento.preventDefault();
  const caja = $('#producto-feedback');
  feedback(caja, mostrarNoDisponible('La gestión de productos no está disponible en la API GraphQL.'), false);
}

function borrarProducto(evento) {
  const btn = evento.target.closest('[data-accion-no-disponible="producto"]');
  if (!btn) return;
  window.alert(mostrarNoDisponible('La gestión de productos no está disponible en la API GraphQL.'));
}

function limpiarFormularioProducto() {
  const form = $('#form-producto');
  if (form) form.reset();
  const id = $('#producto-id');
  if (id) id.value = '';
}

async function cargarReportes() {
  const tabla = $('#tabla-ventas');
  const kpis = $('#kpis-reportes');
  try {
    const data = await consultar(QUERY_REPORTE_POR_ORIGEN, {});
    const filas = Array.isArray(data?.reportePorOrigen) ? data.reportePorOrigen : [];
    renderReporteOrigen(filas);
    renderKpis(kpis, [
      { label: 'Orígenes', value: String(filas.length) },
      { label: 'Unidades', value: String(filas.reduce((a, f) => a + Number(f.unidades || 0), 0)) },
      { label: 'Facturado', value: money(filas.reduce((a, f) => a + Number(f.facturado || 0), 0)) },
      { label: 'Fuente', value: 'GraphQL' },
    ]);
  } catch (err) {
    if (tabla && (!tabla.children || tabla.children.length === 0)) {
      tabla.replaceChildren();
      tabla.appendChild(crearEl('p', 'empty', 'No se pudo cargar el reporte: ' + obtenerMensajeError(err)));
    }
  }
}

function renderReporteOrigen(filas) {
  const tabla = $('#tabla-ventas');
  if (!tabla) return;
  tabla.replaceChildren();
  const columnas = [{ texto: 'Origen' }, { texto: 'Unidades', clase: 'num' }, { texto: 'Facturado', clase: 'num' }];
  const trs = filas.map(function (f) {
    const tr = document.createElement('tr');
    tr.appendChild(crearEl('td', null, f.origen || '-'));
    tr.appendChild(crearEl('td', 'num', String(f.unidades || 0)));
    tr.appendChild(crearEl('td', 'num', money(f.facturado || 0)));
    return tr;
  });
  tabla.appendChild(construirTabla(columnas, trs));
}

async function consultarVentas() {
  const caja = $('#reporte-feedback');
  const desde = String($('#reporte-desde')?.value || '').trim();
  const hasta = String($('#reporte-hasta')?.value || '').trim();
  const variables = {};
  if (desde) variables.desde = desde;
  if (hasta) variables.hasta = hasta;
  try {
    const data = await consultar(QUERY_REPORTE_POR_ORIGEN, variables);
    const filas = Array.isArray(data?.reportePorOrigen) ? data.reportePorOrigen : [];
    renderReporteOrigen(filas);
    feedback(caja, 'Reporte actualizado.', true);
  } catch (err) {
    feedback(caja, 'No se pudo consultar el reporte: ' + obtenerMensajeError(err), false);
  }
}

async function cargarUsuarios() {
  const tabla = $('#tabla-usuarios');
  try {
    const data = await consultar(QUERY_USUARIOS, { paginacion: { first: 100, offset: 0 } });
    const usuarios = Array.isArray(data?.usuarios) ? data.usuarios : [];
    if (!tabla) return;
    tabla.replaceChildren();
    const columnas = [{ texto: '#' }, { texto: 'Usuario' }, { texto: 'Rol' }, { texto: 'Acciones' }];
    const trs = usuarios.map(function (u) {
      const tr = document.createElement('tr');
      tr.appendChild(crearEl('td', null, u.id));
      tr.appendChild(crearEl('td', null, u.usuario));
      tr.appendChild(crearEl('td', null, u.rol));

      const tdAcc = document.createElement('td');
      const sel = crearEl('select', 'sel-rol');
      sel.setAttribute('data-usuario', String(u.id));
      ['CLIENTE', 'MOZO', 'BARISTA', 'ADMIN'].forEach(function (r) {
        const opt = crearEl('option', null, r);
        opt.value = r;
        if (r === u.rol) opt.selected = true;
        sel.appendChild(opt);
      });
      tdAcc.appendChild(sel);
      tr.appendChild(tdAcc);
      return tr;
    });
    tabla.appendChild(construirTabla(columnas, trs));
  } catch (err) {
    if (tabla && (!tabla.children || tabla.children.length === 0)) {
      tabla.replaceChildren();
      tabla.appendChild(crearEl('p', 'empty', 'No se pudieron cargar los usuarios: ' + obtenerMensajeError(err)));
    }
  }
}

async function cambiarRol(evento) {
  const select = evento.target.closest('.sel-rol');
  if (!select) return;
  const usuarioId = String(select.getAttribute('data-usuario') || '');
  const rol = String(select.value || '');
  try {
    await consultar(MUTATION_CAMBIAR_ROL, { usuarioId, rol });
    await cargarUsuarios();
  } catch (err) {
    window.alert('No se pudo actualizar el rol: ' + obtenerMensajeError(err));
    await cargarUsuarios();
  }
}

async function cambiarPassword(evento) {
  evento.preventDefault();
  const caja = $('#password-feedback');
  feedback(caja, mostrarNoDisponible('El cambio de contraseña no está disponible en la API GraphQL.'), false);
}

async function probarConexion(evento) {
  evento.preventDefault();
  const salida = $('#salida-conexion');
  if (salida) salida.textContent = 'Probando...';
  const host = String($('#conexion-host')?.value || '');
  try {
    const data = await consultar(MUTATION_PROBAR_CONEXION, { host });
    const ok = data?.probarConexion === true;
    if (salida) salida.textContent = ok ? 'Conexión exitosa.' : 'La conexión no fue exitosa.';
  } catch (err) {
    if (salida) salida.textContent = 'Error: ' + obtenerMensajeError(err);
  }
}

function verDiagnostico() {
  const salida = $('#salida-diagnostico');
  if (salida) salida.textContent = mostrarNoDisponible('El diagnóstico no está disponible en la API GraphQL.');
}

async function subirArchivo(evento) {
  evento.preventDefault();
  const caja = $('#upload-feedback');
  const input = $('#archivo-subida');
  if (!input || !input.files || !input.files[0]) {
    feedback(caja, 'Elegí un archivo primero.', false);
    return;
  }

  const formData = new FormData();
  formData.append('imagen', input.files[0]);

  try {
    const resp = await fetch('/api/admin/imagenes', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      feedback(caja, 'No se pudo subir: ' + (body?.error || 'error desconocido'), false);
      return;
    }
    feedback(caja, 'Archivo subido correctamente.', true);
  } catch (err) {
    feedback(caja, 'No se pudo subir: ' + obtenerMensajeError(err), false);
  }
}

function activarTab(evento) {
  const tab = evento.target.closest('.tab');
  if (!tab) return;
  const vista = tab.getAttribute('data-vista');
  $$('.tab').forEach(function (t) { t.classList.remove('is-active'); });
  tab.classList.add('is-active');
  $$('.tab-panel').forEach(function (p) {
    p.classList.toggle('is-active', p.getAttribute('data-panel') === vista);
  });
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const objetivo = params.get('vista');
  if (objetivo) {
    const bienvenida = $('#panel-bienvenida');
    if (bienvenida) bienvenida.textContent = 'Panel ' + objetivo;
  }

  $('#form-login')?.addEventListener('submit', function (e) { void iniciarSesion(e); });
  $('#btn-logout')?.addEventListener('click', function () { void cerrarSesion(); });
  $('#btn-refrescar')?.addEventListener('click', function () { void cargarTodo(); });
  $('#tabs')?.addEventListener('click', activarTab);
  $('#tabla-pedidos')?.addEventListener('change', function (e) { void cambiarEstado(e); });
  $('#tabla-productos')?.addEventListener('click', borrarProducto);
  $('#form-producto')?.addEventListener('submit', function (e) { void guardarProducto(e); });
  $('#btn-limpiar-producto')?.addEventListener('click', limpiarFormularioProducto);
  $('#form-upload')?.addEventListener('submit', function (e) { void subirArchivo(e); });
  $('#form-password')?.addEventListener('submit', function (e) { void cambiarPassword(e); });
  $('#btn-reporte-variedad')?.addEventListener('click', function () { void consultarVentas(); });
  $('#tabla-usuarios')?.addEventListener('change', function (e) { void cambiarRol(e); });
  $('#form-conexion')?.addEventListener('submit', function (e) { void probarConexion(e); });
  $('#btn-diagnostico')?.addEventListener('click', verDiagnostico);

  try {
    const data = await consultar(QUERY_YO);
    if (data?.yo) {
      usuario = data.yo;
      mostrarPanel();
    }
  } catch (err) {
    // sin sesión activa: se muestra login
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () { void init(); });
} else {
  void init();
}
