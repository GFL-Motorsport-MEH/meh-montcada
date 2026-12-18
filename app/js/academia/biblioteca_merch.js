// Stocks → Merchandising: el catálogo oficial de MEH (CATÁLOGO MERCHANDISING 26-27), con foto, precio de venta, los puntos que
// cuesta canjearlo (los alumnos ganan puntos según cómo lo hacen), lo que nos cuesta a nosotros y las unidades que tenemos.
// Los artículos viven en ac_biblioteca_items con tipo 'merch' (columnas precio, puntos, coste, proximamente; ejemplares = unidades).
// Las unidades solo cambian con MOVIMIENTOS (ac_merch_movimientos): entrada, venta, canje de puntos o recuento. La base de datos
// suma o resta las unidades con cada apunte y lo deshace si se borra. Las ventas no pasan a Ingresos. De los puntos se apunta
// lo gastado en cada canje (el saldo de cada alumno no se lleva).
// coste = lo que cobra la franquicia SIN IVA (como sale en meharic.com); aquí se le suma el IVA para el margen.
import { vista, vincular, avisoFiltros, busqueda } from '../vista.js';
import { h, clear, toast, confirmar, normalizar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, sel, fecha, drawer, guardarBoton, tabla, nombreAlumno, buscadorAlumno } from './kit.js';
import { urlPortada, subirPortada, quitarArchivo } from './biblioteca_stock.js';

