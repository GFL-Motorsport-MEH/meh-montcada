// Recogidas: quién recoge a cada niño, de dónde (colegio / extraescolar), qué días y a qué hora, y las personas autorizadas.
// Incluye la hoja del día (para imprimir) y el importador de la hoja RECOGIDAS con mapeo de columnas.
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar, fmtEUR2, MESES } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, fecha, sel, drawer, cabecera, tabla, pill, nombreAlumno, hhmm, DIAS, DIAS_CORTO, guardarBoton, buscadorAlumno, refrescar, esVerdad } from './kit.js';
import { parseFecha } from './importar.js';
import { vistaAgenda } from './recogidas_agenda.js';
import { vistaExtraescolares } from './recogidas_extra.js';
import { vistaSalidas } from './recogidas_salidas.js';
import { claseAlumno, botonPlantillas, esRecogida } from './recogidas_util.js';
import { crearCarpetaAlumno, botonTraspaso, abrirTraspaso } from './recogidas_traspaso.js';
import { vista as vistaEstado, leerV, guardarV, vincular, crearAviso, busqueda } from '../vista.js';

const SERVICIOS = [['tarde', 'Tarde (colegio → academia)'], ['extraescolar', 'Extraescolar'], ['otro', 'Otro']];
const servicioTxt = (v) => (SERVICIOS.find(([k]) => k === v) || [0, v])[1].replace(/ \(.*\)/, '');
const diasTxt = (dias) => (dias || []).slice().sort().map((d) => DIAS_CORTO[d]).join(' ');
let f = null; // filtros (se crean al pintar, ya con el usuario conocido; se recuerdan al refrescar)
const PRECIO = 10; // cada pago de recogida: 10 € en efectivo
const DOCS = [['doc_autorizacion', 'autorizacion', 'Autorización'], ['doc_dni_padres', 'dni_padres', 'DNI padres']];
const faltaDoc = (r) => DOCS.some(([c]) => !r[c]);
const MES_NAT = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_CURSO = ['septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio'];
const mesDe = (fecha) => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(fecha.slice(5, 7)) - 1];

// la recogida y la autorización de salida cuelgan del alumno (alumno_id): botón para abrir su ficha general
export function botonFichaAlumno(alumnoId, alumnos, ctx) {
  return h('div', { class: 'ac-fila', style: 'margin-bottom:8px' }, h('button', { class: 'btn small ghost', type: 'button', title: 'Abrir la ficha general del alumno (datos, familia, documentos, grupos…)', onclick: async () => {
    const al = (alumnos || []).find((x) => x.id === alumnoId) || (await api.alumnos()).find((x) => x.id === alumnoId);
    if (!al) { toast('No se encuentra el alumno.', 'error'); return; }
    (await import('./alumnos.js')).abrirFicha(al, ctx, () => api.invalidar());
  } }, '👤 Ver ficha del alumno'));
}
// de dónde se lee cada documento: OneDrive («od:…», enlazado desde la carpeta) o Storage
const origenDoc = (r, col, etiqueta) => (String(r[col]).startsWith('od:') ? { url: async () => (await import('../onedrive.js')).enlace('ac_recogidas', r.id) }
  : { bucket: 'recogidas-docs', ruta: r[col], nombre: `${etiqueta} · ${nombreAlumno(r.alumno)}`.replace(/[^\w ñÑáéíóúÁÉÍÓÚüÜ·.-]+/g, '') + '.pdf' });
// autorización y DNI de varias recogidas en un solo PDF para imprimir (por orden de alumno)
export async function imprimirDocsRecogidas(lista, nombre = 'autorizaciones-y-dni.pdf') {
  const docs = lista.slice().sort((a, b) => nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno), 'es'))
    .flatMap((r) => DOCS.filter(([c]) => r[c]).map(([c, , et]) => ({ origen: origenDoc(r, c, et), titulo: `${nombreAlumno(r.alumno)} · ${et}` })));
  try { await (await import('../imprimir-docs.js')).imprimirDocumentos(docs, { nombre }); } catch (ex) { toast('No se puede imprimir: ' + ex.message, 'error'); }
}
// Icono por documento: si está, se abre; si falta, se puede subir (aviso en rojo). Los clics no abren la ficha de la fila.
export function iconoDoc(r, [col, tipo, etiqueta], { editor, recargar, compacto = false }) { // compacto (tablas): sin el botón de cambiar, que está en la ficha
  const input = h('input', { type: 'file', accept: 'application/pdf,image/*', hidden: true, 'aria-label': `Subir ${etiqueta}` });
  const sube = async () => { const file = input.files[0]; input.value = ''; if (!file) return; if (file.size > 10 * 1024 * 1024) { toast('El archivo pasa de 10 MB.', 'error'); return; }
    try { const ruta = await api.subirDocRecogida(file, r.alumno_id, tipo); await api.upd('ac_recogidas', r.id, { [col]: ruta }); toast(`${etiqueta} subida`); recargar(); } catch (ex) { toast('No se ha subido: ' + ex.message, 'error'); } };
  input.addEventListener('change', sube);
  const para = (fn) => (e) => { e.stopPropagation(); fn(); };
  const abre = async () => { try { await (await import('../visor-factura.js')).verDocumento(origenDoc(r, col, etiqueta), `${etiqueta} · ${nombreAlumno(r.alumno)}`); } catch (ex) { toast('No se puede abrir: ' + ex.message, 'error'); } };
  const ico = tipo === 'autorizacion' ? '📄' : '🪪';
  return h('span', { class: 'ac-fila', onclick: (e) => e.stopPropagation(), style: 'gap:4px;flex-wrap:nowrap' }, input,
    r[col] ? h('button', { class: 'btn small', type: 'button', title: `Ver ${etiqueta}`, onclick: para(abre) }, ico + ' ✓') : null,
    editor && !(compacto && r[col]) ? h('button', { class: r[col] ? 'btn small ghost' : 'btn small danger', type: 'button', title: r[col] ? `Cambiar ${etiqueta}` : `Falta ${etiqueta}: subir`, onclick: para(() => input.click()) }, r[col] ? '↻ Cambiar' : `${ico} Falta`) : (r[col] ? null : pill('falta', 'bad')));
}
let vista = 'dia';

