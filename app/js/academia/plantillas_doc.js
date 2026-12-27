// Documentos base RELLENABLES (Autorizaciones): el texto de la plantilla (ac_plantillas.texto) con huecos {{…}} que se rellenan con los
// datos del alumno y de su centro, o se imprimen en blanco (líneas para escribir a mano). Sirven para todos los centros: los datos del
// centro (nombre, dirección, población, teléfono, email, razón social…) salen de centros.datos.
//   # Título              → título del documento
//   > Texto               → nota en letra pequeña
//   [{{marca_sola}}] Texto → casilla (marcada con X si el dato lo dice)
//   @firma Etiqueta       → recuadro para firmar
//   resto                 → párrafo
import { h, toast } from '../ui.js';
import * as api from './api.js';
import { nombreAlumno, hhmm, DIAS_CORTO } from './kit.js';
import { claseAlumno, claseDe } from './recogidas_util.js';

export const CAMPOS_CENTRO = [['nombre_comercial', 'Nombre en los documentos'], ['razon_social', 'Razón social'], ['cif', 'CIF'], ['direccion', 'Dirección'], ['cp', 'Código postal'], ['poblacion', 'Población'], ['telefono', 'Teléfono'], ['email', 'Email'], ['web', 'Web']];
// huecos que entiende la plantilla (se enseñan al editarla)
export const HUECOS = [
  ['alumno', 'Nombre y apellidos del alumno'], ['fecha_nacimiento', 'Fecha de nacimiento'], ['nivel', 'Nivel en la academia (LEVEL 5)'], ['horario', 'Horario de clase'], ['colegio', 'Colegio'], ['clase', 'Curso del colegio'], ['curso', 'Curso de la academia (2026.27)'], ['curso_barra', 'Curso 2026/2027'],
  ['responsable', 'Padre / madre / tutor'], ['dni_responsable', 'DNI del responsable (siempre a mano)'], ['telefono', 'Teléfono de contacto'], ['email', 'Email de contacto'],
  ['dias', 'Días (de la recogida o de la salida)'], ['hora', 'Hora (de la recogida o de la salida)'], ['persona', 'Quién lo recoge'], ['parentesco', 'Parentesco'], ['telefono_persona', 'Teléfono de quien lo recoge'],
  ['marca_sola', 'X si sale solo'], ['marca_persona', 'X si lo recoge otra persona'], ['marca_rrss_si', 'X si autoriza imágenes'], ['marca_rrss_no', 'X si no las autoriza'],
  ['fecha', 'Fecha de hoy'], ['dia', 'Día de hoy'], ['mes', 'Mes de hoy'], ['anio', 'Año de hoy'], ['centro.nombre', 'Nombre del centro'], ...CAMPOS_CENTRO.filter(([k]) => k !== 'nombre_comercial').map(([k, t]) => [`centro.${k}`, `${t} del centro`]),
];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fechaLarga = (d = new Date()) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtF = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('es-ES') : '');
const DIAS_LARGO = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const diasTxt = (d) => { const l = (d || []).slice().sort().map((n) => DIAS_LARGO[n]); return l.length > 1 ? `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}` : l[0] || ''; };
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const centroDe = (id) => { const cs = api.centrosLista(); return cs.find((c) => c.id === id) || cs.find((c) => c.id === api.centroActual?.()) || cs.find((c) => c.principal) || cs[0] || null; };
const nombreCentroDoc = (c) => (c?.datos?.nombre_comercial || (c?.nombre ? `My English House ${c.nombre.charAt(0)}${c.nombre.slice(1).toLowerCase()}` : 'la academia'));