export const COLOR_MERCH = '#c0392b';
export const IVA = 21; // % que se suma al coste de la franquicia
const conIva = (c) => Math.round(c * (100 + IVA)) / 100;
const hay = (v) => v !== null && v !== undefined && v !== '';
const eur = (n) => (!hay(n) ? '—' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: Math.round(Number(n) * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`);
const nPts = (n) => Number(n).toLocaleString('es-ES', { maximumFractionDigits: 1 });
const pts = (n) => (!hay(n) ? '—' : `${nPts(n)} puntos`);
const num = (v) => { const x = String(v ?? '').trim().replace(',', '.'); return x === '' ? null : Number(x); };
// En el catálogo casi todo va a 5 puntos por euro; si un artículo se aparta mucho, se avisa (puede ser una errata del catálogo)
const PTS_EURO = 5;
const raro = (it) => it.precio > 0 && hay(it.puntos) && Math.abs(it.puntos / it.precio - PTS_EURO) > 1.5;
export const TIPOS_MOV = { entrada: ['Entrada', '#16a34a'], venta: ['Venta', '#2563eb'], canje: ['Canje de puntos', '#7c3aed'], ajuste: ['Recuento', '#6b7280'] };
const signo = (m) => (m.tipo === 'entrada' || m.tipo === 'ajuste' ? m.cantidad : -m.cantidad);
const pillMov = (t) => h('span', { class: 'ac-motivo', style: `--c:${TIPOS_MOV[t]?.[1] || '#6b7280'}` }, TIPOS_MOV[t]?.[0] || t);
const quien = (m) => (m.alumno ? nombreAlumno(m.alumno) : m.alumno_texto || '');
const costeTexto = (it) => (hay(it.coste) ? `Nos cuesta ${eur(it.coste)} + IVA = ${eur(conIva(it.coste))}` : null);
const margen = (it) => (hay(it.coste) && hay(it.precio) ? it.precio - conIva(it.coste) : null);

export function renderMerch(cont, { items, movs = [], alumnos = [], editor, recargar }) {
  const f = vista('stocks.merch.f', { ver: 'catalogo', q: '', estado: '', orden: 'nombre', mq: '', mtipo: '', desde: '' });
  const porId = new Map(items.map((i) => [i.id, i]));
  const ctx = { items, movs, alumnos, editor, recargar };
  const zona = h('div');
  const cambiar = (v) => { f.ver = v; pintarTodo(); };
  const seg = () => h('div', { class: 'bib-tabs merch-ver' },
    h('button', { type: 'button', class: 'btn small' + (f.ver === 'catalogo' ? ' primary' : ''), onclick: () => cambiar('catalogo') }, 'Catálogo'),
    h('button', { type: 'button', class: 'btn small' + (f.ver === 'movimientos' ? ' primary' : ''), onclick: () => cambiar('movimientos') }, `Ventas y canjes (${movs.length})`),
    editor ? h('span', { class: 'merch-acciones' },
      h('button', { class: 'btn small', type: 'button', onclick: () => abrirMov({ ...ctx, tipo: 'entrada' }) }, '＋ Entrada'),
      h('button', { class: 'btn small', type: 'button', onclick: () => abrirMov({ ...ctx, tipo: 'venta' }) }, '€ Venta'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => abrirMov({ ...ctx, tipo: 'canje' }) }, '★ Canje de puntos')) : null);
  function pintarTodo() { clear(cont, seg(), zona); f.ver === 'movimientos' ? pintarMovs() : pintarCatalogo(); }

  // ---- catálogo ----
  function pintarCatalogo() {
    const ESTADOS = [['', 'Todos'], ['hay', 'Con unidades'], ['sin', 'Sin unidades'], ['prox', 'Próximamente']];
    const ORDENES = [['nombre', 'Nombre'], ['precio', 'Precio'], ['puntos', 'Puntos'], ['unidades', 'Unidades'], ['margen', 'Margen']];
    const lista = h('div', { class: 'bib-grid merch-grid' }); const resumen = h('div', { class: 'small muted' });
    function pintar() {
      const q = normalizar(f.q);
      const filas = items.filter((i) => (!q || normalizar(`${i.titulo} ${i.notas || ''}`).includes(q))
        && (!f.estado || (f.estado === 'hay' ? i.ejemplares > 0 : f.estado === 'sin' ? !i.ejemplares && !i.proximamente : i.proximamente)))
        .sort((a, b) => (f.orden === 'precio' ? (b.precio ?? -1) - (a.precio ?? -1) : f.orden === 'puntos' ? (b.puntos ?? -1) - (a.puntos ?? -1)
          : f.orden === 'unidades' ? b.ejemplares - a.ejemplares : f.orden === 'margen' ? (margen(b) ?? -1e9) - (margen(a) ?? -1e9) : 0) || a.titulo.localeCompare(b.titulo, 'es'));
      const uds = items.reduce((s, i) => s + (i.ejemplares || 0), 0);
      const valor = items.reduce((s, i) => s + (i.ejemplares || 0) * (i.precio || 0), 0);
      const invertido = items.reduce((s, i) => s + (i.ejemplares || 0) * (hay(i.coste) ? conIva(i.coste) : 0), 0);
      resumen.textContent = `${items.length} artículos (${items.filter((i) => i.proximamente).length} próximamente) · ${uds} unidades en stock · valen ${eur(valor)} a precio de venta`
        + ` · nos han costado ${eur(invertido)} con IVA · coste conocido en ${items.filter((i) => hay(i.coste)).length} de ${items.length}`;
      clear(lista, filas.length ? filas.map((it) => {
        const url = urlPortada(it.portada); const m = margen(it);
        return h('button', { type: 'button', class: 'bib-card merch-card', style: `--c:${COLOR_MERCH}`, onclick: () => abrirMerch(it, ctx) },
          h('span', { class: 'bib-foto' }, url ? h('img', { src: url, alt: it.titulo, loading: 'lazy' }) : h('span', { class: 'bib-sin' }, '🎁'), it.proximamente ? h('span', { class: 'merch-prox' }, 'Próximamente') : null),
          h('span', { class: 'bib-info' }, h('strong', {}, it.titulo),
            !hay(it.precio) && !hay(it.puntos) ? h('span', { class: 'small muted' }, 'Sin precio ni puntos todavía') : h('span', { class: 'merch-precio' }, h('b', {}, eur(it.precio)), ' · ', pts(it.puntos), raro(it) ? h('span', { class: 'pill warn', title: `Casi todo el catálogo va a ${PTS_EURO} puntos por euro` }, '¿puntos?') : null),
            h('span', { class: 'small ' + (it.ejemplares > 0 ? 'muted' : 'bib-agotado') }, it.proximamente && !it.ejemplares ? 'Aún no lo tenemos' : `${it.ejemplares} unidades`),
            costeTexto(it) ? h('span', { class: 'small muted' }, costeTexto(it)) : null,
            m !== null ? h('span', { class: 'small ' + (m < 0 ? 'bib-agotado' : 'muted') }, `Margen ${eur(m)} por unidad`) : null));
      }) : h('div', { class: 'card empty' }, 'No hay artículos con este filtro.'));
    }
    clear(zona,
      h('div', { class: 'filters filters-4' }, vincular(f, 'q', h('input', { type: 'search', placeholder: 'Buscar artículo…', value: f.q, oninput: (e) => { f.q = e.target.value; pintar(); } })),
        vincular(f, 'estado', sel(ESTADOS, f.estado, { onchange: (e) => { f.estado = e.target.value; pintar(); } })),
        vincular(f, 'orden', sel(ORDENES.map(([k, l]) => [k, `Ordenar: ${l}`]), f.orden, { onchange: (e) => { f.orden = e.target.value; pintar(); } })),
        editor ? h('button', { class: 'btn', type: 'button', onclick: () => abrirMerch(null, ctx) }, '+ Añadir artículo') : h('span')),
      avisoFiltros(f, { claves: ['q', 'estado'], etiquetas: { q: 'Búsqueda', estado: 'Estado' }, formato: { q: busqueda, estado: (v) => ESTADOS.find(([k]) => k === v)?.[1] || v }, alLimpiar: () => pintar() }),
      resumen, lista);
    pintar();
  }

  // ---- ventas, canjes, entradas y recuentos ----
  function pintarMovs() {
    const TIPOS_F = [['', 'Todos los movimientos'], ...Object.entries(TIPOS_MOV).map(([k, [l]]) => [k, l])];
    const tablaZ = h('div'); const resumen = h('div', { class: 'small muted' }); const alumnosZ = h('div');
    function pintar() {
      const q = normalizar(f.mq);
      const filas = movs.filter((m) => (!f.mtipo || m.tipo === f.mtipo) && (!f.desde || m.fecha >= f.desde)
        && (!q || normalizar(`${quien(m)} ${porId.get(m.item_id)?.titulo || ''} ${m.notas || ''}`).includes(q)))
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const suma = (t, k) => filas.filter((m) => m.tipo === t).reduce((s, m) => s + (k === 'puntos' ? Number(m.puntos || 0) : m.cantidad), 0);
      resumen.textContent = `${filas.length} movimientos · ${suma('venta')} unidades vendidas · ${suma('canje')} canjeadas por ${nPts(suma('canje', 'puntos'))} puntos · ${suma('entrada')} unidades recibidas`;
      clear(tablaZ, tabla([
        { t: 'Fecha', v: (m) => fmtFecha(m.fecha), k: (m) => m.fecha },
        { t: 'Movimiento', v: (m) => pillMov(m.tipo) },
        { t: 'Artículo', v: (m) => porId.get(m.item_id)?.titulo || '(artículo borrado)' },
        { t: 'Unidades', v: (m) => h('strong', { class: signo(m) < 0 ? 'bib-agotado' : '' }, (signo(m) > 0 ? '+' : '') + signo(m)), k: signo },
        { t: 'Alumno', v: quien },
        { t: 'Puntos gastados', v: (m) => (hay(m.puntos) ? nPts(m.puntos) : ''), k: (m) => Number(m.puntos || 0) },
        { t: 'Notas', v: (m) => m.notas || '' },
        ...(editor ? [{ t: '', v: (m) => h('button', { class: 'btn small danger', type: 'button', title: 'Borrar el apunte (las unidades vuelven a como estaban)', onclick: (e) => { e.stopPropagation(); borrarMov(m, porId.get(m.item_id), recargar); } }, 'Borrar') }] : []),
      ], filas, { vacio: 'Todavía no hay ventas ni canjes apuntados.' }));
      // puntos gastados por alumno (con el mismo filtro)
      const porAl = new Map();
      for (const m of filas.filter((x) => x.tipo === 'canje')) {
        const k = m.alumno_id || `t:${normalizar(m.alumno_texto || '')}`;
        const r = porAl.get(k) || { nombre: quien(m) || 'Sin alumno', canjes: 0, uds: 0, puntos: 0, cosas: new Map() };
        r.canjes += 1; r.uds += m.cantidad; r.puntos += Number(m.puntos || 0);
        const t = porId.get(m.item_id)?.titulo || '?'; r.cosas.set(t, (r.cosas.get(t) || 0) + m.cantidad);
        porAl.set(k, r);
      }
      const al = [...porAl.values()].sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre, 'es'));
      clear(alumnosZ, al.length ? h('div', { class: 'card merch-por-alumno' }, h('h3', {}, 'Puntos gastados por alumno'),
        tabla([{ t: 'Alumno', v: (r) => r.nombre }, { t: 'Canjes', v: (r) => r.canjes }, { t: 'Puntos gastados', v: (r) => h('strong', {}, nPts(r.puntos)), k: (r) => r.puntos },
          { t: 'Qué se ha llevado', v: (r) => [...r.cosas].map(([t, n]) => (n > 1 ? `${n} × ${t}` : t)).join(', ') }], al)) : null);
    }
    clear(zona,
      h('div', { class: 'filters filters-3' }, vincular(f, 'mq', h('input', { type: 'search', placeholder: 'Buscar alumno o artículo…', value: f.mq, oninput: (e) => { f.mq = e.target.value; pintar(); } })),
        vincular(f, 'mtipo', sel(TIPOS_F, f.mtipo, { onchange: (e) => { f.mtipo = e.target.value; pintar(); } })),
        h('label', { class: 'merch-desde small' }, 'Desde ', vincular(f, 'desde', fecha(f.desde, { onchange: (e) => { f.desde = e.target.value; pintar(); } })))),
      avisoFiltros(f, { claves: ['mq', 'mtipo', 'desde'], etiquetas: { mq: 'Búsqueda', mtipo: 'Movimiento', desde: 'Desde' }, formato: { mq: busqueda, mtipo: (v) => TIPOS_MOV[v]?.[0] || v, desde: fmtFecha }, alLimpiar: () => pintar() }),
      resumen, tablaZ, alumnosZ);
    pintar();
  }
  pintarTodo();
}

async function borrarMov(m, it, recargar) {
  if (!(await confirmar({ titulo: 'Borrar apunte', texto: `${TIPOS_MOV[m.tipo]?.[0]} de ${m.cantidad} × ${it?.titulo || 'artículo'} (${fmtFecha(m.fecha)}). Las unidades vuelven a como estaban antes del apunte.`, ok: 'Borrar', peligro: true }))) return;
  try { await api.del('ac_merch_movimientos', m.id); toast('Apunte borrado'); recargar(); } catch (ex) { toast('No se ha borrado: ' + ex.message, 'error'); }
}

// Apuntar una entrada, venta, canje o recuento. Las unidades del artículo las mueve la base de datos al guardar.
function abrirMov({ item, items, alumnos, tipo = 'canje', recargar }) {
  const d = drawer({ titulo: item ? `${item.titulo} · apuntar` : 'Apuntar movimiento de merchandising', ancho: 520 });
  const disponibles = items.filter((i) => !i.proximamente || i.ejemplares > 0 || i.id === item?.id).sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'));
  const F = {
    item: sel(disponibles.map((i) => [i.id, `${i.titulo} (${i.ejemplares} uds)`]), item?.id || '', { vacio: 'Elige el artículo…' }),
    tipo: sel(Object.entries(TIPOS_MOV).map(([k, [l]]) => [k, l]), tipo),
    fecha: fecha(hoyISO()), cant: h('input', { type: 'number', min: '0', step: '1', value: '1' }),
    al: buscadorAlumno(alumnos), texto: txt('', { placeholder: 'Si no está en la lista' }),
    puntos: h('input', { type: 'number', min: '0', step: '0.5' }), notas: area(''),
  };
  let puntosAMano = false; F.puntos.addEventListener('input', () => { puntosAMano = true; pintar(); });
  const it = () => items.find((i) => i.id === F.item.value) || null;
  const lCant = h('span'); const quedan = h('div', { class: 'small merch-quedan' });
  const filaAl = h('div', { class: 'field full' }, h('span', {}, 'Alumno'), F.al, h('div', { class: 'small muted' }, 'O escribe el nombre:'), F.texto);
  const filaPts = campo('Puntos gastados', F.puntos);
  function pintar() {
    const t = F.tipo.value; const a = it(); const n = parseInt(F.cant.value, 10) || 0;
    lCant.textContent = t === 'ajuste' ? 'Unidades que hay ahora (contadas)' : 'Unidades';
    filaAl.hidden = !(t === 'venta' || t === 'canje'); filaPts.hidden = t !== 'canje';
    if (t === 'canje' && !puntosAMano) F.puntos.value = a && hay(a.puntos) ? String(Math.round(a.puntos * n * 10) / 10) : '';
    if (!a) { clear(quedan); return; }
    const despues = t === 'ajuste' ? n : t === 'entrada' ? a.ejemplares + n : a.ejemplares - n;
    clear(quedan, `Ahora hay ${a.ejemplares}. `, h('strong', { class: despues < 0 ? 'bib-agotado' : '' }, despues < 0 ? `No hay unidades suficientes (faltarían ${-despues}).` : `Quedarán ${despues}.`),
      t === 'canje' && hay(a.puntos) ? h('span', { class: 'muted' }, ` Cada uno cuesta ${pts(a.puntos)}.`) : null,
      t === 'venta' && hay(a.precio) ? h('span', { class: 'muted' }, ` Precio: ${eur(a.precio)} cada uno (no se anota en Ingresos).`) : null);
  }
  [F.item, F.tipo].forEach((x) => x.addEventListener('change', () => { if (F.tipo.value === 'ajuste' && it()) F.cant.value = it().ejemplares; pintar(); }));
  F.cant.addEventListener('input', pintar);
  d.cuerpo.append(h('div', { class: 'form-section' }, campo('Artículo', F.item, { full: true, req: true }), campo('Movimiento', F.tipo), campo('Fecha', F.fecha),
    h('label', { class: 'field' }, lCant, F.cant), filaPts, filaAl, h('div', { class: 'field full' }, quedan), campo('Notas', F.notas, { full: true })));
  pintar();
  const guardar = guardarBoton('Guardar', async () => {
    const a = it(); const t = F.tipo.value; const n = parseInt(F.cant.value, 10);
    if (!a) { toast('Elige el artículo.', 'error'); return; }
    if (!(n >= 0) || (t !== 'ajuste' && n === 0)) { toast('Pon cuántas unidades.', 'error'); return; }
    const cantidad = t === 'ajuste' ? n - a.ejemplares : n;
    if (t === 'ajuste' && cantidad === 0) { toast('El recuento coincide con lo que ya había; no hay nada que apuntar.'); d.cerrar(); return; }
    if (t !== 'entrada' && t !== 'ajuste' && n > a.ejemplares) { toast(`Solo hay ${a.ejemplares} unidades de ${a.titulo}. Apunta antes la entrada o un recuento.`, 'error'); return; }
    const al = F.al.getAlumno(); const texto = F.texto.value.trim() || (al ? '' : F.al.input.value.trim());
    if (t === 'canje' && !al && !texto) { toast('¿Qué alumno lo canjea?', 'error'); return; }
    const conAl = t === 'venta' || t === 'canje';
    const fila = { item_id: a.id, tipo: t, cantidad, fecha: F.fecha.value || hoyISO(), notas: F.notas.value.trim() || (t === 'ajuste' ? `Recuento: había ${a.ejemplares}, hay ${n}` : null),
      alumno_id: conAl && al ? al.id : null, alumno_texto: conAl && !al && texto ? texto : null, puntos: t === 'canje' ? num(F.puntos.value) : null };
    try { await api.ins('ac_merch_movimientos', fila); toast(`${TIPOS_MOV[t][0]} apuntada`); d.cerrar(); recargar(); }
    catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  });
  d.pie.append(h('span'), guardar);
}

function abrirMerch(it, ctx) {
  const { editor, recargar, movs = [] } = ctx;
  const d = drawer({ titulo: it ? `Merchandising · ${it.titulo}` : 'Añadir artículo de merchandising', ancho: 560 });
  const id = it?.id || crypto.randomUUID();
  const est = { portada: it?.portada || null, nueva: null, quitar: false };
  const numero = (v, paso = '0.01') => h('input', { type: 'number', min: '0', step: paso, value: v ?? '', disabled: !editor });
  const F = { titulo: txt(it?.titulo), precio: numero(it?.precio), puntos: numero(it?.puntos, '0.5'), coste: numero(it?.coste, '0.001'),
    uds: numero(0, '1'), prox: h('input', { type: 'checkbox', checked: !!it?.proximamente, disabled: !editor }), notas: area(it?.notas) };
  const aviso = h('div', { class: 'small muted' });
  const pintaAviso = () => {
    const p = num(F.precio.value); const q = num(F.puntos.value); const c = num(F.coste.value);
    clear(aviso, [c !== null ? h('div', {}, `Con IVA (${IVA} %): ${eur(conIva(c))}`) : null,
      p > 0 && q !== null && Math.abs(q / p - PTS_EURO) > 1.5 ? h('div', { class: 'pill warn' }, `${(q / p).toLocaleString('es-ES', { maximumFractionDigits: 1 })} puntos por euro; en casi todo el catálogo son ${PTS_EURO} (con este precio serían ${(p * PTS_EURO).toLocaleString('es-ES')}).`) : null,
      p !== null && c !== null ? h('div', {}, `Margen por unidad: ${eur(p - conIva(c))}${p ? ` (${Math.round(((p - conIva(c)) / p) * 100)} %)` : ''}`) : null]);
  };
  [F.precio, F.puntos, F.coste].forEach((x) => x.addEventListener('input', pintaAviso));
  const vistaFoto = h('div', { class: 'bib-preview' });
  const pintaFoto = () => { const url = est.nueva ? URL.createObjectURL(est.nueva) : est.quitar ? null : urlPortada(est.portada); clear(vistaFoto, url ? h('img', { src: url, alt: 'Foto' }) : h('span', { class: 'muted small' }, 'Sin foto')); };
  const archivo = h('input', { type: 'file', accept: 'image/*', disabled: !editor, 'aria-label': 'Foto del artículo' });
  archivo.addEventListener('change', () => { if (archivo.files[0]) { est.nueva = archivo.files[0]; est.quitar = false; pintaFoto(); } });
  pintaFoto(); pintaAviso();
  const mios = it ? movs.filter((m) => m.item_id === it.id).sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.created_at || '').localeCompare(String(a.created_at || ''))) : [];
  const unidades = it ? h('div', { class: 'field full merch-uds' }, h('span', {}, 'Unidades en stock'),
    h('div', {}, h('strong', { class: 'merch-uds-n' }, String(it.ejemplares)), h('span', { class: 'small muted' }, ' · cambian con los apuntes de abajo')),
    editor ? h('div', { class: 'bib-foto-botones' }, ...Object.entries(TIPOS_MOV).map(([k, [l]]) => h('button', { class: 'btn small' + (k === 'canje' ? ' primary' : ''), type: 'button', onclick: () => { d.cerrar(); abrirMov({ ...ctx, item: it, tipo: k }); } }, l))) : null,
    mios.length ? h('ul', { class: 'merch-hist small' }, mios.slice(0, 12).map((m) => h('li', {}, `${fmtFecha(m.fecha)} · `, pillMov(m.tipo), ` ${signo(m) > 0 ? '+' : ''}${signo(m)}`, quien(m) ? ` · ${quien(m)}` : '', hay(m.puntos) ? ` · ${nPts(m.puntos)} puntos` : ''))) : h('div', { class: 'small muted' }, 'Sin movimientos todavía.'))
    : h('label', { class: 'field' }, h('span', {}, 'Unidades que tenemos ahora'), F.uds);
  d.cuerpo.append(h('div', { class: 'form-section' },
    campo('Nombre', F.titulo, { full: true, req: true }),
    campo('Precio de venta (€)', F.precio), campo('Puntos que cuesta', F.puntos),
    campo('Nos cuesta sin IVA (€, precio de la franquicia)', F.coste, { full: true }),
    h('label', { class: 'field full check' }, F.prox, ' Próximamente (aún no lo tenemos)'),
    h('div', { class: 'field full' }, aviso),
    unidades,
    campo('Notas', F.notas, { full: true }),
    h('div', { class: 'field full' }, h('span', {}, 'Foto'), vistaFoto, h('div', { class: 'bib-foto-botones' }, archivo,
      h('button', { class: 'btn small', type: 'button', disabled: !editor, onclick: () => { est.nueva = null; est.quitar = true; archivo.value = ''; pintaFoto(); } }, 'Quitar foto')))));
  const guardar = guardarBoton('Guardar', async () => {
    const titulo = F.titulo.value.trim(); if (!titulo) { toast('Escribe el nombre del artículo.', 'error'); return; }
    try {
      let portada = est.quitar ? null : est.portada;
      if (est.nueva) portada = await subirPortada(id, est.nueva);
      const fila = { tipo: 'merch', titulo, precio: num(F.precio.value), puntos: num(F.puntos.value), coste: num(F.coste.value),
        proximamente: F.prox.checked, notas: F.notas.value.trim() || null, portada };
      if (it) await api.upd('ac_biblioteca_items', it.id, fila);
      else {
        await api.ins('ac_biblioteca_items', { id, ...fila, ejemplares: 0 });
        const n = parseInt(F.uds.value, 10) || 0;
        if (n > 0) await api.ins('ac_merch_movimientos', { item_id: id, tipo: 'ajuste', cantidad: n, fecha: hoyISO(), notas: 'Stock inicial' });
      }
      if (it?.portada && it.portada !== portada) await quitarArchivo(it.portada);
      toast('Guardado'); d.cerrar(); recargar();
    } catch (ex) { toast('No se ha guardado: ' + (/duplicate|unique/i.test(ex.message) ? 'ya existe un artículo con ese nombre' : ex.message), 'error'); }
  });
  guardar.disabled = !editor;
  const borrar = it && editor ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (await confirmar({ titulo: 'Quitar del catálogo', texto: `${it.titulo} se quitará del merchandising${mios.length ? `, junto con sus ${mios.length} apuntes de ventas y canjes` : ''}.`, ok: 'Quitar', peligro: true })) {
      try { await api.del('ac_biblioteca_items', it.id); await quitarArchivo(it.portada); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    } } }, 'Quitar del catálogo') : h('span');
  d.pie.append(borrar, guardar);
}