export async function renderRecogidas(view, ctx) {
  clear(view, cargando());
  const curso = ctx.cursoActual(); const editor = ctx.edita('ac_recogidas');
  f = vistaEstado('recogidas.f', { archivadas: false, q: '', servicio: '', centro: '', dia: '', diaFecha: '', pq: '', pmes: '' });
  vista = leerV('recogidas.vista', 'dia');
  if (!['dia', 'todas', 'agenda', 'pagos'].includes(vista)) vista = 'dia';
  const [recsTodas, alumnos, auts, pagos] = await Promise.all([api.recogidas(curso.id), api.alumnos(), api.autorizados(), api.recogidasPagos(curso.id)]);
  const recs = recsTodas.filter(esRecogida); // las extraescolares de colegios donde no recogemos solo salen en Extraescolares
  const fuera = recsTodas.filter((r) => r.activa && !esRecogida(r)).length;
  const autDe = new Map(); for (const a of auts) (autDe.get(a.alumno_id) || autDe.set(a.alumno_id, []).get(a.alumno_id)).push(a);
  const recargar = () => { refrescar(); };
  const centros = [...new Set(recs.map((r) => r.centro).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  if (!f.dia || f.diaFecha !== hoyISO()) { const d = new Date().getDay(); f.dia = String(d >= 1 && d <= 5 ? d : 1); f.diaFecha = hoyISO(); } // la hoja del día arranca cada día en el de hoy
  const cont = h('div'); const resumen = h('div', { class: 'small muted' }); const aviso = h('div');
  const ctxDocs = { editor, recargar };
  const quienes = (r) => (autDe.get(r.alumno_id) || []).map((a) => `${a.nombre}${a.parentesco ? ` (${a.parentesco})` : ''}${a.telefono ? ` ${a.telefono}` : ''}`);

  function pintar() {
    avisoF.actualizar();
    if (vista === 'pagos') { pintarPagos(); return; }
    if (vista === 'agenda') { pintarAgenda(); return; }
    const q = normalizar(f.q);
    let filas = recs.filter((r) => (f.archivadas ? !r.activa : r.activa) && (!f.servicio || r.servicio === f.servicio) && (!f.centro || r.centro === f.centro) && (!q || normalizar(`${nombreAlumno(r.alumno)} ${r.centro || ''} ${quienes(r).join(' ')}`).includes(q)));
    if (f.falta) filas = filas.filter(faltaDoc);
    if (vista === 'dia') filas = filas.filter((r) => (r.dias || []).includes(Number(f.dia))).sort((a, b) => (a.hora_recogida || '99').localeCompare(b.hora_recogida || '99') || (a.centro || '').localeCompare(b.centro || '') || nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno)));
    else filas = filas.sort((a, b) => nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno), 'es'));
    const sinFirma = recs.filter((r) => r.activa && !r.autorizacion_firmada).length; const sinAut = recs.filter((r) => r.activa && !r.sale_solo && !(autDe.get(r.alumno_id) || []).length).length;
    const sinDocs = recs.filter((r) => r.activa && faltaDoc(r)).length;
    clear(aviso, sinDocs ? h('div', { class: 'banner warn' }, h('strong', {}, `⚠ ${sinDocs} alumno${sinDocs === 1 ? '' : 's'} sin la documentación obligatoria`), ' (autorización y copia del DNI de los padres). ', h('button', { class: 'btn small', type: 'button', onclick: () => { f.falta = !f.falta; pintar(); } }, f.falta ? 'Ver todos' : 'Ver solo los que faltan')) : null);
    resumen.textContent = `${filas.length} ${vista === 'dia' ? `recogidas el ${DIAS[Number(f.dia)].toLowerCase()}` : 'servicios'} · ${sinFirma} sin autorización firmada · ${sinAut} sin personas autorizadas`;
    const cols = [
      ...(vista === 'dia' ? [{ t: 'Hora', v: (r) => hhmm(r.hora_recogida) }] : [{ t: 'Días', v: (r) => diasTxt(r.dias) }, { t: 'Hora', v: (r) => hhmm(r.hora_recogida) }]),
      { t: 'Alumno', v: (r) => h('strong', {}, nombreAlumno(r.alumno)) }, { t: 'Servicio', v: (r) => servicioTxt(r.servicio) }, { t: 'Centro', v: (r) => r.centro || '' },
      { t: 'Recoge', v: (r) => (r.sale_solo ? pill('sale solo', 'warn') : quienes(r).join(' · ') || h('span', { class: 'muted' }, 'sin autorizados')) },
      { t: 'Alergias', s: (r) => r.alumno?.intolerancias || '', v: (r) => r.alumno?.intolerancias || '' },
      { t: 'Notas', s: (r) => r.observaciones || '', v: (r) => r.observaciones || '' },
      { t: 'Firma', v: (r) => (r.autorizacion_firmada ? pill('firmada', 'ok') : pill('falta', 'bad')) },
      { t: 'Documentos', s: (r) => (faltaDoc(r) ? 'falta' : 'completos'), v: (r) => h('span', { class: 'ac-fila', style: 'gap:6px;flex-wrap:nowrap;white-space:nowrap' }, DOCS.map((d) => iconoDoc(r, d, { ...ctxDocs, compacto: true }))) },
    ];
    clear(cont, tabla(cols, filas.slice(0, 3000), { onClick: (r) => abrir(r, { alumnos, autDe, centros, curso, ctx, recargar }), vacio: recs.length ? 'No hay recogidas con este filtro.' : 'Todavía no hay recogidas. Usa «Importar del Excel» o «+ Nueva recogida».' }));
  }
  const seg = h('div', { class: 'segmented', role: 'tablist' }, [['dia', 'Hoja del día'], ['todas', 'Todas'], ['agenda', 'Agenda'], ['pagos', 'Pagos']].map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(vista === k), onclick: () => { vista = k; guardarV('recogidas.vista', k); seg.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === l))); selDia.hidden = k !== 'dia'; chkArch.hidden = k === 'pagos' || k === 'agenda'; selServ.hidden = selCentro.hidden = k === 'pagos'; pintar(); } }, l)));
  // ---- agenda semanal / mensual (solo niño y curso), con los mismos filtros de servicio y centro ----
  let pintandoAgenda = 0;
  async function pintarAgenda() {
    const q = normalizar(f.q); const marca = ++pintandoAgenda;
    resumen.textContent = ''; clear(aviso);
    const filas = recs.filter((r) => r.activa && (!f.servicio || r.servicio === f.servicio) && (!f.centro || r.centro === f.centro) && (!q || normalizar(`${nombreAlumno(r.alumno)} ${r.centro || ''} ${quienes(r).join(' ')}`).includes(q)));
    const caja = vistaAgenda({ clave: 'recogidas', recs: filas, nombre: nombreAlumno, clase: (r) => claseAlumno(r.observaciones, r.alumno, curso.nombre).texto, abrir: (r) => abrir(r, { alumnos, autDe, centros, curso, ctx, recargar }) });
    if (marca === pintandoAgenda && vista === 'agenda') clear(cont, caja);
  }
  // ---- pagos de recogidas, como la hoja RECOGIDAS del Excel: una fila por alumno, una casilla por mes (sept-jun), cada pago = 10 € en efectivo ----
  function pintarPagos() {
    avisoF.actualizar(); clear(aviso); resumen.textContent = '';
    const q = normalizar(f.pq);
    const y1 = Number(String(curso.nombre).slice(0, 4));
    const fechaMes = (m) => { const i = MES_NAT.indexOf(m); return `${i + 1 >= 9 ? y1 : y1 + 1}-${String(i + 1).padStart(2, '0')}-01`; };
    const filas = recs.filter((r) => (r.activa || pagos.some((p) => p.recogida_id === r.id)) && (!q || normalizar(nombreAlumno(r.alumno)).includes(q))).sort((a, b) => nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno), 'es'));
    const pagoDe = (r, m) => pagos.find((p) => p.recogida_id === r.id && p.mes === m);
    const visibles = new Set(filas.map((r) => r.id));
    const enVista = pagos.filter((p) => visibles.has(p.recogida_id));
    const suma = (l) => l.reduce((t, p) => t + Number(p.importe), 0);
    const kpi = (t, v, sub) => h('div', { class: 'card kpi' }, h('div', { class: 'label' }, t), h('div', { class: 'value' }, v), sub ? h('div', { class: 'small muted' }, sub) : null);
    async function alternar(r, m, marcado, caja) {
      caja.disabled = true;
      try {
        if (marcado) { const nuevo = await api.ins('ac_recogidas_pagos', { recogida_id: r.id, alumno_id: r.alumno_id, curso_id: curso.id, mes: m, fecha: fechaMes(m), importe: PRECIO, metodo: 'efectivo' }); pagos.push({ ...nuevo, alumno: r.alumno }); }
        else { const pg = pagoDe(r, m); if (pg) { await api.del('ac_recogidas_pagos', pg.id); pagos.splice(pagos.indexOf(pg), 1); } }
        ctx.limpiarCache?.(); pintarPagos();
      } catch (ex) { caja.checked = !marcado; caja.disabled = false; toast('No se ha guardado: ' + ex.message, 'error'); }
    }
    const caja = (r, m) => { const pg = pagoDe(r, m); const c = h('input', { type: 'checkbox', checked: !!pg, disabled: !editor, title: `${nombreAlumno(r.alumno)} · ${m}`, 'aria-label': `${nombreAlumno(r.alumno)} ${m}` }); c.addEventListener('change', () => alternar(r, m, c.checked, c)); return c; };
    const filtros = h('div', { class: 'filters filters-3' }, h('input', { type: 'search', placeholder: 'Buscar alumno…', value: f.pq, oninput: (e) => { f.pq = e.target.value; pintarPagos(); } }),
      h('span', { class: 'small muted' }, 'Marca el mes cobrado: cada pago son 10 € en efectivo. El total de cada mes se escribe solo en Pagos (fila 0.7 Recogidas) y de ahí pasa a Ingresos.'), h('span'));
    const th = (t, num) => h('th', { class: num ? 'num' : '' }, t);
    const tabla2 = filas.length ? h('div', { class: 'table-wrap card-tabla' }, h('table', { class: 'data ac-compacta' },
      h('thead', {}, h('tr', {}, th('#'), th('Alumno'), th('Centro'), ...MES_CURSO.map((m) => th(m.slice(0, 3).toUpperCase())), th('Total', true))),
      h('tbody', {}, filas.map((r, i) => { const mios = pagos.filter((p) => p.recogida_id === r.id); return h('tr', {}, h('td', { class: 'muted' }, String(i + 1)), h('td', {}, h('strong', {}, nombreAlumno(r.alumno))), h('td', { class: 'muted' }, r.centro || ''), ...MES_CURSO.map((m) => h('td', { style: 'text-align:center' }, caja(r, m))), h('td', { class: 'num' }, fmtEUR2(suma(mios)))); })),
      h('tfoot', {}, h('tr', {}, h('th', { colspan: 3 }, 'Pagos'), ...MES_CURSO.map((m) => h('th', { style: 'text-align:center' }, String(enVista.filter((p) => p.mes === m).length))), h('th', { class: 'num' }, String(enVista.length))),
        h('tr', {}, h('th', { colspan: 3 }, 'Total €'), ...MES_CURSO.map((m) => h('th', { class: 'num' }, fmtEUR2(suma(enVista.filter((p) => p.mes === m))))), h('th', { class: 'num' }, fmtEUR2(suma(enVista)))))))
      : h('div', { class: 'card empty' }, 'No hay alumnos con recogida activa.');
    clear(cont, filtros,
      h('div', { class: 'kpi-row kpi-2' }, kpi('Pagos', String(enVista.length), 'Cada pago: 10 € en efectivo'), kpi('Total cobrado', fmtEUR2(suma(enVista)), 'Va a Pagos → 0.7 Recogidas')), tabla2);
  }
  const selDia = sel(DIAS.slice(1, 6).map((n, i) => [String(i + 1), n]), f.dia, { onchange: (e) => { f.dia = e.target.value; pintar(); } }); selDia.hidden = vista !== 'dia';
  const chkArch = h('label', { class: 'small ac-cum-adultos', style: 'margin-left:8px', title: 'Recogidas archivadas: no salen en las hojas ni en la agenda' }, h('input', { type: 'checkbox', checked: !!f.archivadas, onchange: (e) => { f.archivadas = e.target.checked; pintar(); } }), ' Archivadas');
  chkArch.hidden = vista === 'pagos' || vista === 'agenda';
  const selServ = sel([['', 'Todos los servicios'], ...SERVICIOS], f.servicio, { onchange: (e) => { f.servicio = e.target.value; pintar(); } });
  const selCentro = sel([['', 'Todos los centros'], ...centros], f.centro, { onchange: (e) => { f.centro = e.target.value; pintar(); } });
  selServ.hidden = selCentro.hidden = vista === 'pagos';
  vincular(f, 'servicio', selServ); vincular(f, 'centro', selCentro); vincular(f, 'dia', selDia);
  if (f.centro && !centros.includes(f.centro)) f.centro = '';
  const avisoF = crearAviso({
    obtener: () => (vista === 'pagos' ? [['Búsqueda', busqueda(f.pq)], ['Mes', f.pmes]] : [['Búsqueda', busqueda(f.q)], ['Servicio', f.servicio ? servicioTxt(f.servicio) : ''], ['Centro', f.centro]]),
    limpiar: () => { f.q = ''; f.servicio = ''; f.centro = ''; f.pq = ''; f.pmes = ''; pintar(); },
  });
  seg.addEventListener('click', () => avisoF.actualizar());
  clear(view, cabecera(`Autorizaciones · Recogidas · ${curso.nombre}`, `Quién recoge a cada niño, de dónde y a qué hora${fuera ? ` · ${fuera} extraescolares de colegios donde no recogemos están solo en Extraescolares` : ''}`,
    h('a', { class: 'btn small', href: '#/ac_recogidas_importar' }, 'Importar del Excel'), botonPlantillas('recogidas', editor), h('button', { class: 'btn small', type: 'button', onclick: () => window.print() }, '🖨 Imprimir'),
    h('button', { class: 'btn small', type: 'button', title: 'Autorización y DNI de todos los alumnos que se ven con los filtros, juntos en un solo PDF', onclick: () => {
      const q = normalizar(f.q);
      const filas = recs.filter((r) => r.activa && (!f.servicio || r.servicio === f.servicio) && (!f.centro || r.centro === f.centro) && (!q || normalizar(`${nombreAlumno(r.alumno)} ${r.centro || ''} ${quienes(r).join(' ')}`).includes(q)) && DOCS.some(([c]) => r[c]));
      imprimirDocsRecogidas(filas);
    } }, '🖨 Autorizaciones y DNIs'),
    editor ? botonTraspaso(() => ({ tabla: 'ac_recogidas', filas: recs.filter((x) => x.activa), curso, ctx, recargar })) : null,
    editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrir(null, { alumnos, autDe, centros, curso, ctx, recargar }) }, '+ Nueva recogida') : null),
    h('div', { class: 'filters filters-4' }, vincular(f, 'q', h('input', { type: 'search', placeholder: 'Buscar alumno, centro o persona…', oninput: (e) => { f.q = e.target.value; pintar(); } })),
      h('div', {}, seg, selDia, chkArch), selServ, selCentro), avisoF, aviso, resumen, cont);
  pintar();
}