// datos para rellenar: alumno (con su responsable si viene), su recogida (rec) y/o su autorización de salida (sal). Sin alumno: en blanco.
export function datosDoc({ alumno = null, rec = null, sal = null, curso = null, centro = null, plantilla = null, horario = '' } = {}) {
  const c = centro || centroDe(alumno?.centro_id || plantilla?.centro_id);
  const cur = curso;
  const nomCurso = (cur?.nombre || cur || '').toString().replace(/^Curso\s+/i, '');
  const y = nomCurso.match(/(20\d{2})\D(\d{2,4})/);
  const hoy = new Date();
  const d = { fecha: fechaLarga(hoy), dia: String(hoy.getDate()), mes: MESES_L[hoy.getMonth()], anio: String(hoy.getFullYear()), 'centro.nombre': nombreCentroDoc(c), curso: nomCurso,
    curso_barra: y ? `${y[1]}/${y[2].length === 2 ? y[1].slice(0, 2) + y[2] : y[2]}` : '', colegio: plantilla?.colegio || '' };
  if (!alumno) { d.dia = ''; d.mes = ''; d.anio = ''; d.fecha = ''; } // en blanco: la fecha se escribe a mano
  for (const [k] of CAMPOS_CENTRO) if (k !== 'nombre_comercial') d[`centro.${k}`] = c?.datos?.[k] || '';
  if (!d['centro.razon_social']) d['centro.razon_social'] = d['centro.nombre'];
  if (!alumno) return { ...d, _blanco: true };
  const r = alumno.responsable || {};
  Object.assign(d, {
    alumno: `${alumno.nombre || ''} ${alumno.apellidos || ''}`.trim() || nombreAlumno(alumno), fecha_nacimiento: fmtF(alumno.fecha_nacimiento), nivel: String(alumno.nivel || '').toUpperCase(), horario,
    colegio: rec?.centro || plantilla?.colegio || alumno.colegio || '', clase: claseDe(rec?.observaciones) || (curso ? claseAlumno('', alumno, curso.nombre).texto : ''),
    responsable: `${r.nombre || ''} ${r.apellidos || ''}`.trim(), telefono: r.telefono || '', email: r.email || '',
    marca_rrss_si: alumno.autoriza_rrss === true ? 'X' : '', marca_rrss_no: alumno.autoriza_rrss === false ? 'X' : '',
  });
  if (rec) Object.assign(d, { dias: diasTxt(rec.dias), hora: hhmm(rec.hora_recogida) });
  if (sal) Object.assign(d, { dias: diasTxt(sal.dias), hora: hhmm(sal.hora), persona: sal.tipo === 'sola' ? '' : sal.persona || '', parentesco: sal.tipo === 'sola' ? '' : sal.parentesco || '',
    telefono_persona: sal.tipo === 'sola' ? '' : sal.telefono || '', marca_sola: sal.tipo === 'sola' ? 'X' : '', marca_persona: sal.tipo === 'sola' ? '' : 'X' });
  return d;
}

