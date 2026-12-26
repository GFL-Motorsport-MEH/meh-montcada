// Pestaña Gastos: tabla tipo hoja de cálculo, una línea por gasto y editable en la propia fila
// (desplegables para las listas, casillas para Pago / Banco / Gestoría). La ficha completa sigue en el botón ⋯.
import { h, clear, fmtEUR2, fmtFecha, fmtFechaCorta, num, MESES, MESES_CORTO, capitalizar, tituloCategoria, normalizar, cargando, descargarCSV, mesDeFecha, hoyISO, toast, confirmar, fmtFechaHora, diaDeInstante, importeEscrito } from '../ui.js';
import { anioContable, cursoContable } from '../gastos-ops.js';
import { ordenGuardado, guardarOrden } from '../orden-compartido.js';
import * as om from '../orden-multi.js';
import { abrirGastoForm } from './gasto-form.js';
import { verPagosDeGasto } from '../vinculos.js';
import { vista, leerV, guardarV, filtroFecha, pasaFecha, fechaActiva, describirFecha, crearAviso, FECHA_VACIA } from '../vista.js';
import { crearGastos, moverGastosACentro, actualizarGasto, getListas, agrupar, getGastosPendientes } from '../db.js';
import { generarGastosDelMes } from './plantillas.js';
import { abrirEscaner } from './escaner.js';
import { abrirFactura, esArchivoSubido, botonSubirFactura, carpetaFacturaOD } from '../factura-archivo.js';
import { esGastoB } from '../gasto-b.js';

const POR_PAGINA = 100;
const esVerdad = (v) => /^(true|1|x|verdadero|s[ií])$/i.test(String(v ?? '').trim());

// iconos en línea (sin dependencias)
const svg = (d, t) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 16 16'); el.setAttribute('width', '14'); el.setAttribute('height', '14'); el.setAttribute('aria-hidden', 'true'); el.classList.add('ico');
  el.innerHTML = d; // trazos fijos, no datos
  if (t) el.dataset.t = t;
  return el;
};
const ICO = {
  doc: '<path d="M4 1.5h5l3 3v10H4z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M9 1.5v3h3M6 8h4M6 10.5h4" stroke="currentColor" stroke-width="1.1" fill="none"/>',
  subir: '<path d="M8 11V3M5 6l3-3 3 3M3 13h10" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  coment: '<path d="M2 3h12v8H7l-3 2.5V11H2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  comentLleno: '<path d="M2 3h12v8H7l-3 2.5V11H2z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  mas: '<circle cx="3.5" cy="8" r="1.3" fill="currentColor"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="12.5" cy="8" r="1.3" fill="currentColor"/>',
};

