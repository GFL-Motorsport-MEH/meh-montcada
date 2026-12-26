// Fichas de inscripción: todas las fichas de los alumnos en un sitio, con estadística de quién no la ha entregado o actualizado este curso.
// Los archivos ya están en OneDrive (carpeta «Fichas de Inscripcion\<curso>»): se relacionan con cada alumno por el número del nombre del
// archivo (o por el nombre), sin abrirlos. «Sin archivo = sin ficha».
import { vistaPrevia } from '../visor-factura.js';
import { guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, normalizar } from '../ui.js';
import * as api from './api.js';
import * as od from '../onedrive.js';
import { cabecera, tabla, pill, nombreAlumno, buscadorAlumno, refrescar } from './kit.js';
import { relacionarFicha, claveCurso } from './fichas_match.js';
import { abrirFicha } from './alumnos.js'; // importación circular: solo se usa al pulsar, no al cargar

export const TIPO_FICHA = 'Ficha de inscripción';
export const TIPOS_DOC = [TIPO_FICHA, 'Autorización para salir solo', 'Autorización de imágenes', 'Otro'];
// carpeta de cada centro dentro de «MEH\1. Gestion Academica»
// cada centro lee la carpeta enlazada «academia.fichas.<clave>» (Configuración › OneDrive › Carpetas)
export const CENTRO_CLAVE = { MONTCADA: 'montcada', ALCANTARILLA: 'alcantarilla' };
const carpetaDe = (ctx) => CENTRO_CLAVE[String(ctx.centroActual?.()?.nombre || 'MONTCADA').toUpperCase()] || null;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);

export async function abrirDoc(doc) {
  try { // visor de la app (PDF o imagen); los de OneDrive salen por su enlace temporal
    const { verDocumento } = await import('../visor-factura.js');
    await verDocumento(String(doc.ruta || '').startsWith('od:') ? { url: () => api.urlDocAlumno(doc), nombre: doc.nombre } : { bucket: 'alumnos-docs', ruta: doc.ruta, nombre: doc.nombre }, doc.nombre || 'Documento');
  } catch (ex) { toast(ex.message, 'error'); }
}

// Sincroniza la carpeta de OneDrive con la base de datos: crea el registro de cada archivo nuevo (relacionado con su alumno), quita los de
// archivos que ya no están en la carpeta y deja marcados los que hay que revisar. Nunca toca los archivos de OneDrive.
// Solo valen las fichas del curso 2026-27; las carpetas de cursos anteriores están obsoletas y se ignoran
export const CURSO_FICHAS = '2026-27';

