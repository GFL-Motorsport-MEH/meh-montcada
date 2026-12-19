// Piezas de interfaz compartidas por las pantallas de Academia.
import { h, clear, normalizar } from '../ui.js';
import { colorPersona } from '../personas.js';
import { leerV, guardarV, filtroFecha, pasaFecha, aISO, fechaActiva, describirFecha, crearAviso, FECHA_VACIA } from '../vista.js';
import { ordenGuardado, guardarOrden } from '../orden-compartido.js';
import * as om from '../orden-multi.js';
import * as api from './api.js';

export const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DIAS_CORTO = ['', 'L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const esVerdad = (v) => v === true || /^(true|1|x|si|sí|verdadero)$/i.test(String(v ?? '').trim());
// color de cada modalidad (como en el horario en papel: KIDS amarillo, TEENS naranja, ADULTS rosa…)
export const COLORES_MODALIDAD = [['baby', '#5aa469'], ['kids', '#d9b72e'], ['teen', '#e08a3c'], ['adult', '#d76f9a'], ['1 to 1', '#4f7cff'], ['one to one', '#4f7cff'], ['extra', '#8c6bc8'], ['speaking', '#26a69a'], ['empresa', '#7a8a99']];
export function colorGrupo(g) {
  const t = `${g.modalidad || ''} ${g.nombre || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return (COLORES_MODALIDAD.find(([k]) => t.includes(k)) || [0, '#8c8a81'])[1];
}
// niveles de la academia, en tonos pastel como en el Excel: L1 amarillo · L2 azul · L3 rojo · L4 verde · L5 gris (negro suave)
// (el texto puede ser «Level 3», «L3», «3»…)
export const COLORES_NIVEL = { 1: ['#f9f3b0', '#4a4100'], 2: ['#c9def5', '#173a63'], 3: ['#f4b6b6', '#5c1212'], 4: ['#cfe8c6', '#1f4a17'], 5: ['#c4c4c8', '#222'] };
export function nivelNum(n) {
  const m = /^\s*(?:level|nivel|l)?\s*([1-5])\s*$/i.exec(String(n ?? ''));
  return m ? Number(m[1]) : null;
}
export const colorNivel = (n) => (COLORES_NIVEL[nivelNum(n)] || [])[0] || null;
export function pillNivel(n) {
  const k = nivelNum(n);
  if (!k) return n ? h('span', { class: 'muted' }, String(n)) : '';
  const [bg, fg] = COLORES_NIVEL[k];
  return h('span', { class: 'ac-nivel', style: `background:${bg};color:${fg}`, title: `Nivel ${k}` }, `L${k}`);
}
export const nombreAlumno = (a) => (a ? `${a.apellidos}, ${a.nombre}` : '—');
export const hhmm = (t) => (t || '').slice(0, 5);

export function edad(fechaNac) {
  if (!fechaNac) return '';
  const n = new Date(fechaNac); const hoy = new Date();
  let e = hoy.getFullYear() - n.getFullYear();
  if (hoy.getMonth() < n.getMonth() || (hoy.getMonth() === n.getMonth() && hoy.getDate() < n.getDate())) e--;
  return e;
}

// campo de formulario con etiqueta
export function campo(label, input, { full = false, req = false } = {}) {
  return h('label', { class: 'field' + (full ? ' full' : '') }, h('span', {}, label, req ? h('span', { class: 'req' }, ' *') : null), input);
}
export const txt = (value, extra = {}) => h('input', { type: 'text', value: value ?? '', ...extra });
export const area = (value, extra = {}) => h('textarea', { rows: 3, ...extra }, value ?? '');
export const fecha = (value, extra = {}) => h('input', { type: 'date', value: value || '', ...extra });
// enteros (step 1) como número del navegador; con decimales, texto donde «,» y «.» valen igual (ver data-punto en ui.js)
export const numero = (value, extra = {}) => (extra.step === '1'
  ? h('input', { type: 'number', step: '1', inputmode: 'numeric', value: value ?? '', ...extra })
  : h('input', { type: 'text', inputmode: 'decimal', 'data-punto': '1', autocomplete: 'off', step: '0.01', value: value ?? '', ...extra }));
export function sel(opciones, valor, { vacio, ...extra } = {}) {
  const ops = opciones.map((o) => (Array.isArray(o) ? o : [o, o]));
  if (valor && !ops.some(([v]) => v === valor)) ops.push([valor, valor]);
  return h('select', extra, vacio !== undefined ? h('option', { value: '' }, vacio) : null, ops.map(([v, l]) => h('option', { value: v, selected: v === (valor ?? '') }, l)));
}

// edad en años a partir de la fecha de nacimiento o del texto de «edad» («8», «4 años», «2016», «2016-09-22»); null si no se entiende
export function edadNumerica(texto, fnac) {
  if (fnac) { const e = edad(fnac); return e === '' || Number.isNaN(e) ? null : e; }
  const t = String(texto ?? '').trim(); if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return edad(t);
  if (/^\d{4}$/.test(t)) return Number(t) >= 1930 ? new Date().getFullYear() - Number(t) : null;
  const m = /^(\d{1,3})\s*(años?|a)?\b/i.exec(t);
  return m ? Number(m[1]) : null;
}
// valor de una lista «nivel» cuyo tramo de edad contiene la edad dada (items = [{ valor, edad_min, edad_max }])
export const nivelPorEdad = (items, e) => (e == null ? null : (items || []).find((x) => x.edad_min != null && x.edad_max != null && e >= x.edad_min && e <= x.edad_max) || null);

// panel lateral (como el de gastos): devuelve { cerrar, cuerpo, pie }
export function drawer({ titulo, ancho, onCerrar }) {
  const cuerpo = h('div', { class: 'drawer-body' });
  const pie = h('div', { class: 'drawer-foot' });
  const cerrar = () => { overlay.remove(); document.removeEventListener('keydown', onKey); onCerrar?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.overlay.modal-center')) cerrar(); };
  const panel = h('div', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', style: ancho ? `width:min(${ancho}px,100%)` : null },
    h('div', { class: 'drawer-head' }, h('h2', { style: 'font-size:17px' }, titulo), h('button', { class: 'btn ghost', type: 'button', onclick: cerrar, 'aria-label': 'Cerrar' }, '✕')),
    cuerpo, pie);
  const overlay = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === overlay) cerrar(); } }, panel);
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  return { cerrar, cuerpo, pie, panel };
}

// color estable por nombre y círculo con las siglas de una persona (o «?» si no hay nadie asignado)
export const colorDe = (s) => { const c = colorPersona(s); if (c) return c; let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${x % 360} 42% 40%)`; };
export const iniciales = (n) => String(n).trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
export const avatarDe = (nombre, siglas) => (nombre
  ? h('span', { class: 'ac-av', title: nombre, style: `background:${colorDe(nombre)}` }, siglas || iniciales(nombre))
  : h('span', { class: 'ac-av vacio', title: 'Sin asignar' }, '?'));

// cabecera de sección con título, contador y acciones
export function cabecera(titulo, sub, ...acciones) {
  return h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, titulo), sub ? h('div', { class: 'count' }, sub) : null), h('div', { class: 'section-actions' }, ...acciones));
}

