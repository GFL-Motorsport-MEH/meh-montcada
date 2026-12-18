// Stocks → Merchandising: el catálogo oficial de MEH (CATÁLOGO MERCHANDISING 26-27), con foto, precio de venta, los puntos que
// cuesta canjearlo (los alumnos ganan puntos según cómo lo hacen), lo que nos cuesta a nosotros y las unidades que tenemos.
// Los artículos viven en ac_biblioteca_items con tipo 'merch' (columnas precio, puntos, coste, proximamente; ejemplares = unidades).
import { vista, vincular, avisoFiltros, busqueda } from '../vista.js';
import { h, clear, toast, confirmar, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, sel, drawer, guardarBoton } from './kit.js';
import { urlPortada, subirPortada, quitarArchivo } from './biblioteca_stock.js';

export const COLOR_MERCH = '#c0392b';
const eur = (n) => (n === null || n === undefined || n === '' ? '—' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`);
const pts = (n) => (n === null || n === undefined || n === '' ? '—' : `${Number(n).toLocaleString('es-ES', { maximumFractionDigits: 1 })} puntos`);
const num = (v) => { const x = String(v ?? '').trim().replace(',', '.'); return x === '' ? null : Number(x); };
// En el catálogo casi todo va a 5 puntos por euro; si un artículo se aparta mucho, se avisa (puede ser una errata del catálogo)
const PTS_EURO = 5;
const raro = (it) => it.precio > 0 && it.puntos !== null && Math.abs(it.puntos / it.precio - PTS_EURO) > 1.5;

export function renderMerch(cont, { items, editor, recargar }) {
  const f = vista('stocks.merch.f', { q: '', estado: '', orden: 'nombre' });
  const ESTADOS = [['', 'Todos'], ['hay', 'Con unidades'], ['sin', 'Sin unidades'], ['prox', 'Próximamente']];
  const ORDENES = [['nombre', 'Nombre'], ['precio', 'Precio'], ['puntos', 'Puntos'], ['unidades', 'Unidades']];
  const lista = h('div', { class: 'bib-grid merch-grid' }); const resumen = h('div', { class: 'small muted' });
  function pintar() {
    const q = normalizar(f.q);
    const filas = items.filter((i) => (!q || normalizar(`${i.titulo} ${i.notas || ''}`).includes(q))
      && (!f.estado || (f.estado === 'hay' ? i.ejemplares > 0 : f.estado === 'sin' ? !i.ejemplares && !i.proximamente : i.proximamente)))
      .sort((a, b) => (f.orden === 'precio' ? (b.precio ?? -1) - (a.precio ?? -1) : f.orden === 'puntos' ? (b.puntos ?? -1) - (a.puntos ?? -1) : f.orden === 'unidades' ? b.ejemplares - a.ejemplares : 0) || a.titulo.localeCompare(b.titulo, 'es'));
    const uds = items.reduce((s, i) => s + (i.ejemplares || 0), 0);
    const valor = items.reduce((s, i) => s + (i.ejemplares || 0) * (i.precio || 0), 0);
    const conCoste = items.filter((i) => i.coste !== null && i.coste !== undefined);
    resumen.textContent = `${items.length} artículos (${items.filter((i) => i.proximamente).length} próximamente) · ${uds} unidades en stock · valor a precio de venta ${eur(valor)}`
      + (conCoste.length ? ` · coste conocido en ${conCoste.length}` : ' · coste: todavía sin datos');
    clear(lista, filas.length ? filas.map((it) => {
      const url = urlPortada(it.portada);
      return h('button', { type: 'button', class: 'bib-card merch-card', style: `--c:${COLOR_MERCH}`, onclick: () => abrirMerch(it, { editor, recargar }) },
        h('span', { class: 'bib-foto' }, url ? h('img', { src: url, alt: it.titulo, loading: 'lazy' }) : h('span', { class: 'bib-sin' }, '🎁'), it.proximamente ? h('span', { class: 'merch-prox' }, 'Próximamente') : null),
        h('span', { class: 'bib-info' }, h('strong', {}, it.titulo),
          it.precio === null && it.puntos === null ? h('span', { class: 'small muted' }, 'Sin precio ni puntos todavía') : h('span', { class: 'merch-precio' }, h('b', {}, eur(it.precio)), ' · ', pts(it.puntos), raro(it) ? h('span', { class: 'pill warn', title: `Casi todo el catálogo va a ${PTS_EURO} puntos por euro` }, '¿puntos?') : null),
          h('span', { class: 'small ' + (it.ejemplares > 0 ? 'muted' : 'bib-agotado') }, it.proximamente && !it.ejemplares ? 'Aún no lo tenemos' : `${it.ejemplares} unidades`),
          it.coste !== null && it.coste !== undefined ? h('span', { class: 'small muted' }, `Nos cuesta ${eur(it.coste)}${it.precio ? ` · margen ${eur(it.precio - it.coste)}` : ''}`) : null));
    }) : h('div', { class: 'card empty' }, 'No hay artículos con este filtro.'));
  }
  clear(cont,
    h('div', { class: 'filters filters-4' }, vincular(f, 'q', h('input', { type: 'search', placeholder: 'Buscar artículo…', oninput: (e) => { f.q = e.target.value; pintar(); } })),
      vincular(f, 'estado', sel(ESTADOS, f.estado, { onchange: (e) => { f.estado = e.target.value; pintar(); } })),
      vincular(f, 'orden', sel(ORDENES.map(([k, l]) => [k, `Ordenar: ${l}`]), f.orden, { onchange: (e) => { f.orden = e.target.value; pintar(); } })),
      editor ? h('button', { class: 'btn primary', type: 'button', onclick: () => abrirMerch(null, { editor, recargar }) }, '+ Añadir artículo') : h('span')),
    avisoFiltros(f, { claves: ['q', 'estado'], etiquetas: { q: 'Búsqueda', estado: 'Estado' }, formato: { q: busqueda, estado: (v) => ESTADOS.find(([k]) => k === v)?.[1] || v }, alLimpiar: () => pintar() }),
    resumen, lista);
  pintar();
}

function abrirMerch(it, { editor, recargar }) {
  const d = drawer({ titulo: it ? `Merchandising · ${it.titulo}` : 'Añadir artículo de merchandising', ancho: 540 });
  const id = it?.id || crypto.randomUUID();
  const est = { portada: it?.portada || null, nueva: null, quitar: false };
  const numero = (v, paso = '0.01') => h('input', { type: 'number', min: '0', step: paso, value: v ?? '', disabled: !editor });
  const F = { titulo: txt(it?.titulo), precio: numero(it?.precio), puntos: numero(it?.puntos, '0.5'), coste: numero(it?.coste),
    uds: numero(it?.ejemplares ?? 0, '1'), prox: h('input', { type: 'checkbox', checked: !!it?.proximamente, disabled: !editor }), notas: area(it?.notas) };
  const aviso = h('div', { class: 'small muted' });
  const pintaAviso = () => {
    const p = num(F.precio.value); const q = num(F.puntos.value); const c = num(F.coste.value);
    clear(aviso, [p > 0 && q !== null && Math.abs(q / p - PTS_EURO) > 1.5 ? h('div', { class: 'pill warn' }, `${(q / p).toLocaleString('es-ES', { maximumFractionDigits: 1 })} puntos por euro; en casi todo el catálogo son ${PTS_EURO} (con este precio serían ${(p * PTS_EURO).toLocaleString('es-ES')}).`) : null,
      p !== null && c !== null ? h('div', {}, `Margen por unidad: ${eur(p - c)}${p ? ` (${Math.round(((p - c) / p) * 100)} %)` : ''}`) : null]);
  };
  [F.precio, F.puntos, F.coste].forEach((x) => x.addEventListener('input', pintaAviso));
  const masMenos = (n) => h('button', { class: 'btn small', type: 'button', disabled: !editor, onclick: () => { F.uds.value = Math.max(0, (parseInt(F.uds.value, 10) || 0) + n); } }, n > 0 ? `+${n}` : String(n));
  const vistaFoto = h('div', { class: 'bib-preview' });
  const pintaFoto = () => { const url = est.nueva ? URL.createObjectURL(est.nueva) : est.quitar ? null : urlPortada(est.portada); clear(vistaFoto, url ? h('img', { src: url, alt: 'Foto' }) : h('span', { class: 'muted small' }, 'Sin foto')); };
  const archivo = h('input', { type: 'file', accept: 'image/*', disabled: !editor, 'aria-label': 'Foto del artículo' });
  archivo.addEventListener('change', () => { if (archivo.files[0]) { est.nueva = archivo.files[0]; est.quitar = false; pintaFoto(); } });
  pintaFoto(); pintaAviso();
  d.cuerpo.append(h('div', { class: 'form-section' },
    campo('Nombre', F.titulo, { full: true, req: true }),
    campo('Precio de venta (€)', F.precio), campo('Puntos que cuesta', F.puntos),
    campo('Nos cuesta (€)', F.coste, { ayuda: 'Lo que pagamos nosotros por cada unidad' }),
    h('div', { class: 'field' }, h('span', {}, 'Unidades en stock'), h('div', { class: 'bib-foto-botones' }, masMenos(-1), F.uds, masMenos(1))),
    h('label', { class: 'field full check' }, F.prox, ' Próximamente (aún no lo tenemos)'),
    h('div', { class: 'field full' }, aviso),
    campo('Notas', F.notas, { full: true }),
    h('div', { class: 'field full' }, h('span', {}, 'Foto'), vistaFoto, h('div', { class: 'bib-foto-botones' }, archivo,
      h('button', { class: 'btn small', type: 'button', disabled: !editor, onclick: () => { est.nueva = null; est.quitar = true; archivo.value = ''; pintaFoto(); } }, 'Quitar foto')))));
  const guardar = guardarBoton('Guardar', async () => {
    const titulo = F.titulo.value.trim(); if (!titulo) { toast('Escribe el nombre del artículo.', 'error'); return; }
    try {
      let portada = est.quitar ? null : est.portada;
      if (est.nueva) portada = await subirPortada(id, est.nueva);
      const fila = { tipo: 'merch', titulo, precio: num(F.precio.value), puntos: num(F.puntos.value), coste: num(F.coste.value),
        ejemplares: Math.max(0, parseInt(F.uds.value, 10) || 0), proximamente: F.prox.checked, notas: F.notas.value.trim() || null, portada };
      it ? await api.upd('ac_biblioteca_items', it.id, fila) : await api.ins('ac_biblioteca_items', { id, ...fila });
      if (it?.portada && it.portada !== portada) await quitarArchivo(it.portada);
      toast('Guardado'); d.cerrar(); recargar();
    } catch (ex) { toast('No se ha guardado: ' + (/duplicate|unique/i.test(ex.message) ? 'ya existe un artículo con ese nombre' : ex.message), 'error'); }
  });
  guardar.disabled = !editor;
  const borrar = it && editor ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (await confirmar({ titulo: 'Quitar del catálogo', texto: `${it.titulo} se quitará del merchandising.`, ok: 'Quitar', peligro: true })) {
      try { await api.del('ac_biblioteca_items', it.id); await quitarArchivo(it.portada); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    } } }, 'Quitar del catálogo') : h('span');
  d.pie.append(borrar, guardar);
}