// HTML del documento (una página A4)
export function htmlDoc(p, datos) {
  const valor = (k) => { const v = datos[k.trim()]; return v ? `<b>${esc(v)}</b>` : `<span class="hueco${/^marca_/.test(k.trim()) ? ' marca' : ''}"></span>`; };
  const linea = (t) => esc(t).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => valor(k)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
  const cuerpo = String(p.texto || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    let m;
    if ((m = l.match(/^#\s+(.*)/))) return `<h1>${linea(m[1])}</h1>`;
    if ((m = l.match(/^>\s?(.*)/))) return `<p class="nota">${linea(m[1])}</p>`;
    if ((m = l.match(/^@firma\s*(.*)/i))) return `<div class="firma"><div>${linea(m[1] || 'Firma')}</div><div class="caja"></div></div>`;
    if ((m = l.match(/^\[(.*?)\]\s*(.*)/))) { const x = m[1].replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => datos[k.trim()] || ''); return `<p class="casilla"><span class="box">${esc(x.trim())}</span> ${linea(m[2])}</p>`; }
    return `<p>${linea(l)}</p>`;
  }).join('\n');
  const pie = [datos['centro.razon_social'], datos['centro.cif'] && `CIF: ${datos['centro.cif']}`, datos['centro.telefono'] && `TLF: ${datos['centro.telefono']}`, datos['centro.email']].filter(Boolean).map(esc).join('<br>');
  const logo = esc(datos['centro.logo'] || `${location.origin}/logo.png`);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(p.titulo)}${datos.alumno ? ' · ' + esc(datos.alumno) : ''}</title><style>
    @page { size: A4 portrait; margin: 14mm 20mm 12mm; }
    body { font: 11.5pt/1.7 Arial, Helvetica, sans-serif; color: #111; margin: 0; }
    .logo { display: block; margin: 0 auto 10px; width: 34mm; height: auto; }
    h1 { font: 700 15pt/1.3 Arial, sans-serif; text-align: center; margin: 4px 12mm 26px; text-transform: uppercase; }
    p { margin: 0 0 14px; text-align: justify; } p.nota { font-size: 10pt; color: #333; font-style: italic; }
    .hueco { display: inline-block; min-width: 170px; border-bottom: 1px solid #000; height: 1em; vertical-align: -2px; } .hueco.marca { min-width: 0; border: 0; }
    .casilla { display: flex; gap: 10px; align-items: flex-start; } .box { flex: none; display: inline-grid; place-items: center; width: 15px; height: 15px; border: 1.5px solid #000; font: 700 10pt Arial; margin-top: 4px; }
    .firma { margin-top: 22px; } .firma .caja { box-sizing: border-box; height: 32mm; border: 1px solid #000; margin-top: 10px; }
    footer { position: fixed; bottom: 0; left: 0; right: 0; font: 700 7.5pt/1.4 Arial, sans-serif; text-align: center; }
  </style></head><body><img class="logo" src="${logo}" alt="">
  ${cuerpo}${pie ? `<footer>${pie}</footer>` : ''}</body></html>`;
}

// imprime una o varias (alumnos) en un solo trabajo de impresión: cada documento en su página
export function imprimirPlantilla(p, contextos = [null]) {
  if (!p?.texto) { toast('Este documento base no tiene texto para rellenar: imprime el original.', 'error'); return; }
  const lista = (contextos.length ? contextos : [null]).map((cx) => htmlDoc(p, datosDoc({ ...(cx || {}), plantilla: p })));
  const partes = lista.map((x) => x.match(/<body>([\s\S]*)<\/body>/)[1]);
  const html = lista[0].replace(/<body>[\s\S]*<\/body>/, `<body>${partes.map((b, i) => `<section style="${i ? 'break-before:page;' : ''}">${b}</section>`).join('')}</body>`);
  window.__ultimaPlantilla = { titulo: p.titulo, html, n: lista.length }; // para los tests
  const marco = h('iframe', { style: 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden', title: p.titulo });
  marco.srcdoc = html;
  marco.onload = () => { try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch (ex) { toast('No se puede imprimir: ' + ex.message, 'error'); } setTimeout(() => marco.remove(), 60000); };
  document.body.append(marco);
}

// plantillas que tocan a un alumno/centro/colegio (para los botones de la ficha)
export async function plantillasPara({ ambitos = null, centroId = null, colegio = null } = {}) {
  const todas = await api.plantillas().catch(() => []);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return todas.filter((p) => p.texto && (!ambitos || ambitos.includes(p.ambito)) && (!p.centro_id || !centroId || p.centro_id === centroId) && (!p.colegio || !colegio || norm(p.colegio) === norm(colegio)));
}

// ---- cajón «📄 Documentos base»: imprimir en blanco u original; quien edita Recogidas cambia el texto, añade documentos nuevos y los datos de cada centro
const AMBITOS = [['recogidas', 'Recogidas'], ['extraescolares', 'Extraescolares'], ['salidas', 'Salida menores'], ['general', 'Todas las pestañas']];
export async function abrirPlantillas(ambito, editor) {
  const ui = await import('../ui.js'); const kit = await import('./kit.js');
  const d = kit.drawer({ titulo: 'Documentos base para imprimir', ancho: 680 });
  const origen = (p) => (String(p.ruta).startsWith('od:') ? { url: async () => (await import('../onedrive.js')).enlace('ac_plantillas', p.id), nombre: p.nombre_archivo || p.titulo + '.pdf' } : { bucket: 'recogidas-docs', ruta: p.ruta, nombre: p.nombre_archivo || p.titulo + '.pdf' });
  const centros = api.centrosLista();
  const nomCentro = (id) => (id ? (centros.find((c) => c.id === id)?.nombre || '?') : 'todos los centros');
  const lista = h('div'); const zonaEd = h('div');
  async function pintar() {
    api.invalidar();
    const todas = await api.plantillas().catch((ex) => { ui.toast(ex.message, 'error'); return []; });
    const mias = todas.filter((p) => p.ambito === ambito || p.ambito === 'general');
    const otras = todas.filter((p) => !mias.includes(p));
    const fila = (p) => h('div', { class: 'ac-fila', style: 'justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)', 'data-t': 'plantilla' },
      h('span', {}, h('strong', {}, p.titulo), h('div', { class: 'small muted' }, [(AMBITOS.find(([k]) => k === p.ambito) || [0, p.ambito])[1], nomCentro(p.centro_id), p.colegio && `colegio ${p.colegio}`, p.texto ? 'rellenable' : null].filter(Boolean).join(' · '))),
      h('span', { class: 'ac-fila', style: 'gap:4px;flex-wrap:wrap;justify-content:flex-end' },
        p.texto ? h('button', { class: 'btn small', type: 'button', title: 'Con los datos del centro y los huecos del alumno en blanco', onclick: () => imprimirPlantilla(p) }, '🖨 En blanco') : null,
        p.ruta ? h('button', { class: 'btn small ghost', type: 'button', title: p.nombre_archivo || 'Archivo original', onclick: () => import('../visor-factura.js').then((m) => m.verDocumento(origen(p), p.titulo)).catch((ex) => ui.toast(ex.message, 'error')) }, '👁 Original') : null,
        p.ruta ? h('button', { class: 'btn small ghost', type: 'button', title: 'Imprimir el archivo original', onclick: () => import('../imprimir-docs.js').then((m) => m.imprimirDocumentos([{ origen: origen(p), titulo: p.titulo }], { nombre: p.nombre_archivo || p.titulo + '.pdf' })).catch((ex) => ui.toast(ex.message, 'error')) }, '🖨 Original') : null,
        editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => editar(p) }, '✎ Editar') : null));
    ui.clear(lista, mias.length ? mias.map(fila) : h('p', { class: 'muted small' }, 'Todavía no hay documentos base para esta pestaña.'),
      otras.length ? h('details', { style: 'margin-top:10px' }, h('summary', { class: 'small' }, `De otras pestañas (${otras.length})`), otras.map(fila)) : null);
  }
  // editar o crear: texto con huecos, a qué pestaña, centro y colegio; el archivo original es opcional
  function editar(p = null) {
    const tit = kit.txt(p?.titulo || '', { placeholder: 'Título (p. ej. Autorización de excursión)' });
    const amb = kit.sel(AMBITOS, p?.ambito || ambito);
    const cen = kit.sel([['', 'Todos los centros'], ...centros.map((c) => [c.id, c.nombre])], p?.centro_id || '');
    const col = kit.txt(p?.colegio || '', { placeholder: 'Solo para este colegio (opcional)' });
    const tex = kit.area(p?.texto || '# TÍTULO DEL DOCUMENTO\nYo, {{responsable}}, con DNI {{dni_responsable}}, como padre / madre / tutor legal del alumno/a {{alumno}}, …\nEn {{centro.poblacion}}, a {{fecha}}\n@firma Firma del padre / madre / tutor legal');
    tex.rows = 12; tex.style.fontFamily = 'ui-monospace, monospace'; tex.style.fontSize = '12px';
    const arch = h('input', { type: 'file', accept: 'application/pdf,image/*' });
    const ayuda = h('details', { class: 'small' }, h('summary', {}, 'Huecos que se rellenan solos'), h('p', { class: 'muted' }, '# título · > nota · [{{marca_sola}}] casilla · @firma Etiqueta. Lo que no tenga dato sale como línea en blanco.'),
      h('ul', { class: 'small', style: 'columns:2' }, HUECOS.map(([k, t]) => h('li', {}, h('code', {}, `{{${k}}}`), ' ', t))));
    const guardar = kit.guardarBoton(p ? 'Guardar cambios' : 'Añadir', async () => {
      const f = arch.files[0];
      if (!p && !f && !tex.value.trim()) { ui.toast('Escribe el texto o elige el archivo.', 'error'); return; }
      if (f && f.size > 10 * 1024 * 1024) { ui.toast('El archivo pasa de 10 MB.', 'error'); return; }
      try {
        const fila = { titulo: tit.value.trim() || f?.name.replace(/\.[^.]+$/, '') || 'Documento', ambito: amb.value, centro_id: cen.value || null, colegio: col.value.trim() || null, texto: tex.value.trim() || null };
        if (f) Object.assign(fila, { ruta: await api.subirDocRecogida(f, 'plantillas', 'base'), nombre_archivo: f.name });
        if (p) await api.upd('ac_plantillas', p.id, fila); else await api.ins('ac_plantillas', { ruta: '', orden: 50, activa: true, ...fila });
        ui.toast(p ? 'Documento base guardado' : 'Documento base añadido'); ui.clear(zonaEd); pintar();
      } catch (ex) { ui.toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    const prueba = h('button', { class: 'btn small', type: 'button', onclick: () => imprimirPlantilla({ ...(p || {}), titulo: tit.value, texto: tex.value, centro_id: cen.value || null }) }, '🖨 Probar en blanco');
    const quitar = p ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
      if (!await ui.confirmar({ titulo: 'Quitar documento base', texto: `«${p.titulo}» dejará de salir en la lista. El archivo no se borra.`, ok: 'Quitar' })) return;
      try { await api.upd('ac_plantillas', p.id, { activa: false }); ui.clear(zonaEd); pintar(); } catch (ex) { ui.toast(ex.message, 'error'); }
    } }, 'Quitar de la lista') : null;
    ui.clear(zonaEd, h('div', { class: 'form-section' }, h('h3', {}, p ? `Editar · ${p.titulo}` : 'Nuevo documento base'), kit.campo('Título', tit, { full: true }), kit.campo('Pestaña', amb), kit.campo('Centro', cen), kit.campo('Colegio', col),
      kit.campo('Texto (se rellena con los datos del alumno)', tex, { full: true }), h('div', { class: 'full' }, ayuda), kit.campo(p?.ruta ? 'Cambiar el archivo original (opcional)' : 'Archivo original (opcional, PDF o imagen)', arch, { full: true }),
      h('div', { class: 'full ac-fila' }, guardar, prueba, quitar, h('button', { class: 'btn small ghost', type: 'button', onclick: () => ui.clear(zonaEd) }, 'Cancelar'))));
    zonaEd.scrollIntoView({ behavior: 'smooth' });
  }
  // datos de cada centro para la cabecera y el pie de los documentos (solo administración)
  const datosCentro = h('details', { class: 'small', style: 'margin-top:14px' }, h('summary', {}, '🏢 Datos de cada centro en los documentos'), (() => {
    const caja = h('div'); const selC = kit.sel(centros.map((c) => [c.id, c.nombre]), centroDe(null)?.id || '');
    const pinta = () => {
      const c = centros.find((x) => x.id === selC.value); const ins = {};
      ui.clear(caja, ...CAMPOS_CENTRO.map(([k, t]) => kit.campo(t, (ins[k] = kit.txt(c?.datos?.[k] || '', { placeholder: k === 'nombre_comercial' ? `My English House ${c?.nombre || ''}` : '' })))),
        h('div', { class: 'full' }, kit.guardarBoton('Guardar datos del centro', async () => {
          const datos = Object.fromEntries(CAMPOS_CENTRO.map(([k]) => [k, ins[k].value.trim()]).filter(([, v]) => v));
          try { const db = await import('../db.js'); const nuevo = await db.actualizarCentro(c.id, { datos }); c.datos = nuevo.datos || datos; ui.toast('Datos del centro guardados'); }
          catch (ex) { ui.toast('No se han guardado (solo administración): ' + ex.message, 'error'); }
        })));
    };
    selC.addEventListener('change', pinta); pinta();
    return h('div', { class: 'form-section' }, kit.campo('Centro', selC), caja);
  })());
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Formularios para dar a las familias. «🖨 En blanco» lleva los datos del centro y deja los del alumno para escribir a mano; desde la ficha de cada alumno se imprimen ya rellenos.'),
    lista, editor ? h('div', { class: 'ac-fila', style: 'margin-top:8px' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => editar(null) }, '+ Nuevo documento base')) : null, zonaEd, editor ? datosCentro : null);
  pintar();
}