// tabla con columnas [{t:'Título', v:(fila)=>nodo|texto, num?:bool, s?:(fila)=>valor para ordenar/filtrar, sin?:true para no ordenar ni filtrar}].
// Pulsar un título ordena (A→Z, Z→A, sin orden); bajo los títulos hay un filtro por columna (lista si tiene pocos valores distintos).
// El orden (de todo el equipo) y los filtros (de cada usuario) se recuerdan al refrescar la página (por tabla, según sus títulos).
// Las columnas de fecha filtran entre fechas / posterior / anterior / igual; las de estado, tipo, nivel… son siempre un desplegable.
const ESTADO_TABLAS = new Map();
const textoCelda = (c, f) => {
  const v = c.s ? c.s(f) : c.v(f);
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map((x) => (x && x.textContent !== undefined ? x.textContent : String(x ?? ''))).join(' ').trim();
  return (v.textContent !== undefined ? v.textContent : String(v)).replace(/\s+/g, ' ').trim();
};
const comoNumero = (t) => { const m = /^-?\s*\d[\d.,]*/.exec(t.replace(/[€%\s]/g, '')); return m && /^-?[\d.,]+$/.test(t.replace(/[€%\s]/g, '')) ? parseFloat(m[0].replace(/\./g, (x, i, str) => (str.includes(',') ? '' : x)).replace(',', '.')) : null; };
// «15/06/2026» o «15/06/26» → número aaaammdd, para ordenar por la fecha real y no por el día
const comoFecha = (t) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t); return m ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) * 10000 + +m[2] * 100 + +m[1] : null; };
const comparar = (a, b) => {
  if (a === b) return 0;
  if (a === '' || a === '—') return 1; // los vacíos siempre al final
  if (b === '' || b === '—') return -1;
  const fa = comoFecha(a); const fb = comoFecha(b);
  if (fa !== null && fb !== null) return fa - fb;
  const na = comoNumero(a); const nb = comoNumero(b);
  if (na !== null && nb !== null) return na - nb;
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
};