// "15/3/26", "15/03/2026", "15-3-2026" o "2026-03-15" -> ISO
export function parsearFecha(txt) {
  const s = String(txt || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (!m) return null;
    [, d, mo, y] = m.map(Number);
    if (y < 100) y += 2000;
  }
  const f = new Date(Date.UTC(y, mo - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== mo - 1 || f.getUTCDate() !== d) return null;
  return f.toISOString().slice(0, 10);
}

// modoB = la ventana «Gastos B» (pagos en efectivo y sin factura) dentro de Gastos: la misma hoja, solo con esos gastos
export async function renderGastos(view, ctx, { modoB = false } = {}) {
  clear(view, cargando());
  const curso = ctx.cursoActual();
  const { state } = ctx;
  const taxonomia = state.taxonomia;
  const catPorId = new Map(taxonomia.map((c) => [c.id, c]));
  const subPorId = new Map(taxonomia.flatMap((c) => c.subcategorias.map((s) => [s.id, s])));
  let gastos = await ctx.gastos(curso.id);
  if (!state.listas) { try { state.listas = await getListas(); } catch { state.listas = []; } }
  ctx.cargarSugerencias(); // empresas y valores más usados, en segundo plano

  const f = vista(modoB ? 'gastosB.f' : 'gastos.f', { q: '', estado: '' }); // la búsqueda y el estado se mantienen al refrescar
  let pila = []; // orden por varias columnas: la primera manda y las siguientes desempatan; vacía = por último movimiento
  let limite = POR_PAGINA;
  const varios = state.centros.length > 1;
  const conCentro = varios && !state.centroId;
  const nombreCentro = new Map(state.centros.map((c) => [c.id, ctx.tituloCentro(c.nombre)]));
  const y0 = Number((curso.fecha_inicio || curso.nombre).slice(0, 4));
  const etiquetaContable = (mes) => { const i = MESES.indexOf(mes); return i < 0 ? '—' : `${MESES_CORTO[i]} ${String(anioContable(y0, mes)).slice(2)}`; }; // julio y agosto: año de inicio del curso
  const valoresLista = (lista, campo) => {
    const v = (state.listas || []).filter((x) => x.lista === lista).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)).map((x) => x.valor);
    const usados = gastos.map((g) => g[campo]).filter(Boolean);
    return [...new Set([...v, ...usados])];
  };
  const LISTAS = { tipo: valoresLista('tipo', 'tipo'), periodicidad: valoresLista('periodicidad', 'periodicidad'), metodo_pago: valoresLista('metodo_pago', 'metodo_pago') };

  // ---------- selección y acciones en bloque ----------
  const seleccion = new Set();
  const barra = h('div', { class: 'barra-seleccion', hidden: true });
  // columna «Registrado» (fecha y hora de alta del gasto): oculta; un clic la muestra
  let verReg = !!leerV('gastos.verReg', false);
  // «Sumar importes»: con el modo activo (o con Ctrl/⌘ + clic) cada clic en un importe lo suma o lo quita de la selección
  let modoSuma = false;
  const btnSuma = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', title: 'Haz clic en los importes que quieras sumar (por ejemplo para cuadrarlos con el banco). También vale Ctrl/⌘ + clic en cualquier momento.', onclick: () => {
    modoSuma = !modoSuma;
    btnSuma.setAttribute('aria-pressed', String(modoSuma)); btnSuma.textContent = modoSuma ? 'Sumando… (terminar)' : 'Sumar importes';
    tablaG.classList.toggle('modo-suma', modoSuma);
  } }, 'Sumar importes');
  const btnReg = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(verReg), title: 'Muestra u oculta la fecha y hora en que se registró cada gasto', onclick: () => {
    verReg = !verReg; guardarV('gastos.verReg', verReg); restablecerAnchos();   // cambia el nº de columnas visibles
    tbody.closest('table')?.classList.toggle('ver-reg', verReg);
    btnReg.setAttribute('aria-pressed', String(verReg)); btnReg.textContent = verReg ? 'Ocultar registro' : 'Ver registro';
  } }, verReg ? 'Ocultar registro' : 'Ver registro');
  // altura de la barra fija (0 si está oculta), para que las cabeceras de la tabla se peguen debajo de ella
  if (typeof ResizeObserver !== 'undefined') {
    const root = document.documentElement;
    const ro = new ResizeObserver(() => { if (!barra.isConnected) { root.style.removeProperty('--barra-h'); ro.disconnect(); return; } root.style.setProperty('--barra-h', barra.hidden ? '0px' : `${barra.offsetHeight}px`); });
    ro.observe(barra);
  }
  const chkTodos = h('input', { type: 'checkbox', 'aria-label': 'Seleccionar todos los gastos filtrados', onchange: () => {
    const lista = filtrados();
    if (chkTodos.checked) lista.forEach((g) => seleccion.add(g.id)); else seleccion.clear();
    pintar();
  } });
  // copias de todos los gastos seleccionados (misma plantilla que «Duplicar» de la ficha); se elige la fecha de factura de las copias
  async function duplicarSeleccion() {
    const origen = gastos.filter((g) => seleccion.has(g.id));
    if (!origen.length) return;
    const iFecha = h('input', { type: 'date', value: hoyISO(), 'aria-label': 'Fecha de factura de las copias' });
    const ok = await confirmar({ titulo: `Duplicar ${origen.length} ${origen.length === 1 ? 'gasto' : 'gastos'}`, ok: 'Duplicar', texto: h('div', {},
      h('p', {}, 'Se crea una copia de cada uno con el mismo proveedor, concepto, importe, categoría, método y centro. Sin nº de factura, pago ni factura adjunta.'),
      h('label', { class: 'check small' }, 'Fecha de factura de las copias: ', iFecha)) });
    if (!ok) return;
    const fecha = iFecha.value, cursoF = cursoContable(state.cursos, fecha);
    if (!fecha || !cursoF) { toast('Pon una fecha que esté dentro de un curso.', 'error'); return; }
    const mes = mesDeFecha(fecha);
    try {
      const nuevos = await crearGastos(origen.map((g) => ({ ...copiaDeGasto(g), fecha_factura: fecha, mes, curso_id: cursoF.id, fiscontal: 'False', comentarios: '',
        ...(esGastoB(g) ? { pago: 'True', fecha_pago: fecha, sin_factura: true, check_banca: true } : { pago: 'False', fecha_pago: null, sin_factura: false, check_banca: false }) })));
      for (const n of nuevos) { if (n.curso_id === curso.id) gastos.unshift(n); }
      if (nuevos.some((n) => n.curso_id !== curso.id)) ctx.invalidar(cursoF.id);
      ctx.setGastos(curso.id, gastos);
      toast(`${nuevos.length} ${nuevos.length === 1 ? 'gasto duplicado' : 'gastos duplicados'}`);
      seleccion.clear(); pintar();
    } catch (ex) { toast('No se han duplicado: ' + ex.message, 'error'); }
  }
  async function enBloque(cambiosDe, texto) {
    const ids = [...seleccion];
    let n = 0;
    try {
      await agrupar(`${ids.length} gastos ${texto}`, async () => { for (const id of ids) {
        const g = gastos.find((x) => x.id === id);
        const cambios = cambiosDe(g);
        if (!cambios) continue;
        Object.assign(g, await actualizarGasto(id, cambios)); n++;
      } });
      toast(`${n} gastos ${texto}`);
      ctx.actualizarPendientes?.();
      seleccion.clear(); pintar();
    } catch (ex) { toast(`No se han guardado todos (${n} de ${ids.length}): ${ex.message}`, 'error'); pintar(); }
  }
  function pintarBarra() {
    barra.hidden = !seleccion.size;
    if (!seleccion.size) return;
    const destino = h('select', { 'aria-label': 'Centro de destino' }, state.centros.filter((c) => c.activo !== false).map((c) => h('option', { value: c.id }, ctx.tituloCentro(c.nombre))));
    const total = gastos.filter((g) => seleccion.has(g.id)).reduce((s, g) => s + num(g.cantidad), 0);
    clear(barra, h('strong', {}, `${seleccion.size} seleccionados`), h('span', { class: 'muted' }, ` · ${fmtEUR2(total)}`),
      h('button', { class: 'btn small', onclick: () => enBloque((g) => (esVerdad(g.fiscontal) ? null : { fiscontal: 'True', fiscontal_fecha: hoyISO() }), 'marcados como enviados a la gestoría') }, 'Enviados a gestoría'),
      h('button', { class: 'btn small', onclick: () => enBloque((g) => (esVerdad(g.pago) ? null : { pago: 'True' }), 'marcados como pagados') }, 'Marcar pagados'),
      h('button', { class: 'btn small', onclick: () => {
        const todos = gastos.filter((g) => seleccion.has(g.id)).every((g) => g.resaltado);
        enBloque((g) => (g.resaltado === !todos ? null : { resaltado: !todos }), todos ? 'sin resaltar' : 'resaltados');
      } }, gastos.filter((g) => seleccion.has(g.id)).every((g) => g.resaltado) ? 'Quitar resaltado' : 'Resaltar en amarillo'),
      gastos.some((g) => seleccion.has(g.id) && g.revisado === false) ? h('button', { class: 'btn small', onclick: () => enBloque((g) => (g.revisado === false ? { revisado: true } : null), 'marcados como revisados') }, 'Marcar revisados') : null,
      gastos.some((g) => seleccion.has(g.id) && g.revisado !== false) ? h('button', { class: 'btn small', title: 'Quedan en naranja y en "Pendientes de revisar" hasta que los marques como revisados', onclick: () => enBloque((g) => (g.revisado === false ? null : { revisado: false }), 'marcados para revisar') }, 'Marcar para revisar') : null,
      ctx.puedeEditar() ? h('button', { class: 'btn small', title: 'Crea una copia de cada gasto seleccionado', onclick: duplicarSeleccion }, 'Duplicar') : null,
      varios ? h('span', { class: 'barra-accion' }, 'Mover a', destino, h('button', { class: 'btn small primary', onclick: async () => {
        try {
          const nuevos = await moverGastosACentro([...seleccion], destino.value);
          const porId = new Map(nuevos.map((x) => [x.id, x]));
          gastos = gastos.map((g) => porId.get(g.id) || g); ctx.setGastos(curso.id, gastos);
          toast(`${nuevos.length} gastos movidos a ${ctx.tituloCentro(nombreCentro.get(destino.value))}`);
          seleccion.clear(); pintar();
        } catch (ex) { toast('No se han movido: ' + ex.message, 'error'); }
      } }, 'Mover')) : null,
      h('button', { class: 'btn small ghost', onclick: () => { seleccion.clear(); pintar(); } }, 'Quitar selección'));
  }

  // ---------- búsqueda y filtro rápido ----------
  const fQ = h('input', { type: 'search', placeholder: 'Buscar empresa, concepto, nº factura, comentario…', 'aria-label': 'Buscar', oninput: () => { f.q = fQ.value; limite = POR_PAGINA; pintar(); } });
  const fEstado = h('select', { 'aria-label': 'Estado', onchange: () => { f.estado = fEstado.value; limite = POR_PAGINA; pintar(); } },
    h('option', { value: '' }, 'Cualquier estado'),
    h('option', { value: 'revisar' }, 'Pendientes de revisar (otra persona)'),
    h('option', { value: 'resaltados' }, 'Resaltados'),
    h('option', { value: 'sin_pago' }, 'Pendientes de pago'),
    h('option', { value: 'sin_banca' }, 'Sin comprobar en banco'),
    h('option', { value: 'sin_gestoria' }, 'Sin enviar a gestoría'),
    h('option', { value: 'sin_link' }, 'Sin factura adjunta'),
    h('option', { value: 'sin_factura' }, 'Marcados sin factura'),
    h('option', { value: 'comentarios' }, 'Con comentarios'));

  const titulo = h('div', { class: 'count' });
  const pendPago = h('div', { class: 'count pend-pago', role: 'status' });
  const btnUltimo = h('button', { class: 'link-btn small', type: 'button', hidden: true, onclick: () => { pila = []; guardaOrdenG(); pintar(); } }, 'Volver al orden por último movimiento');
  const tbody = h('tbody');
  const pie = h('div', { class: 'table-foot' });

  // ---------- columnas: cabecera, orden y filtro de cada una ----------
  const nomCat = (g) => tituloCategoria(catPorId.get(g.categoria_id)?.nombre || g.categoria_texto || '');
  const nomSub = (g) => subPorId.get(g.subcategoria_id)?.nombre || g.subcategoria_texto || '';
  const estadoFactura = (g) => (g.sin_factura ? 'sf' : g.link_factura ? 'con' : 'sin');
  const siNo = [['', 'Todos'], ['si', '✓'], ['no', '✗']];
  const texto = (fn) => ({ tipo: 'texto', valor: fn });
  const lista = (opciones, fn, aria) => ({ tipo: 'select', opciones, valor: fn, aria });
  const COLDEF = [
    { cls: 'c-sel', th: () => h('th', { scope: 'col', class: 'col-check' }, chkTodos) },
    { cls: 'c-fecha', label: 'F. fact.', title: 'Fecha de la factura', orden: (g) => g.fecha_factura || '', filtro: { tipo: 'fecha', valor: (g) => g.fecha_factura || '' } },
    { cls: 'c-cont', label: 'Contab.', title: 'Fecha contable: mes y año en que se contabiliza', orden: (g) => MESES.indexOf(g.mes), filtro: lista(MESES.map((m) => [m, etiquetaContable(m)]), (g) => g.mes || mesDeFecha(g.fecha_pago || g.fecha_factura), 'Mes') },
    { cls: 'c-tipo', label: 'Tipo', orden: (g) => g.tipo || '', filtro: lista(LISTAS.tipo.map((v) => [v, v]), (g) => g.tipo, 'Filtro tipo') },
    { cls: 'c-emp', label: 'Empresa', orden: (g) => g.empresa || '', filtro: texto((g) => g.empresa) },
    { cls: 'c-nfac', label: 'Nº factura', orden: (g) => g.factura_nr || '', filtro: texto((g) => g.factura_nr) },
    { cls: 'c-conc', label: 'Concepto', orden: (g) => g.concepto || '', filtro: texto((g) => g.concepto) },
    { cls: 'c-cat', label: 'Categoría', orden: nomCat, filtro: lista(taxonomia.map((c) => [c.id, tituloCategoria(c.nombre)]), (g) => g.categoria_id, 'Categoría') },
    { cls: 'c-sub', label: 'Subcategoría', orden: nomSub, filtro: lista([], (g) => g.subcategoria_id, 'Subcategoría') },
    { cls: 'c-per', label: 'Periodicidad', orden: (g) => g.periodicidad || '', filtro: lista(LISTAS.periodicidad.map((v) => [v, v]), (g) => g.periodicidad, 'Filtro periodicidad') },
    { cls: 'c-met', label: 'Método', orden: (g) => g.metodo_pago || '', filtro: lista(LISTAS.metodo_pago.map((v) => [v, v]), (g) => g.metodo_pago, 'Filtro método') },
    { cls: 'c-imp', label: 'Importe', clsTh: 'num', orden: (g) => num(g.cantidad), filtro: { tipo: 'importe', valor: (g) => num(g.cantidad) } },
    { cls: 'c-tick', label: 'Pago', clsTh: 'center', title: 'Pagado', orden: (g) => (esVerdad(g.pago) ? 1 : 0), filtro: lista(siNo.slice(1), (g) => (esVerdad(g.pago) ? 'si' : 'no'), 'Filtro pagado') },
    { cls: 'c-tick', label: 'Banco', clsTh: 'center', title: 'Comprobado en el extracto del banco', orden: (g) => (g.check_banca ? 1 : 0), filtro: lista(siNo.slice(1), (g) => (g.check_banca ? 'si' : 'no'), 'Filtro banco') },
    { cls: 'c-tick', label: 'Gest.', clsTh: 'center', title: 'Factura enviada a la gestoría (FISCONTAL)', orden: (g) => (esVerdad(g.fiscontal) ? 1 : 0), filtro: lista(siNo.slice(1), (g) => (esVerdad(g.fiscontal) ? 'si' : 'no'), 'Filtro gestoría') },
    { cls: 'c-reg', label: 'Registrado', title: 'Fecha y hora en que se registró el gasto', orden: (g) => g.created_at || '', filtro: { tipo: 'fecha', valor: (g) => diaDeInstante(g.created_at) } },
    { cls: 'c-ico', icono: ICO.doc, title: 'Factura adjunta', orden: (g) => ({ con: 2, sf: 1, sin: 0 })[estadoFactura(g)], filtro: lista([['con', 'Adjunta'], ['sin', 'Sin adjuntar'], ['sf', 'Sin factura']], estadoFactura, 'Filtro factura') },
    { cls: 'c-ico', icono: ICO.coment, title: 'Comentarios', orden: (g) => ((g.comentarios || '').trim() ? 1 : 0), filtro: lista([['si', 'Con comentario'], ['no', 'Sin comentario']], (g) => ((g.comentarios || '').trim() ? 'si' : 'no'), 'Filtro comentarios') },
    { cls: 'c-ico', limpiar: true },
  ].filter(Boolean);
  const COLS = COLDEF.map((c) => [c.cls]);
  const kCol = (c) => `${c.cls}|${c.label || c.title || ''}`; // varias columnas comparten clase CSS (c-tick, c-ico): la clave incluye el nombre
  const cf = new Map(); // filtros por columna: índice -> valor
  const controlesFiltro = [];
  const ctlPorIdx = new Map();
  let aviso = null;
  const guardaCf = () => { guardarV('gastos.cf', Object.fromEntries([...cf].map(([i, v]) => [kCol(COLDEF[i]), v]))); aviso?.actualizar(); };

  const ths = COLDEF.map((c, i) => {
    if (c.th) { const t = c.th(); t.classList.add(...c.cls.split(' ')); return t; }
    const flecha = h('span', { 'aria-hidden': 'true', class: 'flecha' });
    const contenido = c.icono ? svg(c.icono) : c.label || '';
    const t = h('th', { scope: 'col', class: `${c.cls} ${c.clsTh || ''} ${c.orden ? 'sortable' : ''}`, title: c.title ? `${c.title}${c.orden ? ' · clic para ordenar' : ''}` : (c.orden ? 'Clic para ordenar' : null), tabindex: c.orden ? '0' : null, 'aria-sort': c.orden ? 'none' : null }, contenido, flecha);
    if (c.orden) {
      t.addEventListener('click', () => { pila = om.pulsar(pila, i, ['c-fecha', 'c-imp', 'c-cont'].some((k) => c.cls.includes(k)) ? -1 : 1); guardaOrdenG(); pintar(); });
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); } });
      t._col = i; t._flecha = flecha;
    }
    return t;
  });
  function guardaOrdenG() {
    const l = om.aGuardar(pila, (i) => kCol(COLDEF[i]));
    guardarOrden('gastos', { cls: pila.length ? COLDEF[pila[0].k].cls : null, col: pila.length ? (COLDEF[pila[0].k].label || COLDEF[pila[0].k].title || '') : '', asc: pila.length ? pila[0].dir > 0 : false, pila: l });
  }
  { const g = ordenGuardado('gastos') || {}; // por defecto: último movimiento (lo último añadido arriba) hasta que se ordene por una columna
    const porK = (k) => COLDEF.findIndex((c) => c.orden && kCol(c) === k);
    pila = g.pila ? om.deGuardado(g.pila, porK) : (() => { const i = g.cls ? COLDEF.findIndex((c) => c.cls === g.cls && c.orden && (g.col === undefined || (c.label || c.title || '') === g.col)) : -1; return i >= 0 ? [{ k: i, dir: g.asc ? 1 : -1 }] : []; })(); }

  // Ancho de columnas ajustable arrastrando el borde de la cabecera. Solo vive mientras dura esta pantalla:
  // al refrescar o cambiar de pestaña se vuelve a construir la vista y recupera el ancho original.
  const cols = COLS.map(([c]) => h('col', { class: c }));
  const tablaG = h('table', { class: 'data tabla-gastos' + (conCentro ? ' con-centro' : '') + (verReg ? ' ver-reg' : '') });
  const btnAncho = h('button', { class: 'btn', type: 'button', hidden: true, title: 'Volver al ancho original de las columnas', onclick: () => restablecerAnchos() }, 'Restablecer columnas');
  function restablecerAnchos() { cols.forEach((c) => { c.style.width = ''; }); tablaG.style.width = ''; btnAncho.hidden = true; }
  const congelarAnchos = () => {
    if (tablaG.style.width) return;
    ths.forEach((t, i) => { cols[i].style.width = `${t.getBoundingClientRect().width}px`; });
    tablaG.style.width = `${ths.reduce((a, t) => a + t.getBoundingClientRect().width, 0)}px`;
  };
  ths.forEach((t, i) => {
    if (COLDEF[i].th || !COLDEF[i].orden && !COLDEF[i].label) return;
    t.style.position = 'relative';
    const asa = h('span', { class: 'col-resizer', title: 'Arrastra para cambiar el ancho', 'aria-hidden': 'true' });
    asa.addEventListener('click', (e) => e.stopPropagation());
    asa.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); congelarAnchos();
      const x0 = e.clientX, w0 = parseFloat(cols[i].style.width), tabla0 = parseFloat(tablaG.style.width);
      asa.setPointerCapture(e.pointerId); asa.classList.add('activo');
      const mover = (ev) => { const w = Math.max(24, w0 + ev.clientX - x0); cols[i].style.width = `${w}px`; tablaG.style.width = `${tabla0 + w - w0}px`; btnAncho.hidden = false; };
      const soltar = () => { asa.classList.remove('activo'); asa.removeEventListener('pointermove', mover); asa.removeEventListener('pointerup', soltar); asa.removeEventListener('pointercancel', soltar); };
      asa.addEventListener('pointermove', mover); asa.addEventListener('pointerup', soltar); asa.addEventListener('pointercancel', soltar);
    });
    t.append(asa);
  });

  const alFiltrar = () => { limite = POR_PAGINA; pintar(); };
  const filaFiltros = COLDEF.map((c, i) => {
    const t = h('th', { class: `${c.cls} th-filtro` });
    if (c.limpiar) {
      t.append(h('button', { type: 'button', class: 'ib', title: 'Quitar todos los filtros', 'aria-label': 'Quitar todos los filtros', onclick: () => {
        quitarFiltros();
      } }, '✕'));
      return t;
    }
    if (!c.filtro) return t;
    let ctl;
    if (c.filtro.tipo === 'fecha') {
      ctl = filtroFecha(cf.get(i), (d) => { if (fechaActiva(d)) cf.set(i, d); else cf.delete(i); guardaCf(); alFiltrar(); }, { compacto: true, etiqueta: c.label });
    } else if (c.filtro.tipo === 'select') {
      ctl = h('select', { class: 'ff', 'aria-label': c.filtro.aria }, h('option', { value: '' }, /c-tick|c-ico/.test(c.cls) ? '–' : c.cls === 'c-cat' ? 'Todas' : 'Todos'), c.filtro.opciones.map(([v, l]) => h('option', { value: v }, l)));
      ctl.addEventListener('change', () => { if (ctl.value) cf.set(i, ctl.value); else cf.delete(i); if (c.cls === 'c-cat') { cf.delete(iSub); pintarSubsFiltro(); } guardaCf(); alFiltrar(); });
    } else {
      ctl = h('input', { type: 'search', class: 'ff', placeholder: c.filtro.tipo === 'importe' ? '>100' : 'Filtrar', title: c.filtro.tipo === 'importe' ? 'Ejemplos: 100 · >100 · <50 · 100-200' : 'Contiene…', 'aria-label': `Filtro ${c.label}` });
      ctl.addEventListener('input', () => { const v = ctl.value.trim(); if (v) cf.set(i, v); else cf.delete(i); guardaCf(); alFiltrar(); });
    }
    controlesFiltro.push(ctl); ctlPorIdx.set(i, ctl);
    t.append(ctl);
    return t;
  });
  const iCat = COLDEF.findIndex((c) => c.cls === 'c-cat'), iSub = COLDEF.findIndex((c) => c.cls === 'c-sub');
  const selSubFiltro = filaFiltros[iSub].querySelector('select');
  function pintarSubsFiltro() {
    const cat = catPorId.get(cf.get(iCat));
    const subs = cat ? cat.subcategorias : [];
    selSubFiltro.replaceChildren(h('option', { value: '' }, 'Todas'), ...subs.map((x) => h('option', { value: x.id }, x.nombre)));
    selSubFiltro.disabled = !cat;
  }
  // restaurar los filtros de columna guardados (los que ya no existen se descartan)
  { const g = leerV('gastos.cf', {});
    for (const [k, v] of Object.entries(g || {})) { const i = COLDEF.findIndex((c) => c.filtro && (kCol(c) === k || (!k.includes('|') && c.cls === k))); if (i >= 0 && v) cf.set(i, v); }
    for (const [i, v] of [...cf]) {
      const ctl = ctlPorIdx.get(i); const fl = COLDEF[i].filtro;
      if (!ctl) { cf.delete(i); continue; }
      if (fl.tipo === 'fecha') { if (typeof v !== 'object') cf.delete(i); continue; }
      if (typeof v !== 'string') { cf.delete(i); continue; }
      if (fl.tipo === 'select' && i === iSub) continue;
      if (fl.tipo === 'select' && !fl.opciones.some(([o]) => o === v)) { cf.delete(i); continue; }
      ctl.value = v;
    }
    pintarSubsFiltro();
    const vs = cf.get(iSub); if (vs !== undefined) { selSubFiltro.value = vs; if (selSubFiltro.value !== vs) cf.delete(iSub); }
    guardaCf(); }

  function quitarFiltros() {
    cf.clear(); f.q = ''; fQ.value = ''; f.estado = ''; fEstado.value = '';
    for (const x of controlesFiltro) { if (x.poner) x.poner(FECHA_VACIA); else x.value = ''; }
    pintarSubsFiltro(); guardaCf(); alFiltrar();
  }
  aviso = crearAviso({
    obtener: () => [
      ['Búsqueda', f.q.trim() ? `«${f.q.trim()}»` : ''],
      ['Estado', f.estado ? fEstado.selectedOptions[0]?.textContent || f.estado : ''],
      ...[...cf].map(([i, v]) => {
        const c = COLDEF[i]; const et = c.title || c.label || 'Columna';
        if (c.filtro.tipo === 'fecha') return [et, describirFecha(v)];
        if (c.filtro.tipo === 'select') return [et, c.filtro.opciones.find(([o]) => o === v)?.[1] || subPorId.get(v)?.nombre || catPorId.get(v)?.nombre || v];
        return [et, c.filtro.tipo === 'importe' ? `importe ${v}` : `contiene «${v}»`];
      }),
    ],
    limpiar: quitarFiltros,
  });

  function pasaImporte(v, expr) {
    const n = (t) => importeEscrito(t) ?? NaN;
    let m;
    if ((m = expr.match(/^([<>]=?)\s*(.+)$/))) { const x = n(m[2]); return m[1] === '>' ? v > x : m[1] === '>=' ? v >= x : m[1] === '<' ? v < x : v <= x; }
    if ((m = expr.match(/^(.+?)\s*-\s*(.+)$/)) && Number.isFinite(n(m[1])) && Number.isFinite(n(m[2]))) return v >= n(m[1]) && v <= n(m[2]);
    return fmtEUR2(v).includes(expr) || (Number.isFinite(n(expr)) && Math.abs(v - n(expr)) < 0.005);
  }

  // Desempate: lo de una misma persona/empresa y fecha va junto y, en las nóminas, en el orden Nómina → SS → IRPF → resto
  const rangoNomina = (g) => { const t = normalizar(g.concepto || ''); return /^nomina/.test(t) ? 0 : /^(ss\b|seg\w* social)/.test(t) ? 1 : /^irpf/.test(t) ? 2 : 3; };
  const desempate = (a, b) => (b.fecha_factura || '').localeCompare(a.fecha_factura || '')
    || normalizar(a.empresa || '').localeCompare(normalizar(b.empresa || ''))
    || rangoNomina(a) - rangoNomina(b)
    || (a.concepto || '').localeCompare(b.concepto || '', 'es')
    || String(a.id).localeCompare(String(b.id));
  function filtrados() {
    const q = normalizar(f.q.trim());
    const enCentro = new Set(ctx.filtrarCentro(gastos));
    const activos = [...cf.entries()].map(([i, v]) => [COLDEF[i].filtro, v, typeof v === 'string' ? normalizar(v) : '']);
    const cmpCol = (k, a, b) => { const o = COLDEF[k].orden; const va = o(a), vb = o(b); return typeof va === 'string' ? va.localeCompare(vb, 'es', { sensitivity: 'base', numeric: true }) : va - vb; };
    const porPila = om.comparar(pila, cmpCol);
    return gastos.filter((g) => {
      if (esGastoB(g) !== modoB) return false; // efectivo sin factura: van en la ventana «Gastos B»
      if (!enCentro.has(g)) return false;
      if (f.estado === 'revisar' && g.revisado !== false) return false;
      if (f.estado === 'resaltados' && !g.resaltado) return false;
      if (f.estado === 'sin_pago' && esVerdad(g.pago)) return false;
      if (f.estado === 'sin_banca' && g.check_banca) return false;
      if (f.estado === 'sin_gestoria' && esVerdad(g.fiscontal)) return false;
      if (f.estado === 'sin_factura' && !g.sin_factura) return false;
      if (f.estado === 'sin_link' && (g.link_factura || g.sin_factura)) return false;
      if (f.estado === 'comentarios' && !(g.comentarios || '').trim()) return false;
      if (q && !normalizar(`${g.empresa} ${g.concepto} ${g.factura_nr} ${g.comentarios} ${g.cantidad}`).includes(q)) return false;
      for (const [fl, v, vn] of activos) {
        if (fl.tipo === 'fecha' && !pasaFecha(fl.valor(g), v)) return false;
        if (fl.tipo === 'select' && fl.valor(g) !== v) return false;
        if (fl.tipo === 'texto' && !normalizar(fl.valor(g) || '').includes(vn)) return false;
        if (fl.tipo === 'importe' && !pasaImporte(fl.valor(g), v)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (!pila.length) return (b.created_at || '').localeCompare(a.created_at || '') || desempate(a, b);
      return porPila(a, b) || desempate(a, b);
    });
  }

  // ---------- guardar una celda ----------
  async function guardar(g, cambios, el) {
    el?.classList.add('saving');
    try {
      const eraB = esGastoB(g);
      const nuevo = await actualizarGasto(g.id, cambios);
      Object.assign(g, nuevo);
      el?.classList.remove('saving');
      if (eraB !== esGastoB(g)) { toast(esGastoB(g) ? 'Pagado en efectivo y sin factura: pasa a «Gastos B»' : 'Ya no es efectivo sin factura: vuelve a Gastos'); ctx.refrescarResumen?.(); pintar(); return true; }
      if (el) { el.classList.add('saved'); setTimeout(() => el.classList.remove('saved'), 900); }
      actualizarTotales();
      if (['revisado', 'check_banca', 'fiscontal', 'link_factura', 'sin_factura', 'resaltado'].some((k) => k in cambios)) { ctx.refrescarResumen?.(); const tr = el?.closest('tr'); if (tr) { tr.className = ['clickable', ...clasesColor(g)].join(' '); tr.title = tituloColor(g) || ''; } }
      return true;
    } catch (ex) {
      el?.classList.remove('saving');
      toast('No se ha guardado: ' + ex.message, 'error');
      return false;
    }
  }

  const opciones = (valores, actual, vacio = '—') => [h('option', { value: '' }, vacio),
    ...[...new Set([...valores, ...(actual ? [actual] : [])])].map((v) => h('option', { value: v, selected: v === actual }, v))];
  const etq = (campo, g) => `${campo} · ${g.empresa || ''} ${g.concepto || ''}`.trim();

  function celdaTexto(g, campo, { cls = '', lista, formato = (v) => v ?? '', leer = (v) => v.trim() || null, label = campo } = {}) {
    const inp = h('input', { type: 'text', class: 'gc ' + cls, value: formato(g[campo]), 'aria-label': etq(label, g), list: lista, title: formato(g[campo]) || null, spellcheck: 'false' });
    inp.setAttribute('enterkeyhint', 'done'); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = formato(g[campo]); inp.blur(); } });
    inp.addEventListener('change', async () => {
      const v = leer(inp.value);
      if (v === undefined) { inp.value = formato(g[campo]); return; }
      if (v === g[campo] || (v === null && !g[campo])) { inp.value = formato(g[campo]); return; }
      if (!(await guardar(g, { [campo]: v }, inp))) inp.value = formato(g[campo]);
      else { inp.value = formato(g[campo]); inp.title = inp.value; }
    });
    return h('td', {}, inp);
  }
  // Nº de factura: si está vacío la casilla se sombrea en amarillo; en los gastos marcados «sin factura» se lee SIN FACTURA
  function celdaNFactura(g) {
    const td = celdaTexto(g, 'factura_nr', { cls: 'gc-nfac', label: 'Nº factura' });
    const inp = td.querySelector('input');
    const marcar = () => { const vacio = !inp.value.trim(); td.classList.toggle('nfac-vacio', vacio); inp.placeholder = vacio && g.sin_factura ? 'SIN FACTURA' : ''; };
    inp.addEventListener('input', marcar); inp.addEventListener('change', () => setTimeout(marcar, 0));
    marcar();
    return td;
  }
  // fecha: se puede escribir (dd/mm/aa) o elegir en el calendario que se abre al hacer clic
  function celdaFecha(g, campo, label) {
    const td = celdaTexto(g, campo, {
      cls: 'gc-fecha', label, formato: (v) => (v ? fmtFechaCorta(v) : ''),
      leer: (t) => { const v = parsearFecha(t); if (v === null) { toast('Fecha no válida. Usa dd/mm/aa.', 'error'); return undefined; } return v || null; },
    });
    const txt = td.querySelector('input');
    const cal = h('input', { type: 'date', class: 'cal-oculto', tabindex: '-1', 'aria-hidden': 'true', value: g[campo] || '' });
    cal.addEventListener('change', () => { if (!cal.value) return; txt.value = fmtFechaCorta(cal.value); txt.dispatchEvent(new Event('change')); });
    const abrir = () => { cal.value = g[campo] || ''; try { cal.showPicker(); } catch { /* navegador sin showPicker: se escribe a mano */ } };
    txt.addEventListener('click', abrir);
    txt.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); abrir(); } });
    td.classList.add('celda-fecha');
    td.append(cal);
    return td;
  }
  function celdaSelect(g, campo, valores, label) {
    const sel = h('select', { class: 'gc', 'aria-label': etq(label, g), title: g[campo] || '' }, opciones(valores, g[campo]));
    sel.addEventListener('change', async () => { if (!(await guardar(g, { [campo]: sel.value || null }, sel))) sel.value = g[campo] || ''; sel.title = sel.value; });
    return h('td', {}, sel);
  }
  function celdaCheck(g, campo, label, { valor = (v) => !!v, cambios = (on) => ({ [campo]: on }) } = {}) {
    const chk = h('input', { type: 'checkbox', checked: valor(g[campo]), 'aria-label': etq(label, g) });
    chk.addEventListener('change', async () => {
      chk.disabled = true;
      // doble seguridad: quitar la marca de «enviada a la gestoría» hace que la factura vuelva a salir como pendiente, así que se pregunta antes
      if (campo === 'fiscontal' && !chk.checked && esVerdad(g.fiscontal)
        && !(await confirmar({ titulo: 'Quitar «enviada a gestoría»', texto: `«${g.empresa || ''} ${g.factura_nr || ''}» consta como enviada${g.fiscontal_fecha ? ' el ' + fmtFecha(g.fiscontal_fecha) : ''}. Si quitas la marca volverá a salir como pendiente de enviar. ¿Seguro?`, ok: 'Quitar marca', peligro: true }))) { chk.checked = true; chk.disabled = false; return; }
      if (!(await guardar(g, cambios(chk.checked), chk))) chk.checked = !chk.checked; chk.disabled = false; tituloGestoria();
    });
    const td = h('td', { class: 'center' }, chk, campo === 'check_banca' ? h('button', { type: 'button', class: 'link-btn small', title: 'Ver con qué pago o abono del banco está conciliado', 'aria-label': etq('Ver conciliación', g), onclick: (e) => { e.stopPropagation(); verPagosDeGasto(g); } }, '↔') : null);
    const tituloGestoria = () => { if (campo === 'fiscontal') td.title = esVerdad(g.fiscontal) ? `Enviada a la gestoría${g.fiscontal_fecha ? ' el ' + fmtFecha(g.fiscontal_fecha) : ''}` : 'Sin enviar a la gestoría'; };
    tituloGestoria();
    return td;
  }

  // colores de fila: resaltado manual (amarillo), añadido por otra persona sin revisar (naranja claro), sin factura (amarillo clarito)
  const faltaFactura = (g) => !g.link_factura && !g.sin_factura;
  function clasesColor(g) {
    if (g.resaltado) return ['resaltado'];
    if (g.revisado === false) return ['pendiente-rev'];
    if (faltaFactura(g)) return ['falta-fra'];
    return [];
  }
  function tituloColor(g) {
    return [g.resaltado ? 'Resaltado' : null, g.revisado === false ? (g.created_by && g.created_by !== state.session?.user?.id ? 'Añadido por otra persona: pendiente de revisar' : 'Marcado para revisar') : null, faltaFactura(g) ? 'Falta la factura' : null].filter(Boolean).join(' · ') || null;
  }

  function fila(g) {
    const chk = h('input', { type: 'checkbox', checked: seleccion.has(g.id), 'aria-label': `Seleccionar ${g.empresa || ''} ${g.concepto || ''}`,
      onchange: () => { if (chk.checked) seleccion.add(g.id); else seleccion.delete(g.id); importe.classList.toggle('imp-sel', chk.checked); pintarBarra(); } });

    // contable (mes del curso)
    const selMes = h('select', { class: 'gc', 'aria-label': etq('Mes contable', g) }, MESES.map((m) => h('option', { value: m, selected: m === g.mes }, etiquetaContable(m))));
    if (!g.mes) selMes.prepend(h('option', { value: '', selected: true }, '—'));
    selMes.addEventListener('change', async () => { if (!(await guardar(g, { mes: selMes.value }, selMes))) selMes.value = g.mes || ''; });

    // categoría / subcategoría dependientes
    const selCat = h('select', { class: 'gc', 'aria-label': etq('Categoría del gasto', g) },
      h('option', { value: '' }, g.categoria_texto ? `(${g.categoria_texto})` : '—'),
      taxonomia.map((c) => h('option', { value: c.id, selected: c.id === g.categoria_id }, tituloCategoria(c.nombre))));
    const selSub = h('select', { class: 'gc', 'aria-label': etq('Subcategoría del gasto', g) });
    const pintarSubFila = () => {
      const cat = catPorId.get(selCat.value);
      selSub.replaceChildren(h('option', { value: '' }, cat ? 'Elige…' : (g.subcategoria_texto ? `(${g.subcategoria_texto})` : '—')),
        ...(cat ? cat.subcategorias.map((s) => h('option', { value: s.id, selected: s.id === g.subcategoria_id }, s.nombre)) : []));
      selSub.classList.toggle('falta', !!cat && !selSub.value);
      selCat.title = selCat.selectedOptions[0]?.textContent || ''; selSub.title = selSub.selectedOptions[0]?.textContent || '';
    };
    pintarSubFila();
    selCat.addEventListener('change', async () => {
      const cat = catPorId.get(selCat.value);
      const unica = cat && cat.subcategorias.length === 1 ? cat.subcategorias[0] : null;
      const ok = await guardar(g, { categoria_id: cat?.id || null, categoria_texto: cat ? tituloCategoria(cat.nombre) : null, subcategoria_id: unica?.id || null, subcategoria_texto: unica?.nombre || null }, selCat);
      if (!ok) selCat.value = g.categoria_id || '';
      pintarSubFila();
      if (ok && !unica && cat) selSub.focus();
    });
    selSub.addEventListener('change', async () => {
      const sub = subPorId.get(selSub.value);
      if (!(await guardar(g, { subcategoria_id: sub?.id || null, subcategoria_texto: sub?.nombre || null }, selSub))) selSub.value = g.subcategoria_id || '';
      pintarSubFila();
    });

    // factura adjunta
    let factura;
    if (g.sin_factura) factura = h('span', { class: 'sf', title: 'Marcado sin factura' }, 's/f');
    else if (g.link_factura) {
      const url = /^https?:\/\//i.test(g.link_factura) ? g.link_factura : null;
      factura = esArchivoSubido(g.link_factura) || url
        ? h('button', { type: 'button', class: 'ib ok', title: 'Abrir la factura', 'aria-label': etq('Abrir factura', g), onclick: () => (url ? window.open(url, '_blank', 'noopener') : abrirFactura(g.link_factura)) }, svg(ICO.doc))
        : h('span', { class: 'ib ok', title: g.link_factura }, svg(ICO.doc));
    } else {
      factura = botonSubirFactura({ clase: 'ib warn', etiqueta: '', carpeta: () => curso.nombre, destino: () => carpetaFacturaOD(g, nombreCentro.get(g.centro_id)),
        onSubido: async (link) => { if (await guardar(g, { link_factura: link, sin_factura: false })) { toast('Factura adjuntada'); pintar(); } } });
      const b = factura.querySelector('button'); b.title = 'Adjuntar la factura (PDF o foto)'; b.setAttribute('aria-label', etq('Adjuntar factura', g)); b.append(svg(ICO.subir));
    }

    // comentarios
    const tieneCom = !!(g.comentarios || '').trim();
    const btnCom = h('button', { type: 'button', class: 'ib' + (tieneCom ? ' activo' : ' tenue'), title: tieneCom ? g.comentarios : 'Añadir comentario', 'aria-label': etq(tieneCom ? 'Ver comentario' : 'Añadir comentario', g),
      onclick: () => editarComentario(g) }, svg(tieneCom ? ICO.comentLleno : ICO.coment));

    const importe = celdaTexto(g, 'cantidad', { cls: 'gc-num', label: 'Importe', formato: (v) => fmtEUR2(num(v)).replace(/\s?€/, ''),
      leer: (t) => { const n = importeEscrito(t); if (n === null || !Number.isFinite(n)) { toast('Importe no válido.', 'error'); return undefined; } return n; } });

    const marcaImp = () => importe.classList.toggle('imp-sel', seleccion.has(g.id));
    marcaImp();
    importe.addEventListener('mousedown', (e) => { if (modoSuma || e.ctrlKey || e.metaKey) e.preventDefault(); }, true);
    importe.addEventListener('click', (e) => {
      if (!(modoSuma || e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      if (seleccion.has(g.id)) seleccion.delete(g.id); else seleccion.add(g.id);
      chk.checked = seleccion.has(g.id); marcaImp(); pintarBarra();
    }, true);
    const tr = h('tr', { class: ['clickable', ...clasesColor(g)].join(' '), dataset: { id: g.id }, title: tituloColor(g) },
      h('td', { class: 'col-check' }, chk),
      celdaFecha(g, 'fecha_factura', 'Fecha factura'),
      h('td', {}, selMes),
      celdaSelect(g, 'tipo', LISTAS.tipo, 'Tipo'),
      celdaTexto(g, 'empresa', { lista: 'dl-g-empresa', label: 'Empresa' }),
      celdaNFactura(g),
      celdaTexto(g, 'concepto', { label: 'Concepto' }),
      h('td', {}, selCat), h('td', {}, selSub),
      celdaSelect(g, 'periodicidad', LISTAS.periodicidad, 'Periodicidad'),
      celdaSelect(g, 'metodo_pago', LISTAS.metodo_pago, 'Método de pago'),
      importe,
      celdaCheck(g, 'pago', 'Pagado', { valor: esVerdad, cambios: (on) => ({ pago: on ? 'True' : 'False' }) }),
      celdaCheck(g, 'check_banca', 'Comprobado en banco'),
      celdaCheck(g, 'fiscontal', 'Enviada a gestoría', { valor: esVerdad, cambios: (on) => ({ fiscontal: on ? 'True' : 'False', fiscontal_fecha: on ? hoyISO() : null }) }),
      h('td', { class: 'reg-fecha', title: g.created_at ? `Registrado el ${fmtFechaHora(g.created_at)}` : null }, fmtFechaHora(g.created_at)),
      h('td', { class: 'center' }, factura),
      h('td', { class: 'center' }, btnCom),
      h('td', { class: 'center' }, h('button', { type: 'button', class: 'ib', title: 'Abrir la ficha completa (NIF, IBAN, dividir, borrar…)', 'aria-label': etq('Abrir ficha', g), onclick: () => editar(g) }, svg(ICO.mas))));
    [...tr.children].forEach((td, i) => td.classList.add(...COLS[i][0].split(' ')));
    return tr;
  }

  async function editarComentario(g) {
    const ta = h('textarea', { class: 'input-nota', rows: 5, 'aria-label': 'Comentario' }, g.comentarios || '');
    setTimeout(() => ta.focus(), 80);
    const ok = await confirmar({ titulo: `Comentario · ${g.empresa || ''}`, texto: h('div', {}, h('p', { class: 'muted' }, `${g.concepto || ''} · ${fmtEUR2(num(g.cantidad))}`), ta), ok: 'Guardar' });
    if (!ok) return;
    const v = ta.value.trim() || null;
    if (v === (g.comentarios || null)) return;
    if (await guardar(g, { comentarios: v })) { toast('Comentario guardado'); pintar(); }
  }

  let listaActual = [];
  function actualizarTotales() {
    const total = listaActual.reduce((s, g) => s + num(g.cantidad), 0);
    const generales = gastos.filter((g) => esGastoB(g) === modoB);
    titulo.textContent = `${listaActual.length} de ${generales.length} gastos · total ${fmtEUR2(total)}`;
    // Pendiente de pago: gastos metidos y no marcados como pagados (los abonos, con importe negativo, restan)
    const sinPagar = (l) => l.filter((g) => !esVerdad(g.pago));
    const suma = (l) => l.reduce((a, g) => a + num(g.cantidad), 0);
    const todos = sinPagar(ctx.filtrarCentro(generales)), vista = sinPagar(listaActual);
    pendPago.replaceChildren(h('strong', {}, `Falta por pagar: ${fmtEUR2(suma(todos))}`), ` en ${todos.length} ${todos.length === 1 ? 'gasto' : 'gastos'} sin marcar como pagados`,
      vista.length !== todos.length || listaActual.length !== generales.length ? ` · en la vista actual: ${fmtEUR2(suma(vista))} (${vista.length})` : '');
    pendPago.tabIndex = todos.length ? 0 : -1;
    pendPago._pendientes = todos;
  }
  // Al pasar el ratón por «Falta por pagar» se ve, mientras se mantiene encima, la lista de gastos que faltan por pagar
  function listaPendientes() {
    const todos = [...(pendPago._pendientes || [])].sort((a, b) => (a.fecha_factura || '').localeCompare(b.fecha_factura || '') || (a.empresa || '').localeCompare(b.empresa || '', 'es'));
    if (!todos.length) return null;
    const MAX = 40;
    return h('div', { class: 'pend-lista', role: 'tooltip' },
      h('table', {}, h('tbody', {}, todos.slice(0, MAX).map((g) => h('tr', {},
        h('td', { class: 'pl-fecha' }, g.fecha_factura ? fmtFechaCorta(g.fecha_factura) : ''),
        h('td', { class: 'pl-emp' }, g.empresa || '—', g.concepto ? h('span', { class: 'muted' }, ' · ' + g.concepto) : null),
        h('td', { class: 'pl-imp' }, fmtEUR2(num(g.cantidad))))))),
      todos.length > MAX ? h('div', { class: 'muted small' }, `… y ${todos.length - MAX} más`) : null);
  }
  function mostrarPendientes() { ocultarPendientes(); const l = listaPendientes(); if (l) pendPago.append(l); }
  function ocultarPendientes() { pendPago.querySelector('.pend-lista')?.remove(); }
  pendPago.addEventListener('mouseenter', mostrarPendientes);
  pendPago.addEventListener('mouseleave', ocultarPendientes);
  pendPago.addEventListener('focus', mostrarPendientes);
  pendPago.addEventListener('blur', ocultarPendientes);

  function pintar() {
    const lista = filtrados();
    listaActual = lista;
    actualizarTotales();
    btnUltimo.hidden = !pila.length;
    for (const t of ths) if (t._col !== undefined) {
      t.setAttribute('aria-sort', om.ariaSort(pila, t._col));
      const fl = om.flecha(pila, t._col); t._flecha.textContent = fl ? ' ' + fl : '';
    }
    if (!lista.length) {
      clear(tbody, h('tr', {}, h('td', { colspan: String(COLS.length), class: 'empty' }, gastos.length ? 'Ningún gasto coincide con los filtros.' : `Todavía no hay gastos en ${curso.nombre}.`)));
    } else clear(tbody, lista.slice(0, limite).map(fila));
    chkTodos.checked = lista.length > 0 && lista.every((g) => seleccion.has(g.id));
    pintarAviso();
    pintarBarra();
    aviso.actualizar();
    clear(pie,
      h('span', {}, lista.length > limite ? `Mostrando ${limite} de ${lista.length}` : `${lista.length} gastos`),
      lista.length > limite ? h('button', { class: 'btn', onclick: () => { limite += POR_PAGINA * 3; pintar(); } }, 'Mostrar más') : null);
  }

  // datos que se repiten al duplicar un gasto; fecha de factura de hoy, sin nº de factura, pago, factura adjunta ni comentarios
  const copiaDeGasto = (g) => {
    const base = Object.fromEntries(['tipo', 'empresa', 'concepto', 'cantidad', 'categoria_id', 'subcategoria_id', 'categoria_texto', 'subcategoria_texto', 'periodicidad', 'metodo_pago', 'nif', 'iban', 'swift', 'centro_id']
      .filter((k) => g[k] != null && g[k] !== '').map((k) => [k, g[k]]));
    // un gasto de «Gastos B» (efectivo y sin factura) se duplica como gasto B, pagado: si no, la copia saltaría a Gastos
    return esGastoB(g) ? { ...base, sin_factura: true, pago: 'True', fecha_pago: hoyISO(), check_banca: true } : base;
  };
  function editar(g) {
    abrirGastoForm({
      gasto: g, ctx,
      onGuardado: (nuevo) => { reemplazar(g, nuevo); },
      onBorrado: () => { gastos = gastos.filter((x) => x.id !== g.id); ctx.setGastos(curso.id, gastos); pintar(); },
      onDuplicar: (orig) => nuevoGasto(copiaDeGasto(orig)),
      onDividido: (actualizado, creados) => { gastos = gastos.map((x) => (x.id === g.id ? actualizado : x)); gastos.unshift(...creados); ctx.setGastos(curso.id, gastos); pintar(); },
    });
  }
  function reemplazar(viejo, nuevo) {
    gastos = gastos.filter((x) => x.id !== (viejo && viejo.id));
    if (nuevo.curso_id === curso.id) gastos.unshift(nuevo);
    else ctx.invalidar(nuevo.curso_id);
    if (esGastoB(nuevo) !== modoB) toast(esGastoB(nuevo) ? 'Pagado en efectivo y sin factura: está en «Gastos B»' : 'No es efectivo sin factura: está en Gastos');
    ctx.setGastos(curso.id, gastos);
    pintar();
  }
  // nómina escaneada: se crean de una vez los gastos marcados (nómina, SS, IRPF)
  async function guardarVariosEscaneo(lista) {
    try {
      const nuevos = await crearGastos(lista);
      nuevos.forEach((g) => reemplazar(null, g));
      toast(`${nuevos.length} ${nuevos.length === 1 ? 'gasto creado' : 'gastos creados'}`);
    } catch (ex) { toast('No se han guardado los gastos: ' + ex.message, 'error'); }
  }
  function nuevoGasto(inicial, escaneo) {
    if (modoB) inicial = { metodo_pago: 'Efectivo', sin_factura: true, pago: 'True', ...(inicial || {}) };
    abrirGastoForm({ gasto: null, ctx, inicial, escaneo, onGuardado: (nuevo) => reemplazar(null, nuevo), onBorrado: () => {} });
  }
  function exportar() {
    const cols = ['fecha_factura', 'mes', 'contable', 'tipo', 'empresa', 'factura_nr', 'concepto', 'fecha_pago', 'cantidad', 'categoria', 'subcategoria', 'periodicidad', 'metodo_pago', 'pago', 'check_banca', 'fiscontal', 'fiscontal_fecha', 'sin_factura', 'link_factura', 'nif', 'iban', 'swift', 'comentarios'];
    const filas = filtrados().map((g) => cols.map((c) => {
      if (c === 'categoria') return tituloCategoria(catPorId.get(g.categoria_id)?.nombre || g.categoria_texto || '');
      if (c === 'subcategoria') return subPorId.get(g.subcategoria_id)?.nombre || g.subcategoria_texto || '';
      if (c === 'contable') return etiquetaContable(g.mes);
      if (c === 'cantidad') return num(g.cantidad).toFixed(2).replace('.', ',');
      if (c.startsWith('fecha') || c === 'fiscontal_fecha') return g[c] ? fmtFecha(g[c]) : '';
      if (c === 'pago' || c === 'fiscontal') return esVerdad(g[c]) ? 'Sí' : 'No';
      if (typeof g[c] === 'boolean') return g[c] ? 'Sí' : 'No';
      return g[c] ?? '';
    }));
    descargarCSV(`gastos_${curso.nombre}.csv`, [cols, ...filas]);
  }

  const empresasDL = h('datalist', { id: 'dl-g-empresa' }, [...new Set([...gastos.map((g) => g.empresa).filter(Boolean), ...(state.empresas || []).map((e) => e.nombre_comercial)])].sort((a, b) => a.localeCompare(b, 'es')).map((v) => h('option', { value: v })));

  // aviso de gastos añadidos con el escáner y pendientes de revisar
  const avisoRevision = h('div', { class: 'banner banner-revision', hidden: true });
  // pendientes de otros cursos (p.ej. un ticket de hoy mientras se mira el curso anterior)
  let otrosPend = [];
  getGastosPendientes().then((l) => { otrosPend = l.filter((g) => g.curso_id !== curso.id); pintarAviso(); }).catch(() => {});
  function pintarAviso() {
    const pend = ctx.filtrarCentro(gastos).filter((g) => g.revisado === false);
    const porCurso = new Map();
    for (const g of otrosPend) porCurso.set(g.curso_id, (porCurso.get(g.curso_id) || 0) + 1);
    avisoRevision.hidden = !pend.length && !porCurso.size;
    if (avisoRevision.hidden) return;
    const irA = [...porCurso.entries()].map(([id, n]) => h('button', { class: 'btn small', type: 'button', onclick: () => ctx.irACurso(id, 'revisar') }, `${n} en el curso ${ctx.state.cursos.find((c) => c.id === id)?.nombre || '?'}`));
    clear(avisoRevision,
      pend.length ? h('span', {}, h('strong', {}, pend.length === 1 ? '1 gasto pendiente de revisar' : `${pend.length} gastos pendientes de revisar`), ` (en naranja: añadidos por otra persona o marcados para revisar) · ${fmtEUR2(pend.reduce((s0, g) => s0 + num(g.cantidad), 0))} `)
        : h('span', {}, h('strong', {}, 'Gastos pendientes de revisar en otro curso: ')),
      pend.length ? h('button', { class: 'btn small', type: 'button', onclick: () => { fEstado.value = 'revisar'; f.estado = 'revisar'; limite = POR_PAGINA; pintar(); } }, 'Ver solo esos') : null,
      pend.length && ctx.puedeEditar() ? h('button', { class: 'btn small', type: 'button', onclick: () => { pend.forEach((g) => seleccion.add(g.id)); pintar(); } }, 'Seleccionarlos') : null,
      ...irA);
  }
  if (ctx.state.filtroInicial) { f.estado = ctx.state.filtroInicial; ctx.state.filtroInicial = null; }
  if (/pendientes/.test(window.location.hash)) f.estado = 'revisar';
  if (f.estado && ![...fEstado.options].some((o) => o.value === f.estado)) f.estado = '';
  fEstado.value = f.estado; fQ.value = f.q;

  const nB = ctx.filtrarCentro(gastos).filter(esGastoB).length;
  const ventanas = h('div', { class: 'segmented ventanas-gastos', role: 'tablist', 'aria-label': 'Hoja de gastos' },
    h('a', { class: 'seg-btn', role: 'tab', href: '#/gastos', 'aria-selected': String(!modoB) }, 'Gastos'),
    h('a', { class: 'seg-btn', role: 'tab', href: '#/gastos_b', 'aria-selected': String(modoB), title: 'Pagos en efectivo y sin factura' }, `Gastos B · efectivo sin factura${nB ? ` (${nB})` : ''}`));

  clear(view,
    ventanas,
    avisoRevision,
    h('div', { class: 'banner' }, h('span', {}, 'Los cambios de la tabla se guardan al salir de cada celda. ', h('strong', {}, 'Deshacer'), ' (arriba, o Ctrl+Z fuera de un campo) vuelve atrás el último cambio.')),
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', {}, modoB ? `Gastos B · ${curso.nombre}` : `Gastos · ${curso.nombre}`), titulo, pendPago, btnUltimo,
        modoB ? h('div', { class: 'count small muted' }, 'Pagos en efectivo y sin factura (las dos cosas). No salen en Gastos ni en lo que se envía a la gestoría; en los balances sí cuentan (en Balance se pueden quitar).') : null),
      h('div', { class: 'section-actions' },
        btnSuma,
        btnReg,
        btnAncho,
        h('button', { class: 'btn', onclick: exportar }, 'Exportar CSV'),
        h('button', { class: 'btn', onclick: () => generarGastosDelMes(ctx, { curso, gastos, onCreados: (creados) => { gastos.unshift(...creados); ctx.setGastos(curso.id, gastos); pintar(); } }) }, 'Generar gastos del mes'),
        h('button', { class: 'btn', onclick: () => abrirEscaner(ctx, { onDatos: (inicial, info) => (info?.listo ? guardarVariosEscaneo([modoB ? { metodo_pago: 'Efectivo', sin_factura: true, pago: 'True', ...inicial } : inicial]) : nuevoGasto(inicial, info)), onVarios: guardarVariosEscaneo }) }, 'Escanear factura'),
        h('button', { class: 'btn primary', onclick: () => nuevoGasto() }, '+ Nuevo gasto'))),
    h('div', { class: 'filters filters-gastos' }, h('div', { class: 'search' }, fQ), fEstado),
    aviso,
    barra, empresasDL,
    h('div', { class: 'table-wrap' }, (tablaG.append(h('colgroup', {}, cols), h('thead', {}, h('tr', {}, ths), h('tr', { class: 'fila-filtros' }, filaFiltros)), tbody), tablaG)),
    pie);
  pintar();
}