export async function sincronizarFichas(ctx) {
  const carpeta = carpetaDe(ctx);
  if (!carpeta) throw new Error('Todavía no se ha indicado la carpeta de fichas de este centro.');
  const [listado, alumnos, docs] = await Promise.all([od.listarFichas(carpeta), api.alumnos(), api.alumnoDocs()]);
  const cursos = ctx.state.cursos || [];
  const cursoDe = new Map(cursos.map((c) => [claveCurso(c.nombre), c.id]));
  const enCarpeta = new Map(); // ruta -> { archivo, curso_id }
  for (const c of listado) if (claveCurso(c.curso) === CURSO_FICHAS) for (const a of c.archivos) enCarpeta.set('od:' + a.id, { a, curso_id: cursoDe.get(claveCurso(c.curso)) || null });
  const existentes = new Map(docs.filter((d) => d.origen === 'carpeta').map((d) => [d.ruta, d]));
  const nuevas = []; let sinRelacion = 0; let revisar = 0;
  for (const [ruta, { a, curso_id }] of enCarpeta) {
    if (existentes.has(ruta)) continue;
    const rel = relacionarFicha(a.nombre, alumnos);
    // un mismo archivo para dos hermanos: una fila por alumno
    if (!rel.length) { sinRelacion++; nuevas.push({ alumno_id: null, curso_id, tipo: TIPO_FICHA, nombre: a.nombre, ruta, tamano: a.tamano, origen: 'carpeta', revisar: true, nota: 'No se ha podido relacionar con ningún alumno.' }); continue; }
    rel.forEach((r) => { if (r.revisar) revisar++; nuevas.push({ alumno_id: r.alumno_id, curso_id, tipo: TIPO_FICHA, nombre: a.nombre, ruta, tamano: a.tamano, origen: 'carpeta', revisar: r.revisar, nota: r.nota }); });
  }
  const quitar = docs.filter((d) => d.origen === 'carpeta' && !enCarpeta.has(d.ruta)).map((d) => d.id);
  // archivos que siguen en la carpeta pero han cambiado (renombrados o sustituidos por una versión nueva): se actualiza el nombre y el tamaño
  const cambiados = docs.filter((d) => d.origen === 'carpeta' && enCarpeta.has(d.ruta)).filter((d) => { const { a } = enCarpeta.get(d.ruta); return a.nombre !== d.nombre || (a.tamano != null && Number(a.tamano) !== Number(d.tamano)); });
  for (const d of cambiados) { const { a } = enCarpeta.get(d.ruta); await api.upd('ac_alumno_docs', d.id, { nombre: a.nombre, tamano: a.tamano }); }
  if (nuevas.length) await api.insMany('ac_alumno_docs', nuevas);
  if (quitar.length) await api.delMany('ac_alumno_docs', quitar);
  api.invalidar();
  return { archivos: enCarpeta.size, nuevas: nuevas.length, quitadas: quitar.length, cambiados: cambiados.length, sinRelacion, revisar };
}

// ---------- documentos dentro de la ficha de cada alumno ----------
export function pintarDocsAlumno(el, alumno, ctx, curso) {
  const edita = ctx.edita('ac_alumnos');
  async function pintar() {
    const todos = (await api.alumnoDocs()).filter((d) => d.alumno_id === alumno.id);
    const cursoNom = new Map((ctx.state.cursos || []).map((c) => [c.id, c.nombre]));
    const lista = todos.length ? todos.map((d) => h('div', { class: 'ac-fila' },
      pill(d.tipo, d.tipo === TIPO_FICHA ? 'ok' : 'off'), d.curso_id && d.curso_id !== curso.id ? pill(cursoNom.get(d.curso_id) || 'otro curso', 'warn') : null,
      h('button', { class: 'btn small ghost', type: 'button', title: 'Abrir el archivo', onclick: () => abrirDoc(d) }, `📄 ${d.nombre}`),
      d.revisar ? pill('revisar', 'warn') : null, d.tamano ? h('span', { class: 'muted small' }, kb(d.tamano)) : null,
      edita ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
        if (!await confirmar({ titulo: 'Quitar documento', texto: d.origen === 'carpeta' ? 'Se quita de la ficha del alumno. El archivo de la carpeta de OneDrive no se borra.' : 'Se borra el documento.', ok: 'Quitar', peligro: true })) return;
        try { await api.quitarDocAlumno(d); toast('Quitado'); pintar(); } catch (ex) { toast(ex.message, 'error'); }
      } }, '✕') : null)) : [h('div', { class: 'muted small' }, 'Sin documentos. Aquí van la ficha de inscripción, las autorizaciones para salir solo…')];
    const tipo = h('select', { 'aria-label': 'Tipo de documento' }, TIPOS_DOC.map((t) => h('option', { value: t }, t)));
    const archivo = vistaPrevia(h('input', { type: 'file', accept: 'application/pdf,image/*', 'aria-label': 'Archivo' }));
    const subir = h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
      const f = archivo.files[0]; if (!f) { toast('Elige un archivo.', 'error'); return; }
      subir.disabled = true;
      try {
        const ruta = await api.subirDocAlumno(alumno, f);
        await api.ins('ac_alumno_docs', { alumno_id: alumno.id, curso_id: curso.id, tipo: tipo.value, nombre: f.name, ruta, tamano: f.size, origen: 'subida' });
        toast('Documento guardado'); pintar();
      } catch (ex) { toast(ex.message, 'error'); } finally { subir.disabled = false; }
    } }, 'Subir');
    // volver a mirar la carpeta de fichas de OneDrive (archivos nuevos o actualizados de este alumno)
    const refrescarC = edita && carpetaDe(ctx) ? h('button', { class: 'btn small', type: 'button', title: 'Volver a mirar en la carpeta de fichas de OneDrive por archivos nuevos o actualizados', onclick: async () => {
      refrescarC.disabled = true; refrescarC.textContent = '🔄 Leyendo…';
      try {
        const r = await sincronizarFichas(ctx);
        const antes = todos.length; await pintar();
        const ahora = (await api.alumnoDocs()).filter((d) => d.alumno_id === alumno.id).length;
        toast(`Carpeta leída: ${r.archivos} archivos${r.nuevas ? ` · ${r.nuevas} nuevos` : ''}${r.cambiados ? ` · ${r.cambiados} actualizados` : ''}${ahora > antes ? ` · ${ahora - antes} de este alumno` : ' · nada nuevo de este alumno'}`);
      } catch (ex) { toast(ex.message, 'error'); refrescarC.disabled = false; refrescarC.textContent = '🔄 Refrescar carpeta'; }
    } }, '🔄 Refrescar carpeta') : null;
    clear(el, ...lista, edita ? h('div', { class: 'ac-fila' }, tipo, archivo, subir, refrescarC) : null);
  }
  pintar().catch((ex) => clear(el, h('div', { class: 'muted small' }, 'No se han podido cargar los documentos: ' + ex.message)));
}