const ES_ESTADO = /estado|situaci[oó]n|^tipo$|nivel|servicio|m[eé]todo|modo|banco|centro|categor[ií]a|^pagad|^pago$|^cobr|^cuota$/i;
const hashCorto = (t) => { let x = 5381; for (const c of t) x = ((x << 5) + x + c.charCodeAt(0)) >>> 0; return x.toString(36); };

export function tabla(cols, filas, { onClick, vacio = 'Sin datos todavía.', clase = '', ordenable = true, claseFila } = {}) {
  if (!filas.length) return h('div', { class: 'card empty' }, vacio);
  const clave = cols.map((c) => c.t).join('|');
  const claveLS = 'tabla.' + hashCorto(clave);
  let est = ESTADO_TABLAS.get(clave);
  if (!est) { // orden: la última elegida por cualquiera del equipo (servidor); filtros: los de este usuario (se mantienen al refrescar)
    const g = ordenGuardado('tabla:' + clave);
    const porT = (t) => cols.findIndex((c) => c.t === t);
    const col = g && g.t ? porT(g.t) : -1;
    const pila = g?.pila ? om.deGuardado(g.pila, porT) : (col >= 0 ? [{ k: col, dir: g.dir === -1 ? -1 : 1 }] : []); // varias columnas: la última pulsada manda y las anteriores desempatan
    const f = leerV(claveLS, null)?.filtros;
    est = { pila, filtros: f && typeof f === 'object' ? f : {} };
  }
  ESTADO_TABLAS.set(clave, est);
  const guardaFiltros = () => guardarV(claveLS, { filtros: est.filtros });
  const util = ordenable && filas.length > 1;
  const textos = util ? filas.map((f) => cols.map((c) => (c.sin || !c.t ? '' : textoCelda(c, f)))) : [];
  const filtrable = cols.map((c, j) => util && !c.sin && !!c.t && textos.some((t) => t[j] !== ''));
  const distintos = cols.map((c, j) => (filtrable[j] ? [...new Set(textos.map((t) => t[j]).filter(Boolean))] : []));
  // fechas: todas las celdas con texto son «dd/mm/aaaa»; estados y listas cortas: siempre un desplegable con sus opciones
  const esFecha = cols.map((c, j) => filtrable[j] && distintos[j].length > 0 && distintos[j].every((t) => comoFecha(t) !== null));
  const esLista = cols.map((c, j) => filtrable[j] && !esFecha[j] && distintos[j].length > 1 && (ES_ESTADO.test(c.t.trim()) || (distintos[j].length <= 14 && filas.length > 12)));
  cols.forEach((c, j) => { // un filtro guardado que ya no existe (otro valor de lista, otro tipo de columna) se descarta
    const v = est.filtros[c.t];
    if (v === undefined) return;
    if (!filtrable[j] || (esFecha[j] ? typeof v !== 'object' : typeof v !== 'string') || (esLista[j] && !distintos[j].includes(v))) delete est.filtros[c.t];
  });
  const nota = h('div', { class: 'ac-tabla-nota count' });
  const tbody = h('tbody');
  const ths = cols.map((c, j) => {
    const th = h('th', { class: (c.num ? 'num ' : '') + (filtrable[j] ? 'sortable' : ''), title: filtrable[j] ? 'Pulsa para ordenar' : null }, c.t, ' ', h('span', { class: 'ac-orden' }));
    if (filtrable[j]) th.addEventListener('click', () => { est.pila = om.pulsar(est.pila, j, 1, true); guardarOrden('tabla:' + clave, { t: est.pila.length ? cols[est.pila[0].k].t : null, dir: est.pila.length ? est.pila[0].dir : 1, pila: om.aGuardar(est.pila, (k) => cols[k].t) }); pinta(); });
    return th;
  });
  const ctrls = [];
  const controles = cols.map((c, j) => {
    if (!filtrable[j]) return h('th', {});
    if (esFecha[j]) {
      const el = filtroFecha(est.filtros[c.t], (d) => { if (fechaActiva(d)) est.filtros[c.t] = d; else delete est.filtros[c.t]; guardaFiltros(); pinta(); }, { compacto: true, etiqueta: c.t });
      ctrls[j] = (v) => el.poner(v);
      return h('th', { class: 'ac-filtro' }, el);
    }
    const el = esLista[j]
      ? h('select', { 'aria-label': 'Filtrar ' + c.t }, h('option', { value: '' }, 'Todos'), distintos[j].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((v) => h('option', { value: v }, v)))
      : h('input', { type: 'search', placeholder: 'Filtrar', 'aria-label': 'Filtrar ' + c.t });
    el.value = est.filtros[c.t] || '';
    el.addEventListener(esLista[j] ? 'change' : 'input', () => { if (el.value) est.filtros[c.t] = el.value; else delete est.filtros[c.t]; guardaFiltros(); pinta(); });
    ctrls[j] = (v) => { el.value = v || ''; };
    return h('th', { class: 'ac-filtro' }, el);
  });
  const aviso = crearAviso({
    obtener: () => cols.map((c, j) => { const v = est.filtros[c.t]; return [c.t, v === undefined ? '' : esFecha[j] ? describirFecha(v) : v]; }),
    limpiar: () => { est.filtros = {}; guardaFiltros(); ctrls.forEach((fn, j) => fn && fn(esFecha[j] ? FECHA_VACIA : '')); pinta(); },
  });
  function pinta() {
    let idx = filas.map((_, i) => i);
    const activos = cols.map((c, j) => [j, est.filtros[c.t]]).filter(([, v]) => v !== undefined && v !== '');
    for (const [j, v] of activos) {
      if (esFecha[j]) { idx = idx.filter((i) => pasaFecha(aISO(textos[i][j]), v)); continue; }
      const q = normalizar(v);
      idx = idx.filter((i) => (esLista[j] ? textos[i][j] === v : normalizar(textos[i][j]).includes(q)));
    }
    if (est.pila.length) idx.sort(om.comparar(est.pila, (j, x, y) => comparar(textos[x][j], textos[y][j])));
    ths.forEach((th, j) => { th.querySelector('.ac-orden').textContent = om.flecha(est.pila, j); });
    nota.textContent = util && (activos.length || est.pila.length) ? `${idx.length} de ${filas.length} filas${activos.length ? ' · filtradas' : ''}` : '';
    aviso.actualizar();
    clear(tbody, idx.length ? idx.map((i) => { const f = filas[i]; return h('tr', { class: ((onClick ? 'clickable ' : '') + (claseFila ? claseFila(f) || '' : '')).trim(), onclick: onClick ? () => onClick(f) : null }, cols.map((c) => h('td', { class: c.num ? 'num' : '' }, c.v(f)))); })
      : h('tr', {}, h('td', { colspan: cols.length, class: 'empty' }, 'Ningún dato coincide con los filtros de la tabla.')));
  }
  pinta();
  return h('div', { class: 'table-wrap card-tabla' }, aviso, nota, h('table', { class: 'data ac-tabla ' + clase },
    h('thead', {}, h('tr', {}, ths), util && filtrable.some(Boolean) ? h('tr', { class: 'ac-fila-filtros' }, controles) : null), tbody));
}

