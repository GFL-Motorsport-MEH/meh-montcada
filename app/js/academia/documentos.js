// Protocolos de la academia: textos informativos (con categoría, curso, versión y original en OneDrive) y fichas rellenables
// (definidas en texto, ver fichas-dsl.js) que se guardan por alumno/profesora, se firman y se imprimen. Todo es editable desde la app.
import { vista, vincular, avisoFiltros, busqueda } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, sel, drawer, cabecera, pill, guardarBoton, refrescar } from './kit.js';
import { parsearFicha, camposDe } from './fichas-dsl.js';
import { abrirFicha, dibujarFicha, renderFichasRellenadas, MODULOS } from './fichas.js';

// formato: "# Título", "## Subtítulo", "- elemento", "1. elemento", "**negrita**", filas «| a | b |» (tabla), línea en blanco = párrafo. Todo se inserta como texto (nunca HTML).
export function renderTexto(texto) {
  const raiz = h('div', { class: 'ac-doc' });
  const en = (s) => { const f = document.createDocumentFragment(); s.split(/(\*\*[^*]+\*\*)/).forEach((p) => f.append(/^\*\*[^*]+\*\*$/.test(p) ? h('strong', {}, p.slice(2, -2)) : document.createTextNode(p))); return f; };
  let lista = null; let tipoLista = null; let filasTabla = null;
  const cerrarLista = () => { lista = null; tipoLista = null; };
  const cerrarTabla = () => { if (!filasTabla) return; const [cab, ...resto] = filasTabla; raiz.append(h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-compacta' }, h('thead', {}, h('tr', {}, cab.map((c) => h('th', {}, en(c))))), h('tbody', {}, resto.map((r) => h('tr', {}, r.map((c) => h('td', {}, en(c))))))))); filasTabla = null; };
  for (const linea of (texto || '').split('\n')) {
    const l = linea.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(l)) {
      cerrarLista();
      const celdas = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (celdas.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      (filasTabla ||= []).push(celdas); continue;
    }
    cerrarTabla();
    if (!l.trim()) { cerrarLista(); continue; }
    let m;
    if ((m = l.match(/^(#{1,2})\s+(.*)/))) { cerrarLista(); raiz.append(h(m[1].length === 1 ? 'h3' : 'h4', {}, en(m[2]))); }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/)) || (m = l.match(/^\s*\d+[.)]\s+(.*)/))) {
      const tipo = /^\s*\d/.test(l) ? 'ol' : 'ul';
      if (tipoLista !== tipo) { lista = h(tipo, {}); raiz.append(lista); tipoLista = tipo; }
      lista.append(h('li', {}, en(m[1])));
    } else { cerrarLista(); raiz.append(h('p', {}, en(l))); }
  }
  cerrarTabla();
  return raiz;
}

// fichas que cuelgan de un módulo (tutorías, seguimiento…) para abrirlas desde allí con el alumno ya puesto
export async function fichasDeModulo(modulo) { return (await api.documentos()).filter((d) => d.tipo === 'ficha' && d.modulo === modulo && d.estado === 'vigente'); }
export async function botonesFichas(ctx, modulo, vinculos = {}, { recargar } = {}) {
  if (!ctx.edita('ac_fichas')) return [];
  const docs = await fichasDeModulo(modulo);
  return docs.map((d) => h('button', { class: 'btn small', type: 'button', title: 'Rellenar la ficha del protocolo', onclick: () => abrirFicha({ doc: d, ctx, vinculos, recargar: recargar || (() => {}) }) }, `📝 ${d.titulo}`));
}

export async function renderDocumentos(view, ctx) {
  clear(view, cargando());
  const [docs, ls, alumnos, profes, fichas] = await Promise.all([api.documentos(), api.listas(), api.alumnos(), api.profesoras(), api.fichas().catch(() => [])]);
  const editor = ctx.edita('ac_documentos');
  const recargar = () => { api.invalidar(); refrescar(); };
  const f = vista('documentos.f', { q: '', cat: '', ver: 'vigente', tipo: '', t: 'protocolos' });
  const cats = [...new Set([...(ls.categoria_documento || []), ...docs.map((d) => d.categoria).filter(Boolean)])];
  if (f.cat && !cats.includes(f.cat)) f.cat = '';
  const VER = [['vigente', 'Vigentes'], ['borrador', 'Borradores'], ['archivado', 'Archivados'], ['', 'Todos']];
  const TIPOS = [['', 'Informativos y fichas'], ['informativo', 'Solo informativos'], ['ficha', 'Solo fichas rellenables']];
  const pendientes = fichas.filter((x) => x.firma_familia === 'pendiente_escanear' || x.firma_familia === 'pendiente_imprimir').length;
  const cont = h('div');
  const ctxDoc = { ls, ctx, recargar, docs, alumnos, profes, cats };

  function pintarLista() {
    const q = normalizar(f.q);
    const filas = docs.filter((d) => (!f.ver || d.estado === f.ver) && (!f.cat || d.categoria === f.cat) && (!f.tipo || d.tipo === f.tipo) && (!q || normalizar(`${d.titulo} ${d.contenido} ${d.ficha || ''}`).includes(q)))
      .sort((a, b) => (a.categoria || '').localeCompare(b.categoria || '') || (a.orden - b.orden) || a.titulo.localeCompare(b.titulo));
    const cs = [...new Set(filas.map((d) => d.categoria || 'Sin categoría'))];
    clear(cont, filas.length ? cs.map((c) => h('div', { class: 'card ac-doc-cat' }, h('h3', { class: 'sub-titulo' }, c),
      filas.filter((d) => (d.categoria || 'Sin categoría') === c).map((d) => h('div', { class: 'ac-doc-fila' + (d.ficha_de ? ' ac-doc-hija' : '') },
        h('button', { class: 'ac-doc-item', type: 'button', onclick: () => abrir(d, ctxDoc) },
          h('span', { class: 'ac-doc-ic' }, d.tipo === 'ficha' ? '📝' : '📄'), h('strong', {}, d.titulo),
          h('span', { class: 'small muted' }, ` v${d.version}${d.curso ? ` · ${d.curso}` : ''} · actualizado ${fmtFecha(d.updated_at)}`),
          d.confidencial ? pill('Confidencial', 'warn') : null, d.estado !== 'vigente' ? pill(d.estado) : null,
          d.modulo && MODULOS[d.modulo] ? h('span', { class: 'small muted' }, ` · ${MODULOS[d.modulo][0]}`) : null),
        d.tipo === 'ficha' && d.estado === 'vigente' && ctx.edita('ac_fichas') ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirFicha({ doc: d, ctx, recargar, alumnos, profes, docs }) }, 'Rellenar') : null)))) : h('div', { class: 'card empty' }, 'No hay protocolos con estos filtros.'));
  }
  function pintar() {
    const hoy = f.t;
    if (hoy === 'protocolos') pintarLista();
    else renderFichasRellenadas(cont, ctx, { docs, alumnos, profes, filtroFirma: hoy === 'pendientes', recargar });
  }
  const tab = (k, txtTab) => h('button', { class: 'btn small' + (f.t === k ? ' primary' : ''), type: 'button', onclick: () => { f.t = k; refrescar(); } }, txtTab);
  clear(view, cabecera('Protocolos', 'Cómo se trabaja en la academia: información y fichas rellenables', editor ? h('span', { class: 'ac-fila', style: 'gap:6px' },
    h('button', { class: 'btn small', type: 'button', onclick: () => abrir(null, ctxDoc, 'informativo') }, '+ Protocolo'),
    h('button', { class: 'btn primary small', type: 'button', onclick: () => abrir(null, ctxDoc, 'ficha') }, '+ Ficha rellenable')) : null),
  h('div', { class: 'ac-fila', style: 'gap:6px;margin-bottom:8px' }, tab('protocolos', 'Protocolos y fichas'), tab('rellenadas', `Fichas rellenadas (${fichas.length})`), tab('pendientes', `Hojas pendientes de escanear${pendientes ? ` (${pendientes})` : ''}`)),
  f.t === 'protocolos' ? [h('div', { class: 'filters filters-3' }, vincular(f, 'q', h('input', { type: 'search', placeholder: 'Buscar en títulos y contenido…', oninput: (e) => { f.q = e.target.value; pintarLista(); } })),
    vincular(f, 'cat', sel([['', 'Todas las categorías'], ...cats.map((c) => [c, c])], f.cat, { onchange: (e) => { f.cat = e.target.value; pintarLista(); } })),
    vincular(f, 'tipo', sel(TIPOS, f.tipo, { onchange: (e) => { f.tipo = e.target.value; pintarLista(); } })),
    vincular(f, 'ver', sel(VER, f.ver, { onchange: (e) => { f.ver = e.target.value; pintarLista(); } }))),
  avisoFiltros(f, { etiquetas: { q: 'Búsqueda', cat: 'Categoría', ver: 'Estado', tipo: 'Tipo' }, formato: { q: busqueda, ver: (v) => VER.find(([k]) => k === v)?.[1] || v, tipo: (v) => TIPOS.find(([k]) => k === v)?.[1] || v }, alLimpiar: () => pintarLista() })] : null, cont);
  pintar();
}

function abrir(doc, { ls, ctx, recargar, docs, alumnos, profes, cats }, tipoNuevo = 'informativo') {
  const d = drawer({ titulo: doc ? doc.titulo : (tipoNuevo === 'ficha' ? 'Nueva ficha rellenable' : 'Nuevo protocolo'), ancho: 860 });
  const editor = ctx.edita('ac_documentos');
  let editando = !doc && editor;
  const tipo = doc?.tipo || tipoNuevo;
  const dlCat = h('datalist', { id: 'dl-cat-doc' }, (cats || []).map((c) => h('option', { value: c })));
  const F = { titulo: txt(doc?.titulo), cat: h('input', { type: 'text', list: 'dl-cat-doc', value: doc?.categoria || '', placeholder: 'Categoría (escribe una nueva si hace falta)' }),
    estado: sel([['vigente', 'Vigente'], ['borrador', 'Borrador'], ['archivado', 'Archivado']], doc?.estado || 'vigente'),
    curso: txt(doc?.curso, { placeholder: '26-27' }), orden: h('input', { type: 'number', value: doc?.orden ?? 0, step: '1' }),
    modulo: sel([['', 'Ninguno'], ...Object.entries(MODULOS).map(([k, [n]]) => [k, n])], doc?.modulo || ''),
    original: txt(doc?.original, { placeholder: 'Ruta o enlace del original en OneDrive' }), conf: h('input', { type: 'checkbox', checked: !!doc?.confidencial }),
    padre: sel([['', 'Ninguno'], ...(docs || []).filter((x) => x.tipo === 'informativo' && x.id !== doc?.id).map((x) => [x.id, x.titulo])], doc?.ficha_de || ''),
    contenido: area(doc?.contenido, { rows: tipo === 'ficha' ? 4 : 18 }), ficha: area(doc?.ficha, { rows: 18, spellcheck: 'false', style: 'font-family:monospace;font-size:12px' }) };
  const errores = h('div', { class: 'small', style: 'color:#b45309' });
  F.ficha.oninput = () => { const e = parsearFicha(F.ficha.value).errores; clear(errores, e.join(' ')); };
  const ayuda = h('details', { class: 'small muted' }, h('summary', {}, 'Cómo se escribe una ficha'), h('pre', { class: 'small', style: 'white-space:pre-wrap' },
    '## Sección\n> Instrucción o nota\nEtiqueta | texto            (area, fecha, hora, numero, alumno, profesora)\nEtiqueta | opcion: A; B; C\nEtiqueta | casillas: A; B; C\nEtiqueta | criterios: 3; 2; 1; NO\n- Indicador (uno por línea)\nEtiqueta | tabla(3): Actuación; Responsable; Plazo@fecha; Tipo@opcion(a,b)\n@firma Firma de la profesora | profesora   (coordinacion, direccion o familia)\n\n«familia» activa el circuito en papel: imprimir → firmar → escanear.'));
  const pintar = () => {
    if (editando) {
      clear(d.cuerpo, [dlCat, h('div', { class: 'form-section' }, campo('Título', F.titulo, { full: true, req: true }), campo('Categoría', F.cat), campo('Estado', F.estado), campo('Curso', F.curso), campo('Orden dentro de la categoría', F.orden),
        campo('Se usa en el módulo', F.modulo), campo('Pertenece al protocolo', F.padre), campo('Original (OneDrive)', F.original, { full: true }),
        campo('Confidencial (solo dirección y coordinación)', F.conf),
        campo(tipo === 'ficha' ? 'Instrucciones' : 'Contenido', F.contenido, { full: true }),
        tipo === 'ficha' ? campo('Definición de la ficha', h('div', {}, F.ficha, errores, ayuda), { full: true }) : null),
      h('div', { class: 'small muted' }, 'Formato: «# Título», «## Subtítulo», «- elemento», «1. elemento», «**negrita**», «| a | b |» para tablas. Al guardar sube la versión.')]);
    } else {
      const hijas = (docs || []).filter((x) => x.ficha_de === doc.id && x.estado !== 'archivado');
      const defV = doc.tipo === 'ficha' ? parsearFicha(doc.ficha) : null;
      clear(d.cuerpo, [h('div', { class: 'small muted' }, `${doc.categoria || 'Sin categoría'}${doc.curso ? ` · ${doc.curso}` : ''} · versión ${doc.version} · ${doc.estado}${doc.confidencial ? ' · confidencial' : ''}`),
        doc.modulo && MODULOS[doc.modulo] ? h('div', { class: 'small' }, 'Se usa en: ', h('a', { href: MODULOS[doc.modulo][1], onclick: () => d.cerrar() }, MODULOS[doc.modulo][0])) : null,
        doc.original ? h('div', { class: 'small muted' }, 'Original en OneDrive: ', h('code', {}, doc.original)) : null,
        renderTexto(doc.contenido),
        hijas.length ? h('div', { class: 'card' }, h('h4', {}, 'Fichas de este protocolo'), hijas.map((x) => h('div', { class: 'ac-fila', style: 'gap:8px;margin:4px 0' }, '📝 ', x.titulo, ctx.edita('ac_fichas') ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirFicha({ doc: x, ctx, recargar, alumnos, profes, docs }) }, 'Rellenar') : null))) : null,
        defV ? [h('h4', {}, 'Vista previa de la ficha'), dibujarFicha(defV, {}, { editable: false, alumnos: [], profes: [] }).el] : null]);
    }
    clear(d.pie, doc && ctx.esAdmin() ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Borrar documento', texto: doc.titulo, ok: 'Borrar', peligro: true })) { try { await api.del('ac_documentos', doc.id); toast('Documento borrado'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Borrar') : null,
      h('div', { class: 'ac-fila' }, h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'),
        doc?.tipo === 'ficha' && doc.estado === 'vigente' && ctx.edita('ac_fichas') && !editando ? h('button', { class: 'btn primary', type: 'button', onclick: () => abrirFicha({ doc, ctx, recargar, alumnos, profes, docs }) }, 'Rellenar ficha') : null,
        editando ? guardarBoton('Guardar', async () => {
          if (!F.titulo.value.trim()) { toast('Falta el título.', 'error'); return; }
          const fila = { titulo: F.titulo.value.trim(), categoria: F.cat.value.trim() || null, estado: F.estado.value, contenido: F.contenido.value, tipo, curso: F.curso.value.trim() || null, orden: +F.orden.value || 0,
            modulo: F.modulo.value || null, original: F.original.value.trim() || null, confidencial: F.conf.checked, ficha_de: F.padre.value || null, ficha: tipo === 'ficha' ? F.ficha.value : null };
          try { if (doc) await api.upd('ac_documentos', doc.id, { ...fila, version: doc.version + 1 }); else await api.ins('ac_documentos', fila); toast('Guardado'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
        }) : editor ? h('button', { class: 'btn primary', type: 'button', onclick: () => { editando = true; pintar(); } }, 'Editar') : null));
  };
  pintar();
}