// Selector «Lista / Fichas de inscripción» que se pone en la cabecera de Alumnos (las fichas viven dentro de Alumnos, no son pestaña)
export function segAlumnos(actual) {
  const seg = h('div', { class: 'segmented', role: 'tablist' }, [['lista', 'Lista de alumnos'], ['fichas', 'Fichas de inscripción'], ['alergias', 'Alergias']].map(([k, l]) =>
    h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(actual === k), onclick: () => { guardarV('alumnos.vista', k); refrescar(); } }, l)));
  return seg;
}
// ---------- vista «Fichas de inscripción» (dentro de Alumnos) ----------
export async function renderFichasInscripcion(view, ctx) {
  clear(view, cargando());
  const curso = (ctx.state.cursos || []).find((c) => claveCurso(c.nombre) === CURSO_FICHAS) || ctx.cursoActual();
  const edita = ctx.edita('ac_alumnos');
  const [alumnos, insc, docs] = await Promise.all([api.alumnos(), api.inscripciones(curso.id), api.alumnoDocs()]);
  const cursos = ctx.state.cursos || [];
  const cursoNom = new Map(cursos.map((c) => [c.id, c.nombre]));
  const porId = new Map(alumnos.map((a) => [a.id, a]));
  const inscritos = alumnos.filter((a) => a.estado === 'inscrito' && Number(a.num) >= 1 && insc.some((i) => i.alumno_id === a.id));
  const cursoOk = new Set(cursos.filter((c) => claveCurso(c.nombre) === CURSO_FICHAS).map((c) => c.id));
  const fichas = docs.filter((d) => d.tipo === TIPO_FICHA && (d.origen !== 'carpeta' || cursoOk.has(d.curso_id)));
  const deAlumno = (id) => fichas.filter((d) => d.alumno_id === id);
  const filas = inscritos.map((a) => { const f = deAlumno(a.id); return { a, ahora: f.filter((d) => d.curso_id === curso.id), antes: [] }; });
  const con = filas.filter((x) => x.ahora.length);
  const sin = filas.filter((x) => !x.ahora.length);
  const sinPeroAntes = sin.filter((x) => x.antes.length);
  const porRelacionar = docs.filter((d) => d.origen === 'carpeta' && (d.revisar || !d.alumno_id) && (d.curso_id === curso.id || !d.curso_id));
  const f = { vista: 'sin' };
  const cont = h('div');
  const kpi = (l, v, sub, cls = '') => h('div', { class: `card kpi ${cls}` }, h('div', { class: 'label' }, l), h('div', { class: 'value' }, v), sub ? h('div', { class: 'sub' }, sub) : null);
  const pct = (n) => (inscritos.length ? `${(n * 100 / inscritos.length).toFixed(1).replace('.', ',')} %` : '');
  const nota = h('div', { class: 'count' });
  const btnSync = edita ? h('button', { class: 'btn small primary', type: 'button', title: 'Lee la carpeta de OneDrive y relaciona cada archivo con su alumno por el número del nombre', onclick: async () => {
    btnSync.disabled = true; nota.textContent = 'Leyendo la carpeta de OneDrive…';
    try {
      const r = await sincronizarFichas(ctx);
      toast(`Carpeta leída: ${r.archivos} archivos · ${r.nuevas} nuevos${r.cambiados ? ` · ${r.cambiados} actualizados` : ''}${r.quitadas ? ` · ${r.quitadas} ya no están` : ''}${r.revisar + r.sinRelacion ? ` · ${r.revisar + r.sinRelacion} por revisar` : ''}`);
      api.invalidar(); refrescar();
    } catch (ex) { nota.textContent = ''; toast(ex.message, 'error'); } finally { btnSync.disabled = false; }
  } }, '🔄 Sincronizar con la carpeta de OneDrive') : null;

  const vistas = [['sin', `Sin ficha de este curso (${sin.length})`], ['con', `Con ficha (${con.length})`], ['revisar', `Por relacionar / revisar (${porRelacionar.length})`], ['todos', `Todos los archivos (${fichas.length})`]];
  const tabs = h('div', { class: 'tabs', style: 'margin:10px 0' }, vistas.map(([k, t]) => h('button', { class: 'btn small' + (f.vista === k ? ' primary' : ''), type: 'button', 'data-vista': k, onclick: () => { f.vista = k; tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('primary', b.dataset.vista === k)); pintar(); } }, t)));
  const enlaces = (l) => (l.length ? h('span', {}, l.map((d, i) => [i ? ' · ' : '', h('a', { href: '#', onclick: (e) => { e.preventDefault(); abrirDoc(d); } }, d.nombre.length > 34 ? d.nombre.slice(0, 32) + '…' : d.nombre)])) : '');
  const abrirAlumno = (a) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); abrirFicha(a, ctx, () => { api.invalidar(); refrescar(); }); } }, nombreAlumno(a));

  function pintar() {
    if (f.vista === 'sin') {
      clear(cont, h('div', { class: 'count', style: 'margin-bottom:6px' }, `${sin.length} inscritos de ${curso.nombre} sin archivo de ficha${sinPeroAntes.length ? ` · ${sinPeroAntes.length} de ellos tienen la de un curso anterior (sin actualizar)` : ''}.`),
        tabla([
          { t: 'Nº', v: (x) => String(x.a.num), s: (x) => Number(x.a.num), num: true },
          { t: 'Alumno', v: (x) => abrirAlumno(x.a), s: (x) => nombreAlumno(x.a) },
          { t: 'Situación', v: (x) => (x.antes.length ? pill('Sin actualizar', 'warn') : pill('Sin ficha', 'off')), s: (x) => (x.antes.length ? 'Sin actualizar' : 'Sin ficha') },
        ], sin, { vacio: 'Todos los inscritos tienen su ficha de este curso. 🎉' }));
    } else if (f.vista === 'con') {
      clear(cont, tabla([
        { t: 'Nº', v: (x) => String(x.a.num), s: (x) => Number(x.a.num), num: true },
        { t: 'Alumno', v: (x) => abrirAlumno(x.a), s: (x) => nombreAlumno(x.a) },
        { t: 'Ficha de este curso', v: (x) => enlaces(x.ahora), s: (x) => x.ahora.map((d) => d.nombre).join(' ') },
        { t: 'Archivos', v: (x) => String(x.ahora.length), s: (x) => x.ahora.length, num: true },
      ], con, { vacio: 'Todavía no hay fichas de este curso. Pulsa «Sincronizar con la carpeta de OneDrive».' }));
    } else if (f.vista === 'revisar') {
      const lista = porRelacionar;
      clear(cont, lista.length ? h('div', {}, h('div', { class: 'count', style: 'margin-bottom:6px' }, 'Archivos que no se han podido relacionar con seguridad (el número no coincide o el nombre es distinto). Elige el alumno correcto y confírmalo.'),
        lista.map((d) => {
          const al = d.alumno_id ? porId.get(d.alumno_id) : null;
          const buscador = buscadorAlumno(alumnos.filter((a) => Number(a.num) >= 1), { valorId: d.alumno_id, placeholder: 'Alumno…' });
          return h('div', { class: 'ac-fila' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => abrirDoc(d) }, `📄 ${d.nombre}`),
            h('span', { class: 'muted small' }, d.nota || ''), al ? pill(`Propuesto: ${nombreAlumno(al)}`, 'warn') : pill('Sin alumno', 'off'),
            edita ? [buscador, h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
              const a = buscador.getAlumno(); if (!a) { toast('Elige un alumno de la lista.', 'error'); return; }
              try { await api.upd('ac_alumno_docs', d.id, { alumno_id: a.id, revisar: false, nota: null }); toast('Relacionada'); api.invalidar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
            } }, '✓ Confirmar')] : null);
        })) : h('div', { class: 'card empty' }, 'Nada por revisar.'));
    } else {
      clear(cont, tabla([
        { t: 'Archivo', v: (d) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); abrirDoc(d); } }, d.nombre), s: (d) => d.nombre },
        { t: 'Alumno', v: (d) => (porId.get(d.alumno_id) ? abrirAlumno(porId.get(d.alumno_id)) : '—'), s: (d) => (porId.get(d.alumno_id) ? nombreAlumno(porId.get(d.alumno_id)) : '') },
        { t: 'Curso', v: (d) => cursoNom.get(d.curso_id) || '', s: (d) => cursoNom.get(d.curso_id) || '' },
        { t: 'Origen', v: (d) => (d.origen === 'carpeta' ? 'Carpeta OneDrive' : 'Subido aquí'), s: (d) => (d.origen === 'carpeta' ? 'Carpeta OneDrive' : 'Subido aquí') },
        { t: 'Tamaño', v: (d) => (d.tamano ? kb(d.tamano) : ''), s: (d) => d.tamano || 0, num: true },
      ], fichas, { vacio: 'Todavía no hay fichas. Pulsa «Sincronizar con la carpeta de OneDrive».' }));
    }
  }
  clear(view,
    cabecera('Alumnos', null, segAlumnos('fichas')),
    h('div', { class: 'section-actions', style: 'margin:4px 0 8px' }, h('span', { class: 'muted small' }, `Fichas de inscripción del curso ${CURSO_FICHAS} · el archivo manda: si no está en la carpeta, no hay ficha`), btnSync),
    nota,
    h('div', { class: 'kpi-row kpi-4', style: 'margin-bottom:6px' },
      kpi('Inscritos', String(inscritos.length), `alumnos de ${curso.nombre}`),
      kpi('Con ficha de este curso', String(con.length), pct(con.length) + ' entregadas / actualizadas', con.length === inscritos.length ? 'ok' : ''),
      kpi('Sin ficha de este curso', String(sin.length), `${pct(sin.length)} · ${sinPeroAntes.length} con ficha de un curso anterior`, sin.length ? 'warn' : 'ok'),
      kpi('Por relacionar / revisar', String(porRelacionar.length), 'archivos dudosos o sin alumno', porRelacionar.length ? 'warn' : '')),
    tabs, cont);
  pintar();
}