export const pill = (texto, tipo = 'off') => h('span', { class: `pill ${tipo}` }, texto);

// ---------- valores de lista con color (ac_listas.color) ----------
export const COLOR_NEUTRO = '#6b7280';
export const PALETA_LISTAS = ['#2563eb', '#0891b2', '#0f766e', '#16a34a', '#d97706', '#ea580c', '#dc2626', '#db2777', '#c026d3', '#7c3aed', '#92400e', '#475569'];
const estiloColor = (c) => { const k = c || COLOR_NEUTRO; return `background:color-mix(in srgb, ${k} 16%, transparent);color:${k};border-color:color-mix(in srgb, ${k} 40%, transparent)`; };
export const colorLista = (items, valor) => (items || []).find((x) => x.valor === valor)?.color || COLOR_NEUTRO;
// etiqueta de color; sin valor no pinta nada
export const pillColor = (texto, color) => (texto ? h('span', { class: 'pill-color', style: estiloColor(color) }, texto) : '');
// desplegable que se pinta del color del valor elegido. items = [{ valor, color }]
export function selColor(items, valor, { vacio, onchange, disabled, label } = {}) {
  const ops = items.map((x) => [x.valor, x.valor]);
  if (valor && !ops.some(([v]) => v === valor)) ops.push([valor, valor]); // valor antiguo que ya no está en la lista: se conserva
  const s = h('select', { class: 'sel-color', disabled: !!disabled, 'aria-label': label || null },
    vacio !== undefined ? h('option', { value: '' }, vacio) : null,
    ops.map(([v, l]) => h('option', { value: v, selected: v === (valor ?? ''), style: `color:${colorLista(items, v)}` }, l)));
  const pintar = () => { s.setAttribute('style', s.value ? estiloColor(colorLista(items, s.value)) : ''); };
  s.addEventListener('change', pintar); s.addEventListener('repintar', pintar); pintar(); // «repintar»: tras cambiar .value por código
  if (onchange) s.addEventListener('change', onchange);
  return s;
}