async function abrir(r, { alumnos, autDe, centros, curso, ctx, recargar, nuevo = null }) {
  const editor = ctx.edita('ac_recogidas');
  const d = drawer({ titulo: r ? `Recogida · ${nombreAlumno(r.alumno)}` : 'Nueva recogida', ancho: 640 });
  if (r) d.cuerpo.append(botonFichaAlumno(r.alumno_id, alumnos, ctx));
  const dl = h('datalist', { id: 'dl-centros' }, centros.map((c) => h('option', { value: c })));
  const checks = [1, 2, 3, 4, 5].map((n) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: (r?.dias || []).includes(n), disabled: !editor }), ` ${DIAS_CORTO[n]}`));
  const F = { al: buscadorAlumno(alumnos, { valorId: r?.alumno?.id }), servicio: sel(SERVICIOS, r?.servicio || nuevo?.servicio || 'tarde'), centro: txt(r?.centro ?? nuevo?.centro, { list: 'dl-centros', placeholder: 'Colegio o escuela de origen' }), hora: h('input', { type: 'time', value: hhmm(r?.hora_recogida) }),
    solo: h('input', { type: 'checkbox', checked: !!r?.sale_solo }), firmada: h('input', { type: 'checkbox', checked: !!r?.autorizacion_firmada }), fautor: fecha(r?.fecha_autorizacion), obs: area(r?.observaciones) };
  d.cuerpo.append(dl, h('div', { class: 'form-section' }, campo('Alumno', F.al, { full: true, req: true }), campo('Servicio', F.servicio), campo('Centro de origen', F.centro), campo('Hora de recogida', F.hora),
    campo('Días', h('div', { class: 'ac-fila' }, checks)), h('label', { class: 'check' }, F.solo, ' Puede salir solo al terminar (autorización de salida sin acompañante)'),
    h('label', { class: 'check' }, F.firmada, ' Autorización firmada'), campo('Fecha de la autorización', F.fautor), campo('Observaciones', F.obs, { full: true })));

  // documentación obligatoria de los padres (aviso si falta)
  if (r) {
    const bloque = h('div');
    const pintarDocs = () => { clear(bloque, faltaDoc(r) ? h('div', { class: 'banner warn' }, `⚠ Falta: ${DOCS.filter(([c]) => !r[c]).map((d) => d[2]).join(' y ')}. Es obligatorio.`) : null,
      h('div', { class: 'ac-fila' }, DOCS.map((d) => h('span', {}, h('strong', {}, d[2] + ': '), iconoDoc(r, d, { editor, recargar: () => { d_cerrar(); recargar(); } }))),
        DOCS.some(([c]) => r[c]) ? h('button', { class: 'btn small', type: 'button', title: 'La autorización y el DNI juntos en un solo PDF', onclick: () => imprimirDocsRecogidas([r], `recogida-${nombreAlumno(r.alumno)}.pdf`) }, '🖨 Imprimir autorización y DNI') : null,
        h('button', { class: 'btn small', type: 'button', title: 'La autorización en blanco ya rellena con los datos del alumno y de su recogida, para que la firmen', onclick: async () => {
          const pd = await import('./plantillas_doc.js'); const al = alumnos.find((x) => x.id === r.alumno_id) || r.alumno;
          const [p] = await pd.plantillasPara({ ambitos: [r.servicio === 'extraescolar' ? 'extraescolares' : 'recogidas'], centroId: al?.centro_id, colegio: r.centro });
          if (!p) { toast('No hay documento base rellenable para esta recogida (📄 Documentos base).', 'error'); return; }
          pd.imprimirPlantilla(p, [{ alumno: al, rec: r, curso }]);
        } }, '🖨 Autorización rellena'))); };
    const d_cerrar = () => d.cerrar();
    pintarDocs(); d.cuerpo.append(h('div', { class: 'form-section' }, h('h3', {}, 'Documentación de los padres'), h('div', { class: 'full' }, bloque)));
  }

  // personas autorizadas (solo se pueden gestionar con la recogida ya guardada)
  const caja = h('div'); let auts = []; let priv = new Map();
  async function cargarAuts(alumnoId) {
    auts = (await api.autorizados()).filter((a) => a.alumno_id === alumnoId);
    priv = new Map((await api.autorizadosPriv(auts.map((a) => a.id))).map((p) => [p.autorizado_id, p.dni]));
    pintarAuts(alumnoId);
  }
  function pintarAuts(alumnoId) {
    clear(caja, auts.map((a) => h('div', { class: 'ac-fila' }, h('strong', {}, a.nombre), h('span', { class: 'muted small' }, [a.parentesco, a.telefono, editor && priv.get(a.id)].filter(Boolean).join(' · ')),
      editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { try { await api.del('ac_autorizados', a.id); await cargarAuts(alumnoId); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : null)), auts.length ? null : h('div', { class: 'muted small' }, 'Sin personas autorizadas.'));
  }
  if (r) {
    await cargarAuts(r.alumno_id);
    const n = { nombre: txt('', { placeholder: 'Nombre y apellidos' }), par: txt('', { placeholder: 'Parentesco' }), tel: txt('', { placeholder: 'Teléfono' }), dni: txt('', { placeholder: 'DNI' }) };
    const add = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      if (!n.nombre.value.trim()) { toast('Escribe el nombre de la persona.', 'error'); return; }
      try { const a = await api.ins('ac_autorizados', { alumno_id: r.alumno_id, nombre: n.nombre.value.trim(), parentesco: n.par.value.trim() || null, telefono: n.tel.value.trim() || null, orden: auts.length });
        if (n.dni.value.trim()) await api.ins('ac_autorizados_priv', { autorizado_id: a.id, dni: n.dni.value.trim() });
        Object.values(n).forEach((i) => { i.value = ''; }); await cargarAuts(r.alumno_id); } catch (ex) { toast(ex.message, 'error'); } } }, 'Añadir');
    d.cuerpo.append(h('div', { class: 'form-section' }, h('h3', {}, 'Personas autorizadas a recoger'), h('div', { class: 'full' }, caja, editor ? h('div', { class: 'ac-fila' }, n.nombre, n.par, n.tel, n.dni, add) : null)));
  } else d.cuerpo.append(h('div', { class: 'small muted' }, 'Guarda la recogida y después añade las personas autorizadas a recoger.'));

  const guardar = guardarBoton('Guardar', async () => {
    const al = F.al.getAlumno() || (r ? alumnos.find((x) => x.id === r.alumno_id) : null);
    if (!al) { toast('Elige un alumno de la lista.', 'error'); return; }
    const fila = { alumno_id: al.id, curso_id: curso.id, servicio: F.servicio.value, centro: F.centro.value.trim() || null, dias: checks.map((c, i) => (c.querySelector('input').checked ? i + 1 : 0)).filter(Boolean), hora_recogida: F.hora.value || null,
      sale_solo: F.solo.checked, autorizacion_firmada: F.firmada.checked, fecha_autorizacion: F.fautor.value || null, observaciones: F.obs.value.trim() || null };
    try { if (r) await api.upd('ac_recogidas', r.id, fila); else { const n = await api.ins('ac_recogidas', fila); crearCarpetaAlumno('ac_recogidas', n); } toast('Recogida guardada'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  });
  guardar.disabled = !editor;
  const quitarDef = async () => { if (await confirmar({ titulo: 'Eliminar definitivamente', texto: `${nombreAlumno(r.alumno)}: se borran también sus pagos de recogida y el total de cada mes en Pagos (0.7 Recogidas) se recalcula. No se puede deshacer. Para conservar el historial, mejor déjala archivada.`, ok: 'Eliminar', peligro: true })) { try { await api.del('ac_recogidas', r.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } };
  const cambiarActiva = async (activa) => { try { await api.upd('ac_recogidas', r.id, { activa }); toast(activa ? 'Recogida reactivada' : 'Recogida archivada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
  const borrar = r && editor ? (r.activa
    ? h('button', { class: 'btn', type: 'button', title: 'Deja de salir en las hojas y en la agenda; se conservan sus pagos y se puede reactivar', onclick: async () => { if (await confirmar({ titulo: 'Archivar recogida', texto: `${nombreAlumno(r.alumno)} dejará de salir en la hoja del día y en la agenda. Sus pagos se conservan y puedes reactivarla cuando quieras.`, ok: 'Archivar' })) await cambiarActiva(false); } }, 'Archivar')
    : h('span', { class: 'ac-fila' }, h('button', { class: 'btn', type: 'button', onclick: () => cambiarActiva(true) }, 'Reactivar'), h('button', { class: 'btn danger', type: 'button', onclick: quitarDef }, 'Eliminar definitivamente'))) : h('span');
  d.pie.append(borrar, r && editor ? h('button', { class: 'btn', type: 'button', onclick: () => { d.cerrar(); abrirTraspaso({ tabla: 'ac_recogidas', filas: [r], curso, ctx, recargar }); } }, '⇄ Pasar a otro curso') : h('span'),
    r && editor && esRecogida(r) ? h('button', { class: 'btn', type: 'button', title: 'Crea (o encuentra) la carpeta «ID - Nombre - Level X» en OneDrive', onclick: () => crearCarpetaAlumno('ac_recogidas', r) }, '📁 Carpeta OneDrive') : h('span'), guardar);
}

// ---- Extraescolares y Salida menores: pantallas propias del módulo Autorizaciones ----
export async function renderExtraescolares(view, ctx) {
  clear(view, cargando());
  const curso = ctx.cursoActual(); const editor = ctx.edita('ac_recogidas');
  const [recs, alumnos, auts] = await Promise.all([api.recogidas(curso.id), api.alumnos(), api.autorizados()]);
  const autDe = new Map(); for (const a of auts) (autDe.get(a.alumno_id) || autDe.set(a.alumno_id, []).get(a.alumno_id)).push(a);
  const centros = [...new Set(recs.map((r) => r.centro).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const q = { v: '' };
  const cont = h('div');
  const ctxDocs = { editor, recargar: () => refrescar() };
  const pintar = async () => {
    const caja = await vistaExtraescolares({ recs, curso, editor, docs: (r) => h('span', { class: 'ac-fila', style: 'gap:6px;flex-wrap:nowrap;white-space:nowrap' }, DOCS.map((d) => iconoDoc(r, d, { ...ctxDocs, compacto: true }))), abrir: (r, nuevo) => abrir(r, { alumnos, autDe, centros, curso, ctx, recargar: () => refrescar(), nuevo }),
      filtro: (r) => !normalizar(q.v) || normalizar(`${nombreAlumno(r.alumno)} ${r.centro || ''}`).includes(normalizar(q.v)) });
    clear(cont, caja);
  };
  clear(view, cabecera(`Autorizaciones · Extraescolares · ${curso.nombre}`, 'Cuadrante de alumnos por centro, con su curso del colegio', botonPlantillas('extraescolares', editor)),
    h('div', { class: 'filters' }, h('input', { type: 'search', placeholder: 'Buscar alumno o centro…', oninput: (e) => { q.v = e.target.value; pintar(); } })), cont);
  await pintar();
}
export async function renderSalidas(view, ctx) {
  clear(view, cargando());
  const curso = ctx.cursoActual(); const editor = ctx.edita('ac_recogidas');
  const alumnos = await api.alumnos();
  const caja = await vistaSalidas({ curso, editor, alumnos, ctx });
  clear(view, cabecera(`Autorizaciones · Salida menores · ${curso.nombre}`, 'Autorizaciones de salida de los menores a los que no vienen a buscar sus padres', botonPlantillas('salidas', editor)), caja);
}

// ---------------------------- importación con mapeo de columnas ----------------------------
const claveNombre = (s) => normalizar(String(s ?? '')).split(/\s+/).filter(Boolean).sort().join(' ');
const t = (v) => (v === null || v === undefined ? '' : String(v).trim());
const CAMPOS = [
  ['alumno', 'Alumno (nombre completo)', /^(nombre )?(y )?(apellidos? )?(del )?(alumn|nino|niño|nombre)|alumno|^nombre$/],
  ['ape', 'Apellidos del alumno (si van aparte)', /apellid/], ['nom', 'Nombre del alumno (si va aparte)', /^nombre alumn|^nom$/],
  ['servicio', 'Servicio (tarde / extraescolar)', /servicio|tipo|actividad/], ['centro', 'Centro / colegio de origen', /centro|colegio|escuela|cole\b/],
  ['dias', 'Días', /dias|dia\b|horario/], ['hora', 'Hora de recogida', /hora/], ['solo', 'Sale solo (sí/no)', /solo|sin acompan|autoriza.*salida|salida/],
  ['firma', 'Autorización firmada (sí/no)', /firma|autorizacion|autorizacion/], ['obs', 'Observaciones', /observ|coment|notas?|alerg|intoler/],
  ['a1', 'Persona autorizada 1', /autoriz.*1|recoge 1|persona 1|adulto 1|^recoge|^recogida|adulto|persona/], ['a2', 'Persona autorizada 2', /autoriz.*2|recoge 2|persona 2|adulto 2/],
  ['a3', 'Persona autorizada 3', /autoriz.*3|recoge 3|persona 3|adulto 3/], ['a4', 'Persona autorizada 4', /autoriz.*4|recoge 4|persona 4|adulto 4/],
];
export function parseDias(v) {
  const s = normalizar(t(v)); if (!s) return [];
  const out = new Set();
  const pal = [['lunes', 1], ['martes', 2], ['miercoles', 3], ['jueves', 4], ['viernes', 5]];
  for (const [p, n] of pal) if (s.includes(p) || s.includes(p.slice(0, 3) + '.')) out.add(n);
  if (!out.size && /^[lmxjv\s,\-/y&+]+$/.test(s)) for (const c of s) { const n = { l: 1, m: 2, x: 3, j: 4, v: 5 }[c]; if (n) out.add(n); }
  if (/todos|lunes a viernes|l-v|l a v/.test(s)) [1, 2, 3, 4, 5].forEach((n) => out.add(n));
  return [...out].sort();
}
export function parseHora(v) {
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, '0')}:${String(v.getUTCMinutes()).padStart(2, '0')}`;
  if (typeof v === 'number' && v > 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  const m = t(v).match(/(\d{1,2})[:.hH](\d{2})?/); return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : null;
}
export function parseAutorizado(v) {
  const s = t(v); if (!s) return null;
  const tel = (s.match(/(?:\+?34)?\s?([6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{3})/) || [])[1]?.replace(/\D/g, '') || null;
  const par = (s.match(/\(([^)]+)\)/) || [])[1]?.trim() || null;
  const nombre = s.replace(/\([^)]*\)/g, '').replace(/(?:\+?34)?\s?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}/, '').replace(/\s+/g, ' ').replace(/[-–,;:\s]+$/, '').trim();
  return nombre ? { nombre, parentesco: par, telefono: tel } : null;
}

export async function renderImportarRecogidas(view, ctx) {
  const editor = ctx.edita('ac_recogidas'); const salida = h('div');
  const input = h('input', { type: 'file', accept: '.xlsx,.xls', disabled: !editor, 'aria-label': 'Archivo Excel' });
  let libro = null;
  input.addEventListener('change', async () => {
    const file = input.files[0]; if (!file) return;
    clear(salida, cargando());
    try {
      const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      libro = { nombres: wb.SheetNames, filas: (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) };
      const pref = libro.nombres.find((n) => /recog/i.test(n)) || libro.nombres[0];
      await mapear(pref);
    } catch (ex) { clear(salida, h('div', { class: 'banner error' }, 'No se ha podido leer el archivo: ' + ex.message)); }
  });

  async function mapear(hoja) {
    const filas = libro.filas(hoja);
    let hi = filas.findIndex((r) => (r || []).filter((c) => t(c)).length >= 3); if (hi < 0) hi = 0;
    const cab = (filas[hi] || []).map((c) => t(c)); const datos = filas.slice(hi + 1).filter((r) => (r || []).some((c) => t(c)));
    const cabN = cab.map((c) => normalizar(c));
    const usados = new Set(); const auto = {};
    for (const [k, , re] of CAMPOS) { const i = cabN.findIndex((c, j) => c && !usados.has(j) && re.test(c)); if (i >= 0) { auto[k] = i; usados.add(i); } }
    // cabeceras típicas «Alumnos Apellidos» + «Nombre»: se usan como dos columnas y no como nombre completo
    const iApe = cabN.findIndex((c) => /apellid/.test(c) && !/respons|adult|madre|padre|tutor/.test(c)); const iNom = cabN.findIndex((c) => /^nombre$|^nombre alumn|^nom$/.test(c));
    if (iApe >= 0 && iNom >= 0 && iApe !== iNom && !/nombre y|nombre completo/.test(cabN[auto.alumno] || '')) { auto.ape = iApe; auto.nom = iNom; delete auto.alumno; }
    const selects = {};
    const opciones = [['', '— no importar —'], ...cab.map((c, i) => [String(i), c || `(columna ${i + 1})`])];
    const mapaUI = h('div', { class: 'form-section' }, CAMPOS.map(([k, label]) => { selects[k] = sel(opciones, auto[k] !== undefined ? String(auto[k]) : '', { onchange: () => previa() }); return campo(label, selects[k]); }));
    const prev = h('div');
    const hojaSel = sel(libro.nombres, hoja, { onchange: (e) => mapear(e.target.value) });
    clear(salida, h('div', { class: 'card' }, h('div', { class: 'ac-fila' }, h('strong', {}, 'Hoja:'), hojaSel, h('span', { class: 'muted small' }, `${datos.length} filas, cabecera en la fila ${hi + 1}`)),
      h('p', { class: 'small muted' }, 'Revisa que cada campo apunte a la columna correcta (se han detectado por el nombre de la cabecera). Solo hace falta el alumno.'), mapaUI), prev);

    async function previa() {
      const col = (k) => (selects[k].value === '' ? -1 : Number(selects[k].value));
      const get = (r, k) => (col(k) < 0 ? null : r[col(k)]);
      const [alumnos, previas, curso] = [await api.alumnos(), await api.recogidas(ctx.cursoActual().id), ctx.cursoActual()];
      const porNombre = new Map(); const dup = new Set();
      for (const a of alumnos) { const k = claveNombre(`${a.nombre} ${a.apellidos}`); if (porNombre.has(k)) dup.add(k); porNombre.set(k, a); }
      const ya = new Set(previas.map((p) => `${p.alumno_id}|${p.servicio}`));
      const lista = []; const sin = [];
      for (const r of datos) {
        const nombreAl = ['nom', 'ape', 'alumno'].map((k) => t(get(r, k))).filter(Boolean).join(' ');
        if (!nombreAl) continue;
        const k = claveNombre(nombreAl); const a = !dup.has(k) ? porNombre.get(k) : null;
        if (!a) { sin.push(nombreAl); continue; }
        const sv = normalizar(t(get(r, 'servicio')));
        const rec = { alumno_id: a.id, curso_id: curso.id, servicio: /extra/.test(sv) ? 'extraescolar' : /tarde|cole/.test(sv) || !sv ? 'tarde' : 'otro', centro: t(get(r, 'centro')) || null, dias: parseDias(get(r, 'dias')), hora_recogida: parseHora(get(r, 'hora')),
          sale_solo: col('solo') >= 0 && esVerdad(t(get(r, 'solo'))) || /^(si|sí)\b/.test(normalizar(t(get(r, 'solo')))), autorizacion_firmada: col('firma') >= 0 && (esVerdad(t(get(r, 'firma'))) || /^(si|sí|ok|firmad)/.test(normalizar(t(get(r, 'firma'))))), observaciones: t(get(r, 'obs')) || null };
        const autor = ['a1', 'a2', 'a3', 'a4'].flatMap((x) => t(get(r, x)).split(/[;\n/]+/)).map(parseAutorizado).filter(Boolean);
        lista.push({ rec, autor, nombreAl });
      }
      const nuevos = lista.filter((x) => !ya.has(`${x.rec.alumno_id}|${x.rec.servicio}`));
      clear(prev, h('div', { class: 'card' }, h('p', {}, h('strong', {}, `${nuevos.length} recogidas nuevas`), ` de ${lista.length} enlazadas con un alumno (${lista.length - nuevos.length} ya existían). `, h('strong', {}, `${sin.length}`), ' filas sin alumno en la base de datos.'),
        tabla([{ t: 'Alumno', v: (x) => x.nombreAl }, { t: 'Servicio', v: (x) => servicioTxt(x.rec.servicio) }, { t: 'Centro', v: (x) => x.rec.centro || '' }, { t: 'Días', v: (x) => diasTxt(x.rec.dias) }, { t: 'Hora', v: (x) => x.rec.hora_recogida || '' }, { t: 'Autorizados', v: (x) => x.autor.map((a) => a.nombre).join(', ') }], nuevos.slice(0, 6)),
        sin.length ? h('details', {}, h('summary', {}, 'Ver los nombres sin enlazar'), h('ul', {}, [...new Set(sin)].slice(0, 60).map((s) => h('li', {}, s)))) : null,
        nuevos.length ? guardarBoton(`Importar ${nuevos.length} recogidas`, async () => {
          try {
            const creadas = await api.insMany('ac_recogidas', nuevos.map((x) => x.rec));
            const porAlumno = new Map(creadas.map((c) => [c.alumno_id, c]));
            const existentes = (await api.autorizados()).map((a) => `${a.alumno_id}|${normalizar(a.nombre)}`); const claves = new Set(existentes);
            const filasAut = []; for (const x of nuevos) x.autor.forEach((a, i) => { const k = `${x.rec.alumno_id}|${normalizar(a.nombre)}`; if (!claves.has(k)) { claves.add(k); filasAut.push({ alumno_id: x.rec.alumno_id, nombre: a.nombre, parentesco: a.parentesco, telefono: a.telefono, orden: i }); } });
            if (filasAut.length) await api.insMany('ac_autorizados', filasAut);
            toast(`${creadas.length} recogidas y ${filasAut.length} personas autorizadas importadas.`); location.hash = '#/ac_recogidas';
          } catch (ex) { toast('Error al importar: ' + ex.message, 'error'); }
        }) : null));
    }
    await previa();
  }

  clear(view, cabecera('Importar recogidas', 'Carga la hoja RECOGIDAS del Excel «Control Alumnos»', h('a', { class: 'btn small', href: '#/ac_recogidas' }, '← Volver a Recogidas')),
    h('div', { class: 'banner' }, h('strong', {}, 'Importa antes los alumnos. '), 'Cada fila se enlaza con el alumno por su nombre (el orden de nombre y apellidos da igual). Los nombres que no coincidan se muestran para que los corrijas y vuelvas a importar.'),
    editor ? null : h('div', { class: 'banner warn' }, 'Tu rol no permite importar.'),
    h('div', { class: 'card' }, h('p', { class: 'small' }, 'Elige el Excel de Control Alumnos (Drive → Archivo → Descargar → Microsoft Excel) o un Excel solo con la hoja RECOGIDAS. Después puedes ajustar qué columna es cada campo. Reimportar no duplica.'), input), salida);
}