// filtro de selección múltiple con casillas y colores de la lista. valor = «A|B|C» (cadena, para guardarse con el resto de filtros); '∅' = sin indicar
export function multiColor(items, valor, { etiqueta, sinIndicar, onchange } = {}) {
  const elegidos = new Set(String(valor || '').split('|').filter(Boolean));
  const opciones = [...(sinIndicar ? [{ valor: '∅', texto: sinIndicar }] : []), ...items.map((x) => ({ valor: x.valor, texto: x.valor, color: x.color }))];
  const textoDe = (v) => opciones.find((o) => o.valor === v)?.texto || v;
  const btn = h('button', { type: 'button', class: 'btn small ms-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false' });
  const panel = h('div', { class: 'ms-panel', hidden: true });
  const el = h('span', { class: 'ms' }, btn, panel);
  const marcas = new Map();
  const pintarBtn = () => { btn.textContent = !elegidos.size ? `${etiqueta} (todos)` : elegidos.size === 1 ? `${etiqueta}: ${textoDe([...elegidos][0])}` : `${etiqueta}: ${elegidos.size} elegidos`; btn.append(' ▾'); btn.classList.toggle('ms-act', !!elegidos.size); };
  const emitir = () => { pintarBtn(); onchange?.([...elegidos].join('|')); };
  const todos = h('button', { type: 'button', class: 'btn small ghost', onclick: () => { elegidos.clear(); marcas.forEach((c) => { c.checked = false; }); emitir(); } }, 'Quitar selección');
  panel.append(h('div', { class: 'ms-cab' }, todos), ...opciones.map((o) => {
    const c = h('input', { type: 'checkbox', checked: elegidos.has(o.valor) }); marcas.set(o.valor, c);
    c.addEventListener('change', () => { if (c.checked) elegidos.add(o.valor); else elegidos.delete(o.valor); emitir(); });
    return h('label', { class: 'ms-op' }, c, o.color ? pillColor(o.texto, o.color) : h('span', {}, o.texto));
  }));
  const abrir = (v) => { panel.hidden = !v; btn.setAttribute('aria-expanded', String(v)); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); abrir(panel.hidden); });
  const fuera = (e) => { if (!el.isConnected) { document.removeEventListener('click', fuera); return; } if (!el.contains(e.target)) abrir(false); };
  document.addEventListener('click', fuera);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { abrir(false); btn.focus(); } });
  pintarBtn();
  return el;
}

// buscador de alumnos: un campo con lista desplegable; getAlumno() devuelve el elegido
export function buscadorAlumno(alumnos, { valorId, placeholder = 'Escribe apellido o nombre…', soloActivos = false } = {}) {
  const lista = soloActivos ? alumnos.filter((a) => a.estado === 'inscrito' || a.estado === 'prematricula') : alumnos;
  const etiqueta = (a) => `${nombreAlumno(a)}${a.num ? ` · nº ${a.num}` : ''}`;
  const dl = h('datalist', { id: 'dl-al-' + Math.random().toString(36).slice(2) }, lista.map((a) => h('option', { value: etiqueta(a) })));
  const input = h('input', { type: 'text', list: dl.id, placeholder, autocomplete: 'off' });
  const porId = alumnos.find((a) => a.id === valorId);
  if (porId) input.value = etiqueta(porId);
  const el = h('span', { class: 'buscador-alumno' }, input, dl);
  el.getAlumno = () => {
    const v = input.value.trim();
    return lista.find((a) => etiqueta(a) === v) || lista.find((a) => normalizar(nombreAlumno(a)) === normalizar(v)) || null;
  };
  el.input = input;
  return el;
}

export function guardarBoton(texto, fn) {
  const b = h('button', { class: 'btn primary', type: 'button' }, texto);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(); } finally { b.disabled = false; }
  });
  return b;
}

// vuelve a pintar la pantalla actual (las vistas se montan fuera del DOM y luego se mueven, así que no pueden repintarse solas)
export const refrescar = () => { window.dispatchEvent(new Event('hashchange')); };
export { h, clear };

// Calendario por centro (0188): desplegable «Común a todos los centros / Montcada / Alcantarilla». Por defecto, el centro elegido arriba
// (o «Común» con «Todos los centros»). Solo sale si hay más de un centro.
export function selCentro(valor) {
  const cs = api.centrosLista();
  const v = valor === undefined ? (api.centroActual() || '') : (valor || '');
  return sel([['', 'Común a todos los centros'], ...cs.map((c) => [c.id, nombreCentro(c)])], v);
}
export const nombreCentro = (c) => (c ? String(c.nombre || '').toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : 'Común');
// etiqueta pequeña con el centro (solo cuando se ven todos los centros a la vez)
export function etiquetaCentro(centroId) {
  if (api.centroActual() || api.centrosLista().length < 2) return null;
  const c = api.centrosLista().find((x) => x.id === centroId);
  return h('span', { class: 'ac-tag-centro' + (c ? '' : ' comun'), title: c ? `Calendario de ${nombreCentro(c)}` : 'Común a todos los centros' }, c ? nombreCentro(c).slice(0, 3) : 'Común');
}
