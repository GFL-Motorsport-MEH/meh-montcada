// Remesas: listado de domiciliaciones (como la hoja «Domiciliaciones» del Excel Control Alumnos).
// Una línea por alumno que paga por domiciliación, con su remesa (Sabadell 1–21 de hasta 20 cobros, BBVA con nombre), el importe
// de su cuota (resaltado si cambió entre el día 5 y el 25 del mes), el comentario y la referencia de mandato.
// Tres vistas: Remesas (lo ya procesado), Pendientes (alumnos nuevos o que pasan a domiciliación) y Archivados (ya no pagan por domiciliación).
// Arriba, el resumen de remesas y el botón «REMESAS ENVIADAS - mes X», que guarda lo enviado al banco para comparar cuando entren los pagos.
import { vista as vistaEstado, vincular, escuchar, crearAviso, busqueda } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtEUR2, fmtFecha, fmtFechaHora, hoyISO, normalizar, MESES, capitalizar, descargarCSV } from '../ui.js';
import * as api from './api.js';
import { cabecera, pill, sel, nombreAlumno } from './kit.js';
import { compararRemesaPagos } from './remesas_vs_pagos.js';
import { ordenGuardado, guardarOrden } from '../orden-compartido.js';
import * as om from '../orden-multi.js';

const esDomi = (m) => /domicil|sepa|recibo/i.test(m || '');
const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// el mes que se envía al banco es el siguiente al actual (en octubre se envían las de noviembre)
const mesSiguiente = () => NOMBRES_MES[(new Date().getMonth() + 1) % 12];
const BANCOS = [['SABADELL', 'Sabadell Montcada'], ['BBVA', 'BBVA']];
const nombreBanco = (b) => (b === 'BBVA' ? 'BBVA' : 'Sabadell');
const cmp2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const fmtDif = (d) => (Math.abs(d) < 0.005 ? '0,00 €' : `${d > 0 ? '+' : ''}${fmtEUR2(d)}`);


const fmtFH = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' }) : '');

// ventana emergente pequeña (se cierra con Esc, con la X o pulsando fuera)
function ventana(titulo, contenido, { ancho = 520 } = {}) {
  const cerrar = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') cerrar(); };
  const overlay = h('div', { class: 'overlay modal-center', onclick: (e) => { if (e.target === overlay) cerrar(); } },
    h('div', { class: 'dialog ac-rventana', role: 'dialog', 'aria-modal': 'true', style: `width:min(${ancho}px,100%)` },
      h('h3', { style: 'display:flex;justify-content:space-between;gap:8px;align-items:center' }, h('span', {}, titulo), h('button', { class: 'btn ghost small', type: 'button', onclick: cerrar, 'aria-label': 'Cerrar' }, '✕')),
      contenido));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  return { cerrar };
}

// tabla con títulos que ordenan (clic: A→Z, Z→A, sin orden); el último orden se recuerda
const ORD = new Map();
const cmpV = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' }));
function tablaOrd(clave, cols, items, filaFn, { pie = null, clase = '', vacio = 'Sin datos.' } = {}) {
  let est = ORD.get(clave);
  if (!est) { const g = ordenGuardado('remesas:' + clave); const porT = (t) => cols.findIndex((c) => c.t === t); const j = g?.t ? porT(g.t) : -1; est = { pila: g?.pila ? om.deGuardado(g.pila, porT) : (j >= 0 ? [{ k: j, dir: g.dir === -1 ? -1 : 1 }] : []) }; ORD.set(clave, est); }
  const tbody = h('tbody');
  const ths = cols.map((c, j) => {
    const th = h('th', { class: (c.num ? 'num ' : '') + (c.k ? 'sortable' : ''), title: c.k ? 'Clic para ordenar' : null }, c.t, ' ', h('span', { class: 'ac-orden' }));
    if (c.k) th.addEventListener('click', () => { // varias columnas: la última pulsada manda y las anteriores desempatan
      est.pila = om.pulsar(est.pila, j, 1, true);
      guardarOrden('remesas:' + clave, { t: est.pila.length ? cols[est.pila[0].k].t : null, dir: est.pila.length ? est.pila[0].dir : 1, pila: om.aGuardar(est.pila, (k) => cols[k].t) }); pinta();
    });
    return th;
  });
  function pinta() {
    let arr = items;
    if (est.pila.length) {
      const vacios = (v) => v === '' || v === null || v === undefined;
      arr = [...items].sort((x, y) => { for (const { k: j, dir } of est.pila) { const a = cols[j].k(x); const b = cols[j].k(y); if (vacios(a) || vacios(b)) { if (vacios(a) && vacios(b)) continue; return vacios(a) ? 1 : -1; } const r = cmpV(a, b); if (r) return r * dir; } return 0; }); // los vacíos siempre al final
    }
    ths.forEach((th, j) => { th.querySelector('.ac-orden').textContent = om.flecha(est.pila, j); });
    clear(tbody, arr.length ? arr.map(filaFn) : h('tr', {}, h('td', { colspan: cols.length, class: 'empty' }, vacio)));
  }
  pinta();
  return h('div', { class: 'table-wrap' }, h('table', { class: `data ${clase}` }, h('thead', {}, h('tr', {}, ths)), tbody, pie));
}

// leyenda flotante al pasar el ratón (o enfocar) sobre cualquier elemento con data-tip; no la recorta el scroll de las tablas
let tipEl = null;
let leyendasOn = false;
function activarLeyendas() {
  if (leyendasOn) return; leyendasOn = true;
  const ocultar = () => { if (tipEl) tipEl.style.display = 'none'; };
  const mostrar = (el) => {
    if (!tipEl) { tipEl = h('div', { class: 'ac-tip', role: 'tooltip' }); document.body.append(tipEl); }
    tipEl.textContent = el.dataset.tip; tipEl.style.display = 'block';
    const r = el.getBoundingClientRect(); const t = tipEl.getBoundingClientRect();
    tipEl.style.left = `${Math.max(6, Math.min(window.innerWidth - t.width - 6, r.left))}px`;
    tipEl.style.top = `${r.bottom + 6 + t.height > window.innerHeight ? Math.max(6, r.top - t.height - 6) : r.bottom + 6}px`;
  };
  document.addEventListener('mouseover', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) mostrar(el); else ocultar(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) mostrar(el); });
  document.addEventListener('focusout', ocultar); window.addEventListener('scroll', ocultar, true);
}

export async function renderRemesas(view, ctx) {
  clear(view, cargando());
  activarLeyendas();
  const curso = ctx.cursoActual();
  const editor = ctx.edita('ac_remesas') || ctx.edita('ac_pagos');
  const [lista0, doms0, alumnos, insc, cambios, envios0, notas0, cuotas0, camMes0, tiposPropios0] = await Promise.all([api.remesasLista(), api.domiciliaciones(), api.alumnos(), api.inscripciones(curso.id), api.cuotaCambios(curso.id), api.remesaEnvios(curso.id), api.domiNotas().catch(() => []), api.cuotas(curso.id).catch(() => []), api.remesaCambios(curso.id).catch(() => null), api.listas().then((l) => l.remesa_cambio_tipos || []).catch(() => [])]);
  const tiposPropios = [...tiposPropios0];
  let camMes = camMes0 ? [...camMes0] : null; // null = la tabla aún no existe (migración 0152): el apartado no se muestra
  let cuotasPagos = [...cuotas0];
  let lista = [...lista0]; let doms = [...doms0]; let envios = [...envios0]; const notas = [...notas0];
  // última remesa ya enviada del curso y sus líneas: las cuotas de la próxima remesa se comparan con ella
  const ultimoEnvio = () => [...envios].sort((a, b) => (b.enviado_el || '').localeCompare(a.enviado_el || ''))[0] || null;
  let lineasUltimo = []; let ultimoId = null;
  { const u = ultimoEnvio(); if (u) { ultimoId = u.id; try { lineasUltimo = [...await api.remesaEnvioLineas(u.id)]; } catch { lineasUltimo = []; } } }
  const alPor = new Map(alumnos.map((a) => [a.id, a]));
  const inscPor = new Map(insc.map((i) => [i.alumno_id, i]));
  const respIds = [...new Set(alumnos.filter((a) => a.responsable_id && (esDomi(a.metodo_pago) || doms.some((d) => d.alumno_id === a.id))).map((a) => a.responsable_id))];
  const priv = new Map();
  const privDomi = new Map(); // IBAN propio de cada domiciliación: manda sobre el del responsable (un responsable puede tener IBAN distintos según el alumno)
  // todas las tandas de IBAN a la vez (antes se pedían una tras otra: ~10 viajes seguidos); sin permiso, se ven vacíos
  const tandas = (ids) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  await Promise.all([
    ...tandas(respIds).map((t) => api.privados(t).then((rs) => { for (const p of rs) priv.set(p.responsable_id, p); }).catch(() => {})),
    ...tandas(doms.map((d) => d.id)).map((t) => api.privadosDomi(t).then((rs) => { for (const p of rs) privDomi.set(p.domiciliacion_id, p); }).catch(() => {})),
  ]);

  // cuotas cambiadas: importe de la próxima remesa (cuota actual del alumno) distinto del de la última remesa ya enviada
  const cambiosPor = new Map(); // alumno_id -> { anterior, nueva, mes }
  let mesUltimo = ''; let mesProximo = '';
  const recalcCambios = () => {
    cambiosPor.clear();
    const u = ultimoEnvio(); if (!u) return;
    if (u.id !== ultimoId) return; // líneas aún sin cargar (se recalcula al terminar la carga)
    mesUltimo = u.mes; mesProximo = MESES[(MESES.indexOf(u.mes) + 1) % 12];
    const ant = new Map(); for (const l of lineasUltimo) if (l.alumno_id) ant.set(l.alumno_id, cmp2((ant.get(l.alumno_id) || 0) + Number(l.importe || 0)));
    const nue = new Map();
    for (const x of main) { if (x.a.estado !== 'inscrito' || !x.rem || !cobraEn(x.rem, mesProximo)) continue; nue.set(x.a.id, cmp2((nue.get(x.a.id) || 0) + x.importe)); }
    for (const [id, v] of nue) if (ant.has(id) && Math.abs(ant.get(id) - v) > 0.004) cambiosPor.set(id, { anterior: ant.get(id), nueva: v, mes: mesProximo });
  };
  const notasPor = new Map();
  for (const n of notas) { if (!notasPor.has(n.alumno_id)) notasPor.set(n.alumno_id, []); notasPor.get(n.alumno_id).push(n); }
  const notasDe = (id) => notasPor.get(id) || [];

  const f = vistaEstado('remesas.f', { q: '', remesa: '', banco: '', soloCambios: false, soloAvisos: false, vista: 'main' }); // se recuerda al refrescar
  let mesCalc = f.mes && MESES.includes(f.mes) ? f.mes : mesSiguiente(); // mes de la remesa que se está viendo: su importe sale de Pagos
  if (!['main', 'pend', 'arch'].includes(f.vista)) f.vista = 'main';
  const envioOrden = () => [...envios].sort((a, b) => (b.enviado_el || '').localeCompare(a.enviado_el || ''));
  let lineasEnvioFull = []; // líneas del mes seleccionado cuando es un envío guardado

  const remPor = () => new Map(lista.map((r) => [r.id, r]));
  // main: líneas ya procesadas · pend: alumnos nuevos / que pasan a domiciliación · arch: archivados
  let main = []; let pend = []; let arch = [];
  const calc = () => {
    const rp = remPor();
    const imp = (a) => Number(inscPor.get(a.id)?.cuota_mensual || 0);
    // el importe de la remesa es lo que Pagos tiene como cuota del mes elegido (en remesas de varios meses, la suma del periodo); si Pagos aún no tiene esa cuota, la de la ficha
    const delPagos = (a, per) => {
      const i0 = MESES.indexOf(mesCalc); if (i0 < 0) return cmp2(imp(a) * per);
      const ms = Array.from({ length: per }, (_, n) => MESES[i0 + n]).filter(Boolean); // sin dar la vuelta: el curso acaba en agosto
      let tot = 0, n = 0;
      for (const c of cuotasPagos) if (c.alumno_id === a.id && c.concepto === 'mensualidad' && c.estado !== 'exento' && ms.includes(c.mes)) { tot += Number(c.importe || 0); n += 1; }
      return cmp2(tot + Math.max(0, per - n) * imp(a));
    };
    const mk = (d, a) => { const rem = d?.remesa_id ? rp.get(d.remesa_id) : null; const per = rem?.periodicidad || 1; return { dom: d, a, rem, cuota: imp(a), per, importe: delPagos(a, per) }; };
    const activos = doms.filter((d) => !d.archivado && alPor.has(d.alumno_id));
    const archivados = doms.filter((d) => d.archivado && alPor.has(d.alumno_id));
    const conRemesa = new Set(activos.filter((d) => d.remesa_id).map((d) => d.alumno_id));
    const pendSet = new Set(); pend = [];
    for (const a of alumnos) {
      if (a.estado !== 'inscrito' || !esDomi(a.metodo_pago) || conRemesa.has(a.id)) continue;
      const act = activos.find((d) => d.alumno_id === a.id);
      const prev = archivados.filter((d) => d.alumno_id === a.id).sort((x, y) => (y.archivado_el || '').localeCompare(x.archivado_el || ''))[0];
      const x = mk(act || prev || null, a);
      x.motivo = act ? 'Sin remesa' : prev ? 'Vuelve de archivados' : 'Nuevo / cambio a domiciliación';
      pend.push(x); pendSet.add(a.id);
    }
    main = activos.filter((d) => !(pendSet.has(d.alumno_id) && !d.remesa_id)).map((d) => mk(d, alPor.get(d.alumno_id)))
      .sort((x, y) => (x.rem ? x.rem.orden : 9999) - (y.rem ? y.rem.orden : 9999) || Number(x.a.num) - Number(y.a.num));
    arch = archivados.filter((d) => !pendSet.has(d.alumno_id)).map((d) => mk(d, alPor.get(d.alumno_id))).sort((x, y) => (y.dom.archivado_el || '').localeCompare(x.dom.archivado_el || ''));
    pend.sort((x, y) => Number(x.a.num) - Number(y.a.num));
    recalcCambios();
  };
  // una remesa bimensual/trimestral solo se cobra en su mes de inicio y cada 2/3 meses después
  const cobraEn = (r, mes) => {
    const per = r?.periodicidad || 1; if (per === 1 || !r.primer_mes) return true;
    const d = MESES.indexOf(mes) - MESES.indexOf(r.primer_mes); if (MESES.indexOf(mes) < 0 || MESES.indexOf(r.primer_mes) < 0) return true;
    return (((d % 12) + 12) % 12) % per === 0;
  };
  const cuentaRemesa = (r) => (cobraEn(r, mesSel.value) ? main.filter((x) => x.rem?.id === r.id && x.a.estado === 'inscrito') : []);
  const avisosDe = (x) => {
    const av = [];
    if (!x.dom?.remesa_id) av.push('Sin remesa');
    if (x.a.estado !== 'inscrito') av.push('Alumno no inscrito: revisar');
    else if (!esDomi(x.a.metodo_pago)) av.push(`Método de pago: ${x.a.metodo_pago || 'vacío'} → conviene archivar`);
    if (!ibanDe(x)) av.push('Sin IBAN: pulsa ✎ junto al IBAN para ponerlo');
    if (!x.importe) av.push('Sin cuota');
    return av;
  };
  const respTxt = (a) => (a.responsable && (a.responsable.apellidos || a.responsable.nombre) ? [a.responsable.apellidos, a.responsable.nombre].filter(Boolean).join(', ') : '');
  const ibanDe = (x) => privDomi.get(x.dom?.id)?.iban || priv.get(x.a.responsable_id)?.iban || '';

  const resumenEl = h('div'); const gestionEl = h('div'); const listaEl = h('div'); const statsEl = h('div', { class: 'count' }); const tabsEl = h('div', { class: 'ac-fila', style: 'gap:6px;margin:8px 0' });
  calc();

  // ---------- cambios / comentarios (ventana emergente) ----------
  function abrirNotas(a, { nuevo = false } = {}) {
    const cont = h('div', { class: 'ac-rnotas' });
    let editando = null;
    const pintaN = () => {
      const lst = notasDe(a.id);
      const ta = h('textarea', { rows: '2', placeholder: 'Nuevo cambio o comentario…', style: 'width:100%', disabled: !editor });
      const add = h('button', { class: 'btn primary small', type: 'button', disabled: !editor, onclick: async () => {
        const t = ta.value.trim(); if (!t) return;
        try { const n = await api.ins('ac_domiciliacion_notas', { alumno_id: a.id, texto: t }); notas.push(n); if (!notasPor.has(a.id)) notasPor.set(a.id, []); notasPor.get(a.id).push(n); pintaN(); pintarVista(); } catch (ex) { toast(ex.message, 'error'); }
      } }, 'Añadir');
      clear(cont,
        lst.length ? lst.map((n, i) => {
          const fila = h('div', { class: 'ac-rnota' });
          if (editando === n.id) {
            const t = h('textarea', { rows: '3', style: 'width:100%' }, n.texto); t.value = n.texto;
            fila.append(h('span', { class: 'ac-nota-b' }, String(i + 1)), h('div', { style: 'flex:1' }, t,
              h('div', { class: 'ac-fila', style: 'gap:6px;margin-top:4px' },
                h('button', { class: 'btn primary small', type: 'button', onclick: async () => {
                  const v = t.value.trim(); if (!v) { toast('El texto no puede quedar vacío', 'error'); return; }
                  if (v === n.texto) { editando = null; pintaN(); return; }
                  try { Object.assign(n, await api.upd('ac_domiciliacion_notas', n.id, { texto: v, editado_el: new Date().toISOString() })); editando = null; pintaN(); pintarVista(); toast('Guardado'); } catch (ex) { toast(ex.message, 'error'); }
                } }, 'Guardar'),
                h('button', { class: 'btn ghost small', type: 'button', onclick: () => { editando = null; pintaN(); } }, 'Cancelar'))));
          } else {
            fila.append(h('span', { class: 'ac-nota-b' }, String(i + 1)), h('div', { style: 'flex:1' },
              h('div', { class: 'small muted' }, `Creado ${fmtFH(n.created_at)}`, n.editado_el ? ` · Última edición ${fmtFH(n.editado_el)}` : ' · sin editar'),
              h('div', { style: 'white-space:pre-wrap' }, n.texto)),
              h('button', { class: 'btn ghost small', type: 'button', disabled: !editor, title: 'Editar', onclick: () => { editando = n.id; pintaN(); } }, '✎'));
          }
          return fila;
        }) : h('div', { class: 'muted small' }, 'Todavía no hay cambios ni comentarios.'),
        h('div', { style: 'margin-top:10px' }, ta, h('div', { style: 'text-align:right;margin-top:4px' }, add)));
      if (nuevo && editando === null) ta.focus();
    };
    pintaN();
    ventana(`Cambios/Comentarios · ${nombreAlumno(a)} (ID ${a.num})`, cont, { ancho: 520 });
  }
  const celdaNotas = (x) => {
    const lst = notasDe(x.a.id);
    return h('span', { class: 'ac-fila', style: 'gap:3px;flex-wrap:wrap' },
      lst.map((n, i) => h('button', { class: 'ac-nota-b', type: 'button', title: `${fmtFH(n.created_at)}${n.editado_el ? ' (editado ' + fmtFH(n.editado_el) + ')' : ''}: ${n.texto}`, onclick: () => abrirNotas(x.a) }, String(i + 1))),
      h('button', { class: 'ac-nota-b mas', type: 'button', disabled: !editor, title: 'Añadir cambio/comentario', 'aria-label': 'Añadir cambio o comentario', onclick: () => abrirNotas(x.a, { nuevo: true }) }, '＋'));
  };


  // ---------- «Cambios del mes»: ID alumno / Nombre / Cambio / Info (entre el resumen y el listado) ----------
  const cambiosEl = h('div');
  const MIN_LINEAS = 3; let extra = 0; let sincronizando = false;
  const candidatos = () => alumnos.filter((a) => a.estado === 'inscrito' || doms.some((d) => d.alumno_id === a.id)).sort((x, y) => Number(x.num) - Number(y.num));
  const porNum = (v) => { const t = String(v || '').trim().replace(',', '.'); return t ? alumnos.find((a) => String(a.num) === t || (Number(a.num) === Number(t) && t !== '')) || null : null; };
  const dinero = (n) => fmtEUR2(Number(n || 0));
  // el campo Info ocupa una línea y crece solo (2, 3… líneas) si se escribe mucho
  const autoalto = (t) => { const aj = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }; t.addEventListener('input', aj); requestAnimationFrame(aj); setTimeout(aj, 150); return t; };
  const TIPOS_BASE = ['Cambio de IBAN', 'Cambio de cuota', 'Cambio de remesa', 'Baja', 'Alta', 'Devolución', 'Otro'];
  const tiposTodos = () => [...new Set([...TIPOS_BASE, ...tiposPropios])];
  const esIban = (t) => /iban|n[uú]mero de cuenta|cuenta bancaria/i.test(t || '');
  const AVISO_IBAN = { titulo: 'Cambio de número de cuenta hecho', texto: 'Recuerda cambiar también el IBAN en la ficha del alumno (Alumnos → ficha → responsable), para que coincida con la remesa.', ok: 'Entendido', cancelar: 'Cerrar' };
  // cada cambio crea su tarea en Tareas (área «Domiciliaciones y pagos»), una sola vez
  // 18-dic-2026: ya no se crea una tarea por cada cambio (era duplicar). En la Agenda hay una sola tarea periódica para
  // María Gómez («Revisar Cambios del mes en Remesas», el 20 de cada mes salvo julio y agosto) con la vista previa de los cambios.
  async function asegurarTarea(r) {
    if (true || r.tarea_id || !r.alumno_id || !r.cambio) return; // eslint-disable-line no-constant-condition
    const a = alPor.get(r.alumno_id);
    try {
      const t = await api.ins('ac_tareas', { titulo: `Remesas · ${r.cambio} · ${a ? nombreAlumno(a) : ''} (${a ? a.num : ''})`, notas: r.info || null, area: 'pagos', etiqueta: esIban(r.cambio) ? 'Cambio de IBAN' : r.cambio, origen: `remesa_cambio:${r.id}`,
        comentarios: [{ sys: true, t: `Creada desde Remesas · Cambios del mes (${capitalizar(r.mes)})`, at: new Date().toISOString() }] });
      Object.assign(r, await api.upd('ac_remesa_cambios', r.id, { tarea_id: t.id }));
    } catch { /* la línea queda guardada; la tarea se crea al volver a editarla */ }
  }
  // cuota que cambia de un mes a otro (en Pagos o en la ficha): entra sola aquí, además de salir en «Pendientes de procesar»
  // bajas y cambios de IBAN respecto a la última remesa enviada: un alumno que iba en ella y ahora está de baja, o cuyo IBAN
  // (de su domiciliación o, si no tiene propio, del responsable en la ficha) ya no es el que se usó → hay que tocar la domiciliación
  const enmasc = (i) => { const t = String(i || '').replace(/\s+/g, '').toUpperCase(); return t ? `${t.slice(0, 4)} •••• ${t.slice(-4)}` : 'sin IBAN'; };
  const limpiaIban = (i) => String(i || '').replace(/\s+/g, '').toUpperCase();
  function cambiosDetectados() {
    const u = ultimoEnvio(); if (!u || u.id !== ultimoId || !mesProximo) return [];
    const out = []; const vistos = new Set();
    for (const l of lineasUltimo) {
      const a = l.alumno_id ? alPor.get(l.alumno_id) : null; if (!a) continue;
      if (a.estado === 'baja' && !vistos.has('b' + a.id)) {
        vistos.add('b' + a.id);
        out.push({ alumno_id: a.id, cambio: 'Baja', info: `Baja del alumno${a.fecha_baja ? ' el ' + fmtFecha(a.fecha_baja) : ''}: dar de baja la domiciliación (${enmasc(l.iban)})` });
        continue;
      }
      if (a.estado !== 'inscrito' || !l.iban) continue;
      const x = main.find((y) => y.a.id === a.id && (!l.domiciliacion_id || y.dom?.id === l.domiciliacion_id));
      const actual = x ? limpiaIban(ibanDe(x)) : '';
      if (actual && actual !== limpiaIban(l.iban) && !vistos.has('i' + a.id + actual)) {
        vistos.add('i' + a.id + actual);
        out.push({ alumno_id: a.id, cambio: 'Cambio de IBAN', info: `IBAN cambiado en la ficha: ${enmasc(l.iban)} → ${enmasc(actual)}. Cambiar la domiciliación en el banco.` });
      }
      // la domiciliación guarda su propio IBAN y manda sobre el de la ficha: si solo se cambió el de la ficha (responsable),
      // el IBAN que se usa sigue igual y lo de arriba no lo ve. Se avisa si el de la ficha no es ni el enviado ni el de la domiciliación.
      const ficha = limpiaIban(priv.get(a.responsable_id)?.iban);
      const propio = x?.dom ? limpiaIban(privDomi.get(x.dom.id)?.iban) : '';
      if (ficha && propio && ficha !== propio && ficha !== limpiaIban(l.iban) && !vistos.has('i' + a.id + ficha)) {
        vistos.add('i' + a.id + ficha);
        out.push({ alumno_id: a.id, cambio: 'Cambio de IBAN', info: `IBAN cambiado en la ficha: ${enmasc(l.iban)} → ${enmasc(ficha)} (la domiciliación sigue con ${enmasc(propio)}). Cambiar la domiciliación en el banco y en Remesas.` });
      }
    }
    return out;
  }
  async function sincronizarAuto() {
    const extras = cambiosDetectados();
    if (!camMes || !editor || sincronizando || (!cambiosPor.size && !extras.length)) return false;
    sincronizando = true; let nuevo = false;
    try {
      for (const [id, c] of cambiosPor) {
        const ya = camMes.some((r) => r.auto && r.alumno_id === id && r.mes === c.mes && Math.abs(Number(r.anterior) - c.anterior) < 0.005 && Math.abs(Number(r.nueva) - c.nueva) < 0.005);
        if (ya) continue;
        try { const fila = await api.ins('ac_remesa_cambios', { curso_id: curso.id, mes: c.mes, alumno_id: id, cambio: 'Cambio de cuota', info: `${dinero(c.anterior)} → ${dinero(c.nueva)}`, auto: true, anterior: c.anterior, nueva: c.nueva }); camMes.push(fila); nuevo = true; await asegurarTarea(fila); } catch { /* se reintenta al volver a abrir */ }
      }
      // baja: una sola vez por alumno y curso · IBAN: una vez por cada IBAN nuevo (la info lleva el final del IBAN)
      for (const c of extras) {
        const ya = camMes.some((r) => r.auto && r.alumno_id === c.alumno_id && r.cambio === c.cambio && (c.cambio === 'Baja' || r.info === c.info));
        if (ya) continue;
        try { const fila = await api.ins('ac_remesa_cambios', { curso_id: curso.id, mes: mesProximo, alumno_id: c.alumno_id, cambio: c.cambio, info: c.info, auto: true }); camMes.push(fila); nuevo = true; await asegurarTarea(fila); } catch { /* se reintenta al volver a abrir */ }
      }
    } finally { sincronizando = false; }
    return nuevo;
  }
  function pintarCambios() {
    if (!camMes) { clear(cambiosEl); return; }
    const mes = mesSel.value;
    const filas = camMes.filter((r) => r.mes === mes);
    const blancas = Math.max(0, MIN_LINEAS - filas.length) + extra;
    const dl = h('datalist', { id: 'remcam-ids' }, candidatos().map((a) => h('option', { value: String(a.num) }, nombreAlumno(a))));
    const guardar = async (r, parche) => {
      try {
        Object.assign(r, await api.upd('ac_remesa_cambios', r.id, parche));
        if (!r.tarea_id) await asegurarTarea(r);
        else if ('info' in parche) await api.upd('ac_tareas', r.tarea_id, { notas: r.info || null }).catch(() => {});
      } catch (ex) { toast(ex.message, 'error'); }
    };
    const fila = (r) => {
      const a = r.alumno_id ? alPor.get(r.alumno_id) : null;
      const nom = h('td', { class: 'ac-rcam-nom' }, a ? nombreAlumno(a) : '');
      const id = h('input', { type: 'text', class: 'cell', list: 'remcam-ids', value: a ? String(a.num) : '', placeholder: 'ID…', disabled: !editor, style: 'width:80px', 'aria-label': 'ID del alumno' });
      const cambio = h('input', { type: 'text', class: 'cell', value: r.cambio || '', placeholder: 'Cambio…', disabled: !editor, list: 'remcam-tipos', style: 'width:100%;min-width:140px' });
      const info = autoalto(h('textarea', { class: 'cell', rows: 1, placeholder: 'Info (nuevo IBAN, etc.)…', disabled: !editor, style: 'width:100%;min-width:480px;resize:none;overflow:hidden;line-height:1.35' })); info.value = r.info || '';
      id.addEventListener('change', async () => {
        const nuevo = porNum(id.value);
        if (id.value.trim() && !nuevo) { toast('No existe ningún alumno con ese ID', 'error'); id.value = a ? String(a.num) : ''; return; }
        await guardar(r, { alumno_id: nuevo ? nuevo.id : null }); pintarCambios();
      });
      cambio.addEventListener('change', () => guardar(r, { cambio: cambio.value.trim() || null }));
      info.addEventListener('change', () => guardar(r, { info: info.value.trim() || null }));
      const quitar = h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Quitar esta línea', 'aria-label': 'Quitar línea', onclick: async () => {
        try { await api.del('ac_remesa_cambios', r.id); camMes = camMes.filter((x) => x.id !== r.id); pintarCambios(); } catch (ex) { toast(ex.message, 'error'); } } }, '✕');
      const hecho = h('button', { class: r.hecho_at ? 'btn small' : 'btn ghost small', type: 'button', disabled: !editor, style: 'white-space:nowrap',
        title: r.hecho_at ? 'Hecho: pulsa para desmarcarlo' : 'Marcar como hecho (se guarda quién y cuándo)',
        onclick: async () => {
          const yo = ctx.state.perfil;
          const marcar = !r.hecho_at;
          await guardar(r, marcar ? { hecho_at: new Date().toISOString(), hecho_por: yo.id, hecho_por_nombre: yo.nombre || yo.email || null } : { hecho_at: null, hecho_por: null, hecho_por_nombre: null });
          if (r.tarea_id) await api.upd('ac_tareas', r.tarea_id, { estado: marcar ? 'hecha' : 'pend' }).catch(() => {});
          pintarCambios();
          if (marcar && esIban(r.cambio) && !r.auto) await confirmar(AVISO_IBAN); /* el automático ya viene de un cambio en la ficha */ } }, r.hecho_at ? `✓ ${[r.hecho_por_nombre, fmtFechaHora(r.hecho_at)].filter(Boolean).join(' · ')}` : '○ Hecho');
      const tr = h('tr', { class: r.hecho_at ? 'ac-rcam-hecho' : '', style: r.hecho_at ? 'opacity:.6' : '' }, h('td', {}, id), nom, h('td', {}, cambio, r.auto ? h('span', { class: 'pill', style: 'margin-left:6px', title: 'Añadido solo al cambiar la cuota en Pagos o en la ficha' }, 'auto') : null), h('td', {}, info), h('td', { class: 'small muted', style: 'white-space:nowrap', title: 'Fecha en que se añadió este cambio' }, fmtFH(r.created_at)), h('td', {}, hecho), h('td', { class: 'center' }, quitar));
      return tr;
    };
    // línea en blanco: se guarda en cuanto se escribe algo
    const blanca = () => {
      const nom = h('td', { class: 'ac-rcam-nom' });
      const id = h('input', { type: 'text', class: 'cell', list: 'remcam-ids', placeholder: 'ID…', disabled: !editor, style: 'width:80px', 'aria-label': 'ID del alumno' });
      const cambio = h('input', { type: 'text', class: 'cell', placeholder: 'Cambio…', disabled: !editor, list: 'remcam-tipos', style: 'width:100%;min-width:140px' });
      const info = autoalto(h('textarea', { class: 'cell', rows: 1, placeholder: 'Info (nuevo IBAN, etc.)…', disabled: !editor, style: 'width:100%;min-width:480px;resize:none;overflow:hidden;line-height:1.35' }));
      let creada = false;
      const crear = async () => {
        if (creada) return;
        const a = porNum(id.value);
        if (id.value.trim() && !a) { toast('No existe ningún alumno con ese ID', 'error'); id.value = ''; return; }
        if (!a && !cambio.value.trim() && !info.value.trim()) return;
        creada = true;
        try { const fila = await api.ins('ac_remesa_cambios', { curso_id: curso.id, mes, alumno_id: a ? a.id : null, cambio: cambio.value.trim() || null, info: info.value.trim() || null }); camMes.push(fila); await asegurarTarea(fila); if (extra > 0) extra -= 1; pintarCambios(); } catch (ex) { creada = false; toast(ex.message, 'error'); }
      };
      id.addEventListener('change', () => { const a = porNum(id.value); nom.textContent = a ? nombreAlumno(a) : ''; crear(); });
      cambio.addEventListener('change', crear); info.addEventListener('change', crear);
      return h('tr', {}, h('td', {}, id), nom, h('td', {}, cambio), h('td', {}, info), h('td'), h('td'), h('td'));
    };
    const tipos = h('datalist', { id: 'remcam-tipos' }, tiposTodos().map((t) => h('option', { value: t })));
    const cuerpo = h('tbody', {}, filas.map(fila), Array.from({ length: blancas }, blanca));
    const mas = h('button', { class: 'btn small', type: 'button', disabled: !editor, onclick: () => { extra += 1; pintarCambios(); } }, '＋ Añadir línea');
    const nuevoTipo = h('input', { type: 'text', class: 'cell', placeholder: 'Nuevo tipo de cambio…', style: 'width:200px', disabled: !editor, 'aria-label': 'Nuevo tipo de cambio' });
    const addTipo = async () => {
      const v = nuevoTipo.value.trim();
      if (!v) return;
      if (tiposTodos().some((t) => normalizar(t) === normalizar(v))) { toast('Ese tipo ya está en la lista'); nuevoTipo.value = ''; return; }
      try { await api.ins('ac_listas', { lista: 'remesa_cambio_tipos', valor: v, orden: tiposPropios.length + 1 }); tiposPropios.push(v); toast(`Tipo «${v}» añadido a la lista`); pintarCambios(); } catch (ex) { toast(ex.message, 'error'); }
    };
    nuevoTipo.setAttribute('enterkeyhint', 'done'); nuevoTipo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTipo(); } });
    const btnTipo = h('button', { class: 'btn ghost small', type: 'button', disabled: !editor, onclick: addTipo, title: 'Añade este tipo a la lista de «Cambio» (se guarda para todos)' }, '＋ Añadir tipo');
    const det = h('details', { class: 'card ac-rresumen', open: (() => { try { return localStorage.getItem('remesas_cambios') !== '0'; } catch { return true; } })() },
      h('summary', {}, h('strong', {}, 'Cambios del mes'), h('span', { class: 'muted small' }, ` · ${capitalizar(mes)} · ${filas.length} ${filas.length === 1 ? 'cambio' : 'cambios'}${filas.length ? ` (${filas.filter((r) => !r.hecho_at).length} por hacer)` : ''}`)),
      dl, tipos,
      h('div', { class: 'table-wrap ac-rcam-wrap' }, h('table', { class: 'ac-compacta' }, h('thead', {}, h('tr', {}, ['ID alumno', 'Nombre', 'Cambio', 'Info', 'Añadido', 'Hecho'].map((t) => h('th', {}, t)), h('th'))), cuerpo)),
      h('div', { style: 'margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, mas, h('span', { class: 'muted small' }, 'Tipos de cambio:'), nuevoTipo, btnTipo));
    det.addEventListener('toggle', () => { try { localStorage.setItem('remesas_cambios', det.open ? '1' : '0'); } catch { /* sin almacenamiento */ } });
    clear(cambiosEl, det);
  }
  async function cargarCambios() { pintarCambios(); if (await sincronizarAuto()) pintarCambios(); }

  // ---------- IBAN (se modifica aquí y también en la ficha del responsable) ----------
  function editarIban(x) {
    const actual = ibanDe(x);
    const inp = h('input', { type: 'text', value: actual, class: 'mono', style: 'width:100%', placeholder: 'ES00 0000 0000 0000 0000 0000' });
    const cont = h('div', { style: 'display:flex;flex-direction:column;gap:10px' },
      h('div', { class: 'small' }, `Este IBAN es el de la domiciliación de ${nombreAlumno(x.a)}: no cambia el de su responsable ni el de sus hermanos.`), inp);
    const v = ventana(`IBAN · ${nombreAlumno(x.a)}`, cont, { ancho: 460 });
    const guardar = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const nuevo = inp.value.replace(/\s+/g, '').toUpperCase();
      if (!nuevo) { toast('Escribe el IBAN', 'error'); return; }
      if (nuevo === actual.replace(/\s+/g, '').toUpperCase()) { v.cerrar(); return; }
      if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(nuevo) && !await confirmar({ titulo: 'IBAN dudoso', texto: 'No tiene el formato de un IBAN. ¿Guardarlo igualmente?', ok: 'Guardar igualmente' })) return;
      try {
        let dom = x.dom;
        if (!dom) { dom = await api.ins('ac_domiciliaciones', { alumno_id: x.a.id }); doms.push(dom); x.dom = dom; }
        await api.cambiarIban(x.a.id, nuevo); privDomi.set(dom.id, { domiciliacion_id: dom.id, iban: nuevo }); if (x.a.responsable_id && priv.get(x.a.responsable_id)) priv.get(x.a.responsable_id).iban = nuevo; toast('IBAN de la domiciliación actualizado'); v.cerrar(); pintarTodo(); } catch (ex) { toast(ex.message, 'error'); }
    } }, 'Guardar');
    cont.append(h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', type: 'button', onclick: v.cerrar }, 'Cancelar'), guardar));
    setTimeout(() => inp.focus(), 60);
  }
  const celdaIban = (x) => {
    const iban = ibanDe(x);
    return h('span', { class: 'ac-fila', style: 'gap:4px;flex-wrap:nowrap' }, iban ? h('span', { class: 'mono' }, iban) : h('span', { class: 'muted' }, 'sin IBAN'),
      h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Modificar el IBAN de esta domiciliación', 'aria-label': 'Modificar IBAN', onclick: () => editarIban(x) }, '✎'));
  };

  // ---------- mes seleccionado: «actual» (en curso) o un envío guardado (copia propia, editable sin afectar al resto) ----------
  const ver = () => envios.find((e) => e.mes === mesSel.value) || null;
  const setLineas = (arr) => { lineasEnvioFull = arr; };
  async function cargarLineas() {
    setLineas([]);
    const env = ver(); if (!env) return;
    try { setLineas([...await api.remesaEnvioLineas(env.id)]); } catch { /* sin líneas */ }
  }
  const resumenAbierto = () => { try { return localStorage.getItem('remesas_resumen') !== '0'; } catch { return true; } };
  const bancoDeNombre = (n) => lista.find((r) => r.nombre === n)?.banco || 'SABADELL';
  // cifras por remesa de un mes: 'actual' o el id de un envío (de sus líneas si tiene detalle, y si no, de los totales guardados)
  async function cifrasDe(clave) {
    const m = new Map();
    const suma = (n, c, t) => { const o = m.get(n) || { n: 0, total: 0 }; o.n += c; o.total = cmp2(o.total + t); m.set(n, o); };
    if (clave === 'actual') { for (const r of lista) { const l = cuentaRemesa(r); if (l.length) suma(r.nombre, l.length, l.reduce((s, x) => s + x.importe, 0)); } return m; }
    const env = envios.find((e) => e.id === clave); if (!env) return m;
    let lin = env.id === ver()?.id ? lineasEnvioFull : null;
    if (!lin) { try { lin = await api.remesaEnvioLineas(env.id); } catch { lin = []; } }
    if (lin.length) for (const l of lin) suma(l.remesa_nombre || '—', 1, Number(l.importe));
    else for (const r of env.resumen || []) suma(r.remesa_nombre, Number(r.cobros), Number(r.total));
    return m;
  }
  // tras editar las líneas de un envío, sus totales por remesa se recalculan (lo guardado queda coherente con el detalle)
  async function sincronizarResumen(env) {
    const m = new Map();
    for (const l of lineasEnvioFull) { const o = m.get(l.remesa_nombre) || { n: 0, total: 0 }; o.n += 1; o.total = cmp2(o.total + Number(l.importe)); m.set(l.remesa_nombre, o); }
    for (const r of env.resumen || []) {
      const o = m.get(r.remesa_nombre) || { n: 0, total: 0 };
      if (Number(r.cobros) !== o.n || Math.abs(Number(r.total) - o.total) >= 0.005) Object.assign(r, await api.upd('ac_remesa_envio_resumen', r.id, { cobros: o.n, total: o.total, ok: false }));
      m.delete(r.remesa_nombre);
    }
    for (const [nombre, o] of m) {
      const rl = lista.find((x) => x.nombre === nombre);
      const nuevo = (await api.insMany('ac_remesa_envio_resumen', [{ envio_id: env.id, remesa_nombre: nombre, banco: rl?.banco || 'SABADELL', orden: rl?.orden ?? 9999, cobros: o.n, total: o.total }]))[0];
      env.resumen = [...(env.resumen || []), nuevo];
    }
  }
  const datosLinea = (x, remesaNombre) => ({ alumno_id: x.a.id, alumno_num: x.a.num, domiciliacion_id: x.dom?.id || null, remesa_nombre: remesaNombre, importe: x.importe,
    alumno_nombre: nombreAlumno(x.a), responsable_nombre: respTxt(x.a) || null, iban: ibanDe(x) || null, ref_mandato: x.dom?.ref_mandato || null });

  async function pintarResumen() {
    const env = ver();
    const cifras = await cifrasDe(env ? env.id : 'actual');
    const nombres = [...new Set([...lista.map((r) => r.nombre), ...cifras.keys()])];
    const filas = nombres.map((n) => {
      const r = lista.find((x) => x.nombre === n); const c = cifras.get(n) || { n: 0, total: 0 };
      return { n, r, cobros: c.n, total: c.total, g: env ? (env.resumen || []).find((x) => x.remesa_nombre === n) : null };
    }).filter((x) => x.cobros || x.g || x.r).sort((a, b) => (a.r ? a.r.orden : 9999) - (b.r ? b.r.orden : 9999));
    const tn = filas.reduce((s, x) => s + x.cobros, 0); const tt = cmp2(filas.reduce((s, x) => s + x.total, 0));
    const cols = [{ t: 'Remesa', k: (i) => (i.r ? i.r.orden : 9999) }, { t: 'Banco', k: (i) => i.r?.banco || bancoDeNombre(i.n) }, { t: 'Cobros', num: true, k: (i) => i.cobros }, { t: 'Suma', num: true, k: (i) => i.total },
      ...(env ? [{ t: 'OK', k: (i) => (i.g?.ok ? 1 : 0) }, { t: 'Nota', k: (i) => i.g?.nota || '' }] : [])];
    const fila = (i) => {
      const llena = !env && i.r?.capacidad && i.cobros > i.r.capacidad;
      const tds = [h('td', {}, h('strong', {}, i.n), i.r && i.r.periodicidad > 1 ? h('span', { class: 'muted small', style: 'margin-left:6px' }, `${i.r.periodicidad === 3 ? 'trimestral' : 'bimensual'}${!env && !cobraEn(i.r, mesSel.value) ? ' · no se cobra este mes' : ''}`) : null), h('td', {}, nombreBanco(i.r?.banco || bancoDeNombre(i.n))),
        h('td', { class: 'num' }, llena ? h('span', { class: 'pill warn', title: `Pasa de ${i.r.capacidad} cobros` }, String(i.cobros)) : String(i.cobros)), h('td', { class: 'num' }, fmtEUR2(i.total))];
      if (env) {
        const g = i.g;
        const ok = h('input', { type: 'checkbox', checked: !!g?.ok, disabled: !g || !editor, title: 'Revisado: lo que entró en el banco coincide' });
        ok.addEventListener('change', async () => { try { Object.assign(g, await api.upd('ac_remesa_envio_resumen', g.id, { ok: ok.checked })); } catch (ex) { ok.checked = !ok.checked; toast(ex.message, 'error'); } });
        const nota = h('input', { type: 'text', class: 'cell', value: g?.nota || '', disabled: !g || !editor, placeholder: g ? 'Nota…' : '', style: 'width:100%;min-width:120px' });
        nota.addEventListener('change', async () => { try { Object.assign(g, await api.upd('ac_remesa_envio_resumen', g.id, { nota: nota.value.trim() || null })); toast('Nota guardada'); } catch (ex) { toast(ex.message, 'error'); } });
        tds.push(h('td', { class: 'center' }, ok), h('td', {}, nota));
      }
      return h('tr', {}, tds);
    };
    const pie = h('tfoot', {}, h('tr', {}, h('th', { colspan: 2 }, 'Total'), h('th', { class: 'num' }, String(tn)), h('th', { class: 'num' }, fmtEUR2(tt)), env ? h('th', { colspan: 2 }) : null));
    const titulo = env ? `${capitalizar(env.mes)} · enviado ${fmtFecha((env.enviado_el || '').slice(0, 10))}` : 'Mes en curso (datos actuales)';
    const det = h('details', { class: 'card ac-rresumen', open: resumenAbierto() },
      h('summary', {}, h('strong', {}, 'Resumen de remesas'), h('span', { class: 'muted small' }, ` · ${titulo} · ${tn} cobros · ${fmtEUR2(tt)}`)),
      tablaOrd('resumen', cols, filas, fila, { pie, clase: 'ac-compacta' }));
    det.addEventListener('toggle', () => { try { localStorage.setItem('remesas_resumen', det.open ? '1' : '0'); } catch { /* sin almacenamiento */ } });
    const cmpAbierto = (() => { try { return localStorage.getItem('remesas_comparar') === '1'; } catch { return false; } })();
    // la comparación pide los detalles de cada envío: solo se calcula con el panel abierto (así la pantalla carga rápido)
    const cmp = cmpAbierto ? await panelComparar() : h('details', { class: 'card ac-rresumen', ontoggle: (e) => { if (e.target.open) { try { localStorage.setItem('remesas_comparar', '1'); } catch { /* sin almacenamiento */ } pintarResumen(); } } }, h('summary', {}, h('strong', {}, 'Comparar dos meses')));
    clear(resumenEl, det, panelPagos(env), cmp);
  }

  // ---------- comparación con Pagos: la domiciliación de Pagos del mes frente a lo enviado ----------
  let cuotasP = null; // las cuotas de todo el curso son muchas filas: se piden solo cuando se abre este panel
  const getCuotas = () => (cuotasP ||= api.cuotas(curso.id).catch(() => []));
  function panelPagos(env) {
    if (!env) return null;
    const hueco = h('div', { class: 'small muted' }, 'Calculando…');
    const cont = h('details', { class: 'card ac-rresumen', open: (() => { try { return localStorage.getItem('remesas_pagos') === '1'; } catch { return false; } })() },
      h('summary', {}, h('strong', {}, 'Comparación con Pagos'), h('span', { class: 'small muted' }, ` · ${capitalizar(env.mes)}`)), hueco);
    let hecho = false;
    const calcula = async () => {
      if (hecho || !cont.open) return; hecho = true;
      const cuotas = await getCuotas();
      const r = compararRemesaPagos(env.mes, { envios, lineasEnv: new Map([[env.id, lineasEnvioFull]]), cuotas, alumnos, listaRem: lista, doms });
      clear(hueco.parentNode === cont ? cont : cont, h('summary', {}, h('strong', {}, 'Comparación con Pagos'), h('span', { class: 'small muted' }, ` · ${capitalizar(env.mes)} · ${r && Math.abs(r.dif) < 0.005 ? 'cuadra ✓' : r ? `diferencia ${fmtDif(r.dif)}` : ''}`)), r ? tablaPagos(r) : null);
    };
    cont.addEventListener('toggle', () => { try { localStorage.setItem('remesas_pagos', cont.open ? '1' : '0'); } catch { /* sin almacenamiento */ } calcula(); });
    if (cont.open) calcula();
    return cont;
  }
  function tablaPagos(r) {
    const cuadra = Math.abs(r.dif) < 0.005;
    return h('div', {},
      h('table', { class: 'data ac-compacta' }, h('tbody', {},
        h('tr', {}, h('td', {}, 'Remesas enviadas'), h('td', { class: 'num' }, fmtEUR2(r.enviado))),
        h('tr', {}, h('td', {}, 'Domiciliación en Pagos (solo quienes iban en la remesa)'), h('td', { class: 'num' }, fmtEUR2(r.pagos))),
        h('tr', {}, h('td', { title: 'Alumnos con domiciliación en Pagos que no iban en la remesa (alta posterior al envío) o trimestrales que no se cobran este mes' }, 'Fuera de remesa (alta posterior / trimestrales): no cuentan'), h('td', { class: 'num' }, fmtEUR2(r.fuera))),
        h('tr', {}, h('th', {}, 'Diferencia (Pagos − remesa)'), h('th', { class: 'num' }, cuadra ? '✓' : fmtDif(r.dif))))),
      h('div', { class: 'small muted', style: 'white-space:pre-line;margin-top:6px' }, r.detalle));
  }

  // ---------- comparar dos meses: cifras en dos colores, una al lado de la otra ----------
  const opcionesMes = () => [['actual', 'Actual (en curso)'], ...envioOrden().map((e) => [e.id, `${capitalizar(e.mes)} (enviado)`])];
  async function panelComparar() {
    if (!f.cmpA || (f.cmpA !== 'actual' && !envios.some((e) => e.id === f.cmpA))) f.cmpA = envioOrden()[0]?.id || 'actual';
    if (!f.cmpB || (f.cmpB !== 'actual' && !envios.some((e) => e.id === f.cmpB))) f.cmpB = 'actual';
    const [A, B] = await Promise.all([cifrasDe(f.cmpA), cifrasDe(f.cmpB)]);
    const nombres = [...new Set([...lista.map((r) => r.nombre), ...A.keys(), ...B.keys()])].filter((n) => A.has(n) || B.has(n)).sort((a, b) => (lista.find((r) => r.nombre === a)?.orden ?? 9999) - (lista.find((r) => r.nombre === b)?.orden ?? 9999));
    const z = { n: 0, total: 0 };
    const items = nombres.map((n) => ({ n, a: A.get(n) || z, b: B.get(n) || z }));
    const cols = [{ t: 'Remesa', k: (i) => i.n }, { t: 'Cobros A', num: true, k: (i) => i.a.n }, { t: 'Suma A', num: true, k: (i) => i.a.total }, { t: 'Cobros B', num: true, k: (i) => i.b.n }, { t: 'Suma B', num: true, k: (i) => i.b.total }, { t: 'Dif. cobros (B−A)', num: true, k: (i) => i.b.n - i.a.n }, { t: 'Dif. suma (B−A)', num: true, k: (i) => cmp2(i.b.total - i.a.total) }];
    const fila = (i) => { const dn = i.b.n - i.a.n; const dt = cmp2(i.b.total - i.a.total);
      return h('tr', {}, h('td', {}, h('strong', {}, i.n)), h('td', { class: 'num ac-cmp-a' }, String(i.a.n)), h('td', { class: 'num ac-cmp-a' }, fmtEUR2(i.a.total)), h('td', { class: 'num ac-cmp-b' }, String(i.b.n)), h('td', { class: 'num ac-cmp-b' }, fmtEUR2(i.b.total)),
        h('td', { class: `num ${dn ? 'ac-dif' : ''}` }, dn ? (dn > 0 ? '+' : '') + dn : '0'), h('td', { class: `num ${Math.abs(dt) >= 0.005 ? 'ac-dif' : ''}` }, fmtDif(dt))); };
    const sum = (m) => [...m.values()].reduce((s, x) => ({ n: s.n + x.n, total: cmp2(s.total + x.total) }), { n: 0, total: 0 });
    const ta = sum(A); const tb = sum(B);
    const pie = h('tfoot', {}, h('tr', {}, h('th', {}, 'Total'), h('th', { class: 'num ac-cmp-a' }, String(ta.n)), h('th', { class: 'num ac-cmp-a' }, fmtEUR2(ta.total)), h('th', { class: 'num ac-cmp-b' }, String(tb.n)), h('th', { class: 'num ac-cmp-b' }, fmtEUR2(tb.total)), h('th', { class: 'num' }, String(tb.n - ta.n)), h('th', { class: 'num' }, fmtDif(cmp2(tb.total - ta.total)))));
    const sA = sel(opcionesMes(), f.cmpA); const sB = sel(opcionesMes(), f.cmpB);
    sA.className = 'ac-cmp-a'; sB.className = 'ac-cmp-b';
    sA.addEventListener('change', () => { f.cmpA = sA.value; pintarResumen(); }); sB.addEventListener('change', () => { f.cmpB = sB.value; pintarResumen(); });
    return h('details', { class: 'card ac-rresumen', open: (() => { try { return localStorage.getItem('remesas_comparar') === '1'; } catch { return false; } })(), ontoggle: (e) => { try { localStorage.setItem('remesas_comparar', e.target.open ? '1' : '0'); } catch { /* sin almacenamiento */ } } },
      h('summary', {}, h('strong', {}, 'Comparar dos meses')),
      h('div', { class: 'ac-fila', style: 'margin:4px 0;gap:10px;flex-wrap:wrap' }, h('label', { class: 'small' }, h('span', { class: 'ac-cmp-a' }, 'A '), sA), h('label', { class: 'small' }, h('span', { class: 'ac-cmp-b' }, 'B '), sB)),
      tablaOrd('comparar', cols, items, fila, { pie, clase: 'ac-compacta', vacio: 'No hay datos que comparar.' }));
  }

  // ---------- vista de un mes ya enviado: copia propia de ese mes, editable ----------
  async function guardarLinea(env, l, parche) {
    Object.assign(l, await api.upd('ac_remesa_envio_lineas', l.id, parche));
    await sincronizarResumen(env); setLineas([...lineasEnvioFull]);
  }
  function vistaEnvio(env, q) {
    const nomDe = (l) => l.alumno_nombre || (alPor.get(l.alumno_id) ? nombreAlumno(alPor.get(l.alumno_id)) : `ID ${l.alumno_num ?? '?'}`);
    const respDe = (l) => l.responsable_nombre ?? (alPor.get(l.alumno_id) ? respTxt(alPor.get(l.alumno_id)) : '');
    const ibanL = (l) => l.iban ?? (alPor.get(l.alumno_id) ? ibanDe({ a: alPor.get(l.alumno_id), dom: doms.find((d) => d.alumno_id === l.alumno_id && !d.archivado) }) : '');
    const orden = (l) => lista.find((r) => r.nombre === l.remesa_nombre)?.orden ?? 9999;
    const rf = f.remesa && f.remesa !== '__sin' ? lista.find((r) => r.id === f.remesa)?.nombre : null;
    const vis = lineasEnvioFull.filter((l) => (!rf || l.remesa_nombre === rf) && (!f.banco || bancoDeNombre(l.remesa_nombre) === f.banco)
      && (!q || normalizar(`${l.alumno_num} ${nomDe(l)} ${respDe(l)} ${l.remesa_nombre} ${l.comentario || ''}`).includes(q)));
    const cols = [{ t: 'ID', num: true, k: (l) => Number(l.alumno_num) }, { t: 'Alumno', k: (l) => nomDe(l) }, { t: 'Responsable', k: (l) => respDe(l) }, { t: 'IBAN', k: (l) => ibanL(l) }, { t: 'Importe', num: true, k: (l) => Number(l.importe) },
      { t: 'Mandato', k: (l) => l.ref_mandato || String(l.alumno_num) }, { t: 'Remesa', k: (l) => orden(l) }, { t: 'Comentario', k: (l) => l.comentario || '' }, { t: '' }];
    const refresca = async () => { await pintarResumen(); pintarVista(); };
    const fila = (l) => {
      const imp = h('input', { type: 'number', step: '0.01', class: 'cell', value: String(Number(l.importe)), disabled: !editor, style: 'width:80px;text-align:right', 'aria-label': 'Importe' });
      imp.addEventListener('change', async () => { const v = Number(String(imp.value).replace(',', '.')); if (!Number.isFinite(v) || v < 0) { imp.value = String(Number(l.importe)); return; }
        try { await guardarLinea(env, l, { importe: cmp2(v) }); await refresca(); toast('Guardado solo en este mes'); } catch (ex) { imp.value = String(Number(l.importe)); toast(ex.message, 'error'); } });
      const rem = sel(lista.map((r) => [r.nombre, r.nombre]), l.remesa_nombre, { disabled: !editor, 'aria-label': 'Remesa' });
      rem.addEventListener('change', async () => { try { await guardarLinea(env, l, { remesa_nombre: rem.value }); await refresca(); } catch (ex) { rem.value = l.remesa_nombre; toast(ex.message, 'error'); } });
      const man = h('input', { type: 'text', class: 'cell', value: l.ref_mandato || '', placeholder: String(l.alumno_num), disabled: !editor, style: 'width:64px' });
      man.addEventListener('change', async () => { try { await guardarLinea(env, l, { ref_mandato: man.value.trim() || null }); } catch (ex) { toast(ex.message, 'error'); } });
      const com = h('input', { type: 'text', class: 'cell', value: l.comentario || '', placeholder: 'Comentario…', disabled: !editor, style: 'width:100%;min-width:140px' });
      com.addEventListener('change', async () => { try { await guardarLinea(env, l, { comentario: com.value.trim() || null }); } catch (ex) { toast(ex.message, 'error'); } });
      const del = h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Quitar esta línea de este mes (no cambia nada más)', 'aria-label': 'Quitar línea', onclick: async () => {
        if (!await confirmar({ titulo: `Quitar de ${capitalizar(env.mes)}`, texto: `Se quita a ${nomDe(l)} (ID ${l.alumno_num}, ${fmtEUR2(Number(l.importe))}) solo de este mes. Alumnos y las remesas actuales no cambian.`, ok: 'Quitar', peligro: true })) return;
        try { await api.del('ac_remesa_envio_lineas', l.id); setLineas(lineasEnvioFull.filter((x) => x.id !== l.id)); await sincronizarResumen(env); await refresca(); toast('Línea quitada de este mes'); } catch (ex) { toast(ex.message, 'error'); } } }, '✕');
      return h('tr', {}, h('td', { class: 'num' }, String(l.alumno_num ?? '')), h('td', {}, nomDe(l)), h('td', {}, respDe(l) || '—'), h('td', {}, ibanL(l) ? h('span', { class: 'mono' }, ibanL(l)) : h('span', { class: 'muted' }, 'sin IBAN')), h('td', { class: 'num' }, imp), h('td', {}, man), h('td', {}, rem), h('td', {}, com), h('td', {}, del));
    };
    return { vis, el: tablaOrd('envio', cols, vis, fila, { clase: 'ac-domi', vacio: 'Este mes no tiene líneas con esos filtros.' }) };
  }
  function anadirAEnvio(env) {
    const fq = h('input', { type: 'search', placeholder: 'Buscar alumno por ID o nombre…', style: 'width:100%' });
    const res = h('div', { style: 'max-height:40vh;overflow:auto;margin-top:6px' });
    const pinta = () => {
      const q = normalizar(fq.value.trim()); if (!q) { clear(res, h('div', { class: 'muted small' }, 'Escribe para buscar.')); return; }
      const hits = alumnos.filter((a) => normalizar(`${a.num} ${nombreAlumno(a)}`).includes(q)).slice(0, 15);
      clear(res, hits.map((a) => { const x = { a, dom: doms.find((d) => d.alumno_id === a.id && !d.archivado) || null, importe: Number(inscPor.get(a.id)?.cuota_mensual || 0) };
        const rs = sel(lista.map((r) => [r.nombre, r.nombre]), lista.find((r) => r.id === x.dom?.remesa_id)?.nombre || '', { vacio: '— remesa —' });
        const im = h('input', { type: 'number', step: '0.01', value: String(x.importe), style: 'width:80px' });
        return h('div', { class: 'ac-fila', style: 'gap:6px;padding:3px 0;border-bottom:1px solid var(--line,#ddd)' }, h('span', { style: 'flex:1' }, `${a.num} · ${nombreAlumno(a)}`), im, rs,
          h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
            if (!rs.value) { toast('Elige la remesa', 'error'); return; }
            try { x.importe = cmp2(Number(String(im.value).replace(',', '.')) || 0); const nueva = await api.ins('ac_remesa_envio_lineas', { envio_id: env.id, ...datosLinea(x, rs.value), comentario: 'Añadido a mano' });
              setLineas([...lineasEnvioFull, nueva]); await sincronizarResumen(env); v.cerrar(); await pintarResumen(); pintarVista(); toast('Añadido solo a este mes'); } catch (ex) { toast(ex.message, 'error'); } } }, 'Añadir'));
      }));
    };
    fq.addEventListener('input', pinta); pinta();
    const v = ventana(`Añadir a ${capitalizar(env.mes)}`, h('div', {}, h('div', { class: 'small muted', style: 'margin-bottom:6px' }, 'Solo se añade a este mes; la ficha del alumno y las remesas actuales no cambian.'), fq, res), { ancho: 560 });
    setTimeout(() => fq.focus(), 60);
  }
  async function detallarEnvio(env) {
    if (!await confirmar({ titulo: `Detallar ${capitalizar(env.mes)} por alumno`, texto: 'Este mes solo guardó totales por remesa. Se crea una lista por alumno copiando las remesas actuales y los totales pasan a calcularse con ella; después quitas o cambias lo que no estuviera. No se modifica nada más.', ok: 'Crear detalle' })) return;
    const filas = lista.flatMap((r) => cuentaRemesa(r)).filter((x) => x.importe > 0).map((x) => ({ envio_id: env.id, ...datosLinea(x, x.rem.nombre) }));
    try { setLineas(filas.length ? [...await api.insMany('ac_remesa_envio_lineas', filas)] : []); await sincronizarResumen(env); await pintarResumen(); pintarVista(); toast(`Detalle creado (${filas.length} líneas)`); } catch (ex) { toast(ex.message, 'error'); }
  }

  // ---------- gestionar remesas (ventana emergente) ----------
  function pintarGestion() {
    const nombre = h('input', { type: 'text', placeholder: 'Nombre (p. ej. 22 o BBVA 7 - VIER)', style: 'flex:1;min-width:180px' });
    const banco = sel(BANCOS, 'SABADELL');
    const cap = h('input', { type: 'number', min: '1', placeholder: 'Máx.', value: '20', style: 'width:70px' });
    banco.addEventListener('change', () => { cap.value = banco.value === 'SABADELL' ? '20' : ''; });
    const anadir = h('button', { class: 'btn primary small', type: 'button', disabled: !editor, onclick: async () => {
      const n = nombre.value.trim();
      if (!n) { toast('Escribe el nombre de la remesa', 'error'); return; }
      if (lista.some((r) => normalizar(r.nombre) === normalizar(n))) { toast('Ya existe una remesa con ese nombre', 'error'); return; }
      const mismos = lista.filter((r) => r.banco === banco.value).map((r) => r.orden);
      const orden = mismos.length ? Math.max(...mismos) + 1 : (banco.value === 'BBVA' ? 101 : 1);
      try { const r = await api.ins('ac_remesas_lista', { nombre: n, banco: banco.value, capacidad: cap.value ? Number(cap.value) : null, orden }); lista.push(r); lista.sort((a, b) => a.orden - b.orden); toast(`Remesa «${n}» añadida`); pintarTodo(); } catch (ex) { toast(ex.message, 'error'); }
    } }, 'Añadir');
    const cols = [{ t: 'Remesa', k: (r) => r.orden }, { t: 'Banco', k: (r) => r.banco }, { t: 'Máx.', num: true, k: (r) => r.capacidad ?? '' }, { t: 'Se cobra', k: (r) => r.periodicidad || 1 }, { t: 'Primer mes', k: (r) => r.primer_mes || '' }, { t: 'Líneas', num: true, k: (r) => doms.filter((d) => !d.archivado && d.remesa_id === r.id).length }, { t: '' }];
    const fila = (r) => {
      const n = doms.filter((d) => !d.archivado && d.remesa_id === r.id).length;
      const nom = h('input', { type: 'text', value: r.nombre, disabled: !editor, style: 'width:150px' });
      nom.addEventListener('change', async () => { const v = nom.value.trim(); if (!v || v === r.nombre) { nom.value = r.nombre; return; }
        try { Object.assign(r, await api.upd('ac_remesas_lista', r.id, { nombre: v })); toast('Nombre cambiado'); pintarResumen(); pintarVista(); } catch (ex) { nom.value = r.nombre; toast(ex.message, 'error'); } });
      const cp = h('input', { type: 'number', min: '1', value: r.capacidad ?? '', disabled: !editor, style: 'width:60px' });
      cp.addEventListener('change', async () => { try { Object.assign(r, await api.upd('ac_remesas_lista', r.id, { capacidad: cp.value ? Number(cp.value) : null })); pintarResumen(); } catch (ex) { toast(ex.message, 'error'); } });
      const per = sel([[1, 'Cada mes'], [2, 'Cada 2 meses'], [3, 'Cada 3 meses']], String(r.periodicidad || 1), { disabled: !editor, 'aria-label': 'Periodicidad' });
      const pm = sel(MESES.map((m) => [m, capitalizar(m)]), r.primer_mes || '', { vacio: '—', disabled: !editor, 'aria-label': 'Primer mes de pago' });
      const guardarPer = async () => {
        const p = Number(per.value);
        if (p > 1 && !pm.value) { toast('Elige el primer mes de pago', 'error'); return; }
        try { Object.assign(r, await api.upd('ac_remesas_lista', r.id, { periodicidad: p, primer_mes: p > 1 ? pm.value : (pm.value || null) })); calc(); toast('Periodicidad guardada: el importe de cada línea pasa a ser cuota × meses'); pintarTodo(); } catch (ex) { toast(ex.message, 'error'); }
      };
      per.addEventListener('change', guardarPer); pm.addEventListener('change', guardarPer);
      const bor = h('button', { class: 'btn danger small', type: 'button', disabled: !editor, onclick: async () => {
        if (!await confirmar({ titulo: `Eliminar la remesa ${r.nombre}`, texto: n ? `Sus ${n} líneas pasan a Pendientes (no se borra a nadie).` : 'La remesa está vacía.', ok: 'Eliminar', peligro: true })) return;
        try { await api.del('ac_remesas_lista', r.id); lista = lista.filter((x) => x.id !== r.id); doms = doms.map((d) => (d.remesa_id === r.id ? { ...d, remesa_id: null } : d)); toast('Remesa eliminada'); pintarTodo(); } catch (ex) { toast(ex.message, 'error'); }
      } }, 'Eliminar');
      return h('tr', {}, h('td', {}, nom), h('td', {}, nombreBanco(r.banco)), h('td', { class: 'num' }, cp), h('td', {}, per), h('td', {}, pm), h('td', { class: 'num' }, String(n)), h('td', {}, bor));
    };
    clear(gestionEl,
      h('div', { class: 'ac-fila', style: 'margin-bottom:8px;gap:6px;flex-wrap:wrap' }, nombre, banco, cap, anadir),
      h('div', { style: 'max-height:55vh;overflow:auto' }, tablaOrd('gestion', cols, lista, fila, { clase: 'ac-compacta' })));
  }

  // ---------- vistas: remesas / pendientes / archivados ----------
  function pasa(x, vista) {
    const q = normalizar(f.q.trim());
    if (vista === 'main') {
      if (f.remesa === '__sin' && x.rem) return false;
      if (f.remesa && f.remesa !== '__sin' && x.rem?.id !== f.remesa) return false;
      if (f.banco && x.rem?.banco !== f.banco) return false;
      if (f.soloAvisos && !avisosDe(x).length) return false;
    }
    if (f.soloCambios && !cambiosPor.has(x.a.id)) return false;
    if (q && !normalizar(`${x.a.num} ${nombreAlumno(x.a)} ${respTxt(x.a)} ${notasDe(x.a.id).map((n) => n.texto).join(' ')} ${x.rem?.nombre || ''}`).includes(q)) return false;
    return true;
  }
  async function guardarDom(x, parche) {
    if (x.dom) { Object.assign(x.dom, await api.upd('ac_domiciliaciones', x.dom.id, parche)); }
    else { x.dom = await api.ins('ac_domiciliaciones', { alumno_id: x.a.id, ...parche }); doms.push(x.dom); }
  }
  const opcionesRemesa = () => lista.map((r) => [r.id, `${r.nombre} (${cuentaRemesa(r).length})`]);
  // pregunta si la remesa está llena; true = seguir
  async function cabeEn(r, excepto) {
    if (!r?.capacidad) return true;
    const n = cuentaRemesa(r).filter((y) => y !== excepto && y.a.id !== excepto?.a.id).length;
    return n < r.capacidad || confirmar({ titulo: `Remesa ${r.nombre} llena`, texto: `Ya tiene ${r.capacidad} cobros (máximo). ¿Añadir uno más?`, ok: 'Añadir igualmente' });
  }
  const celdaImporte = (x) => {
    const camb = cambiosPor.get(x.a.id);
    const ins = inscPor.get(x.a.id);
    const inp = h('input', { type: 'number', step: '0.01', class: 'cell', value: String(x.importe), disabled: !editor || !ins, style: 'width:80px;text-align:right', 'aria-label': 'Importe (cuota mensual)' });
    inp.addEventListener('change', async () => {
      const v = Number(String(inp.value).replace(',', '.'));
      if (!Number.isFinite(v) || v < 0) { inp.value = String(x.importe); return; }
      const cuotaNueva = cmp2(v / x.per);
      if (!await confirmar({ titulo: 'Cambiar la cuota', texto: `${nombreAlumno(x.a)}: ${fmtEUR2(x.importe)} → ${fmtEUR2(v)}.${x.per > 1 ? ` La remesa cobra ${x.per} meses de golpe, así que la cuota mensual pasa a ${fmtEUR2(cuotaNueva)}.` : ''} Es la cuota mensual de su inscripción, así que también cambia en Alumnos.`, ok: 'Cambiar' })) { inp.value = String(x.importe); return; }
      try { Object.assign(ins, await api.upd('ac_inscripciones', ins.id, { cuota_mensual: cuotaNueva })); api.invalidarTabla('ac_cuotas'); cuotasPagos = [...await api.cuotas(curso.id).catch(() => cuotasPagos)]; calc(); pintarTodo(); toast('Cuota actualizada también en Alumnos'); } catch (ex) { inp.value = String(x.importe); toast(ex.message, 'error'); }
    });
    return h('td', { class: `num ${camb ? 'ac-cuota-cambio' : ''}`, 'data-tip': camb ? `Cuota distinta a la última remesa enviada (${mesUltimo}): ${fmtEUR2(camb.anterior)} → ${fmtEUR2(camb.nueva)} en la remesa de ${camb.mes}` : null }, inp);
  };
  const celdaAlumno = (x, avisos) => h('td', {}, nombreAlumno(x.a), avisos?.length ? h('span', { class: 'pill warn', style: 'margin-left:6px;cursor:help', tabindex: '0', 'data-tip': avisos.join('\n'), 'aria-label': 'Aviso: ' + avisos.join('. ') }, '⚠') : null);

  function vistaMain(vis) {
    const opc = opcionesRemesa();
    const cols = [
      { t: 'ID', num: true, k: (x) => Number(x.a.num) }, { t: 'Alumno', k: (x) => nombreAlumno(x.a) }, { t: 'Responsable', k: (x) => respTxt(x.a) }, { t: 'IBAN', k: (x) => ibanDe(x) },
      { t: 'Importe', num: true, k: (x) => x.importe }, { t: 'Cambios/Comentarios', k: (x) => notasDe(x.a.id).length || '' }, { t: 'Mandato', k: (x) => x.dom?.ref_mandato || String(x.a.num) },
      { t: 'Remesa', k: (x) => (x.rem ? x.rem.orden : '') }, { t: '' }];
    const fila = (x) => {
      const av = avisosDe(x).filter((t) => t !== 'Sin remesa');
      const selR = sel(opc, x.dom?.remesa_id || '', { vacio: '— sin remesa —', disabled: !editor, 'aria-label': 'Remesa' });
      selR.className = x.dom?.remesa_id ? '' : 'ac-sin-remesa';
      selR.addEventListener('change', async () => {
        const r = lista.find((l) => l.id === selR.value);
        if (r && !await cabeEn(r, x)) { selR.value = x.dom?.remesa_id || ''; return; }
        try { await guardarDom(x, { remesa_id: selR.value || null }); calc(); pintarResumen(); pintarVista(); } catch (ex) { selR.value = x.dom?.remesa_id || ''; toast(ex.message, 'error'); }
      });
      const man = h('input', { type: 'text', class: 'cell', value: x.dom?.ref_mandato || '', placeholder: String(x.a.num), disabled: !editor, style: 'width:64px', 'aria-label': 'Referencia de mandato' });
      man.addEventListener('change', async () => { try { await guardarDom(x, { ref_mandato: man.value.trim() || null }); } catch (ex) { toast(ex.message, 'error'); } });
      const lineas = doms.filter((d) => !d.archivado && d.alumno_id === x.a.id).length;
      const acciones = h('span', { class: 'ac-fila', style: 'gap:3px;flex-wrap:nowrap' },
        h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Duplicar la línea: el mismo alumno con otro cobro en la misma remesa (por ejemplo 1 a 1 + grupo)', 'aria-label': 'Duplicar línea', onclick: async () => { try { const d = await api.ins('ac_domiciliaciones', { alumno_id: x.a.id, remesa_id: x.dom.remesa_id }); doms.push(d); calc(); pintarVista(); pintarResumen(); } catch (ex) { toast(ex.message, 'error'); } } }, '＋'),
        h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Archivar: ya no paga por domiciliación', 'aria-label': 'Archivar', onclick: async () => {
          if (!await confirmar({ titulo: 'Archivar', texto: `${nombreAlumno(x.a)} pasa al apartado Archivados y deja libre su hueco en la remesa ${x.rem?.nombre || ''}.`, ok: 'Archivar' })) return;
          try { await guardarDom(x, { archivado: true, archivado_el: new Date().toISOString(), archivado_remesa: x.rem?.nombre || null, remesa_id: null }); calc(); pintarTodo(); toast('Archivado'); } catch (ex) { toast(ex.message, 'error'); } } }, '📦'),
        lineas > 1 ? h('button', { class: 'ac-rbtn', type: 'button', disabled: !editor, title: 'Quitar esta línea duplicada', 'aria-label': 'Quitar línea', onclick: async () => {
          if (!await confirmar({ titulo: 'Quitar línea duplicada', texto: `Se quita esta línea de ${nombreAlumno(x.a)}; el alumno conserva las demás.`, ok: 'Quitar', peligro: true })) return;
          try { await api.del('ac_domiciliaciones', x.dom.id); doms = doms.filter((d) => d.id !== x.dom.id); calc(); pintarVista(); pintarResumen(); toast('Línea quitada'); } catch (ex) { toast(ex.message, 'error'); } } }, '✕') : null);
      return h('tr', { class: x.a.estado !== 'inscrito' || (x.rem && !cobraEn(x.rem, mesSel.value)) ? 'ac-baja' : '', title: x.rem && !cobraEn(x.rem, mesSel.value) ? `La remesa ${x.rem.nombre} no se cobra en ${mesSel.value}` : null },
        h('td', { class: 'num' }, String(x.a.num)), celdaAlumno(x, av), h('td', {}, respTxt(x.a) || '—'), h('td', {}, celdaIban(x)), celdaImporte(x), h('td', {}, celdaNotas(x)), h('td', {}, man), h('td', {}, selR), h('td', {}, acciones));
    };
    return tablaOrd('main', cols, vis, fila, { clase: 'ac-domi', vacio: 'No hay líneas con esos filtros.' });
  }

  function vistaPend(vis) {
    const opc = opcionesRemesa();
    const cols = [{ t: 'ID', num: true, k: (x) => Number(x.a.num) }, { t: 'Alumno', k: (x) => nombreAlumno(x.a) }, { t: 'Responsable', k: (x) => respTxt(x.a) }, { t: 'IBAN', k: (x) => ibanDe(x) },
      { t: 'Importe', num: true, k: (x) => x.importe }, { t: 'Motivo', k: (x) => x.motivo }, { t: 'Cambios/Comentarios', k: (x) => notasDe(x.a.id).length || '' }, { t: 'Asignar remesa' }];
    const fila = (x) => {
      const av = avisosDe(x).filter((t) => t !== 'Sin remesa');
      const selR = sel(opc, '', { vacio: '— elegir remesa —', disabled: !editor, 'aria-label': 'Asignar remesa' });
      selR.className = 'ac-sin-remesa';
      selR.addEventListener('change', async () => {
        const r = lista.find((l) => l.id === selR.value); if (!r) return;
        if (!await cabeEn(r, x)) { selR.value = ''; return; }
        try { await guardarDom(x, { remesa_id: r.id, archivado: false, archivado_el: null, archivado_remesa: null }); calc(); pintarTodo(); toast(`${nombreAlumno(x.a)} pasa a la remesa ${r.nombre}`); } catch (ex) { selR.value = ''; toast(ex.message, 'error'); }
      });
      return h('tr', {}, h('td', { class: 'num' }, String(x.a.num)), celdaAlumno(x, av), h('td', {}, respTxt(x.a) || '—'), h('td', {}, celdaIban(x)), celdaImporte(x), h('td', {}, pill(x.motivo, 'warn')), h('td', {}, celdaNotas(x)), h('td', {}, selR));
    };
    return tablaOrd('pend', cols, vis, fila, { clase: 'ac-domi', vacio: 'No hay alumnos pendientes de procesar.' });
  }

  function vistaArch(vis) {
    const cols = [{ t: 'ID', num: true, k: (x) => Number(x.a.num) }, { t: 'Alumno', k: (x) => nombreAlumno(x.a) }, { t: 'Responsable', k: (x) => respTxt(x.a) }, { t: 'Método de pago actual', k: (x) => x.a.metodo_pago || '' },
      { t: 'IBAN', k: (x) => ibanDe(x) }, { t: 'Importe', num: true, k: (x) => x.importe }, { t: 'Remesa anterior', k: (x) => x.dom.archivado_remesa || '' }, { t: 'Archivado el', k: (x) => x.dom.archivado_el || '' },
      { t: 'Cambios/Comentarios', k: (x) => notasDe(x.a.id).length || '' }, { t: '' }];
    const fila = (x) => h('tr', { class: 'ac-baja' }, h('td', { class: 'num' }, String(x.a.num)), celdaAlumno(x), h('td', {}, respTxt(x.a) || '—'), h('td', {}, x.a.metodo_pago || '—'), h('td', {}, celdaIban(x)), celdaImporte(x),
      h('td', {}, x.dom.archivado_remesa || '—'), h('td', {}, x.dom.archivado_el ? fmtFecha(x.dom.archivado_el.slice(0, 10)) : '—'), h('td', {}, celdaNotas(x)),
      h('td', {}, h('button', { class: 'btn ghost small', type: 'button', disabled: !editor, title: 'Volver a Remesas / Pendientes', onclick: async () => {
        try { await guardarDom(x, { archivado: false, archivado_el: null, archivado_remesa: null }); calc(); pintarTodo(); toast(esDomi(x.a.metodo_pago) ? 'Restaurado: queda en Pendientes para asignarle remesa' : 'Restaurado a Remesas (sin remesa)'); } catch (ex) { toast(ex.message, 'error'); } } }, 'Restaurar')));
    return tablaOrd('arch', cols, vis, fila, { clase: 'ac-domi', vacio: 'No hay alumnos archivados.' });
  }

  const datosVista = () => (f.vista === 'pend' ? pend : f.vista === 'arch' ? arch : main).filter((x) => pasa(x, f.vista));
  function pintarVista() {
    const env = ver();
    avisoF.actualizar();
    if (env) {
      const q = normalizar(f.q.trim());
      if (!lineasEnvioFull.length) {
        clear(tabsEl); filtrosMain.style.display = 'none';
        statsEl.textContent = `${capitalizar(env.mes)}: solo hay totales por remesa guardados`;
        clear(listaEl, h('div', { class: 'card' }, h('p', {}, `El envío de ${capitalizar(env.mes)} solo guardó los totales de cada remesa, sin lista de alumnos.`),
          h('button', { class: 'btn primary', type: 'button', disabled: !editor, onclick: () => detallarEnvio(env) }, 'Crear lista por alumno (copia de lo actual)')));
        return;
      }
      const { vis, el } = vistaEnvio(env, q);
      filtrosMain.style.display = '';
      statsEl.textContent = `${capitalizar(env.mes)} · ${vis.length} líneas · ${fmtEUR2(cmp2(vis.reduce((s, l) => s + Number(l.importe), 0)))} · los cambios aquí solo afectan a este mes`;
      clear(tabsEl, h('button', { class: 'btn small primary', type: 'button', disabled: !editor, onclick: () => anadirAEnvio(env) }, '＋ Añadir alumno a este mes'));
      clear(listaEl, el);
      return;
    }
    const vis = datosVista();
    clear(listaEl, f.vista === 'pend' ? vistaPend(vis) : f.vista === 'arch' ? vistaArch(vis) : vistaMain(vis));
    const total = cmp2(vis.filter((x) => x.a.estado === 'inscrito').reduce((s, x) => s + x.importe, 0));
    const aviso = f.vista === 'main' ? main.filter((x) => avisosDe(x).filter((t) => t !== 'Sin remesa').length).length : 0;
    statsEl.textContent = `${vis.length} líneas · ${fmtEUR2(total)}${cambiosPor.size ? ` · ${cambiosPor.size} con cuota distinta a la última remesa enviada` : ''}${aviso ? ` · ${aviso} con avisos ⚠` : ''}`;
    clear(tabsEl, [['main', 'Remesas', main.length], ['pend', 'Pendientes de procesar', pend.length], ['arch', 'Archivados', arch.length]].map(([k, t, n]) =>
      h('button', { class: `btn small ${f.vista === k ? 'primary' : ''}`, type: 'button', 'aria-pressed': f.vista === k ? 'true' : 'false', onclick: () => { f.vista = k; pintarVista(); } }, `${t} (${n})`)));
    filtrosMain.style.display = f.vista === 'main' ? '' : 'none';
  }
  const pintarTodo = () => { calc(); pintarResumen(); pintarGestion(); pintarVista(); };

  // ---------- botón REMESAS ENVIADAS ----------
  const mesSel = sel(MESES.map((m) => [m, capitalizar(m)]), mesSiguiente());
  const btnEnviadas = h('button', { class: 'btn primary', type: 'button', disabled: !editor }, '');
  const etiquetaBtn = () => { btnEnviadas.textContent = `REMESAS ENVIADAS - ${mesSel.value.toUpperCase()}`; };
  const marcarMeses = () => [...mesSel.options].forEach((o) => { o.textContent = capitalizar(o.value) + (envios.some((e) => e.mes === o.value) ? ' ✓ enviado' : ''); });
  if (f.mes && MESES.includes(f.mes)) mesSel.value = f.mes;
  marcarMeses(); etiquetaBtn();
  mesSel.setAttribute('aria-label', 'Mes');
  mesSel.addEventListener('change', async () => { f.mes = mesSel.value; mesCalc = mesSel.value; extra = 0; calc(); etiquetaBtn(); await cargarLineas(); await pintarResumen(); pintarVista(); pintarCambios(); });
  btnEnviadas.addEventListener('click', async () => {
    const mes = mesSel.value; calc();
    const rems = lista.map((r) => ({ r, l: cuentaRemesa(r) })).filter((x) => x.l.length);
    const total = cmp2(rems.reduce((s, x) => s + x.l.reduce((t, y) => t + y.importe, 0), 0)); const n = rems.reduce((s, x) => s + x.l.length, 0);
    const previo = envios.find((e) => e.mes === mes);
    if (!await confirmar({ titulo: `Remesas enviadas · ${capitalizar(mes)}`, texto: `Se guardará como lo enviado al banco para ${mes}: ${rems.length} remesas, ${n} cobros, ${fmtEUR2(total)}.${pend.length ? ` Ojo: hay ${pend.length} alumnos pendientes de procesar que no entran.` : ''}${previo ? ' Ya había un envío guardado de ese mes: se sustituye por una copia nueva de lo actual (se pierden sus ediciones a mano, OK y notas).' : ''}`, ok: 'Guardar envío' })) return;
    btnEnviadas.disabled = true;
    try {
      if (previo) await api.del('ac_remesa_envios', previo.id);
      const e = await api.ins('ac_remesa_envios', { curso_id: curso.id, mes });
      const res = await api.insMany('ac_remesa_envio_resumen', rems.map((x) => ({ envio_id: e.id, remesa_nombre: x.r.nombre, banco: x.r.banco, orden: x.r.orden, cobros: x.l.length, total: cmp2(x.l.reduce((s, y) => s + y.importe, 0)) })));
      await api.insMany('ac_remesa_envio_lineas', rems.flatMap((x) => x.l.map((y) => ({ envio_id: e.id, domiciliacion_id: y.dom?.id || null, alumno_id: y.a.id, ...datosLinea(y, x.r.nombre) }))));
      envios = envios.filter((x) => x.id !== previo?.id); envios.push({ ...e, resumen: res });
      marcarMeses(); await cargarLineas(); await pintarResumen(); pintarVista(); toast(`Envío de ${mes} guardado`);
    } catch (ex) { toast(ex.message, 'error'); } finally { btnEnviadas.disabled = !editor; }
  });

  // ---------- filtros y cabecera ----------
  if (f.remesa && f.remesa !== '__sin' && !lista.some((r) => r.id === f.remesa)) f.remesa = '';
  if (f.banco && !BANCOS.some((b) => (Array.isArray(b) ? b[0] : b) === f.banco)) f.banco = '';
  const busca = vincular(f, 'q', h('input', { type: 'search', placeholder: 'Buscar alumno, responsable, remesa o comentario…', style: 'min-width:260px', oninput: (e) => { f.q = e.target.value; pintarVista(); } }));
  const selRemesa = sel([['__sin', 'Sin remesa'], ...lista.map((r) => [r.id, r.nombre])], f.remesa, { vacio: 'Todas las remesas' }); vincular(f, 'remesa', selRemesa);
  selRemesa.addEventListener('change', () => { f.remesa = selRemesa.value; pintarVista(); });
  const selBanco = sel(BANCOS, f.banco, { vacio: 'Ambos bancos' }); vincular(f, 'banco', selBanco);
  selBanco.addEventListener('change', () => { f.banco = selBanco.value; pintarVista(); });
  const chk = (txt, k) => h('label', { class: 'check' }, vincular(f, k, h('input', { type: 'checkbox', onchange: (e) => { f[k] = e.target.checked; pintarVista(); } })), ' ' + txt);
  const avisoF = crearAviso({
    obtener: () => [['Búsqueda', busqueda(f.q)], ...(f.vista === 'main' ? [['Remesa', f.remesa ? (f.remesa === '__sin' ? 'Sin remesa' : lista.find((r) => r.id === f.remesa)?.nombre || '') : ''], ['Banco', f.banco], ['Solo con avisos', f.soloAvisos]] : []), ['Solo cuota distinta a la última remesa', f.soloCambios]],
    limpiar: () => { f.q = ''; f.remesa = ''; f.banco = ''; f.soloAvisos = false; f.soloCambios = false; pintarVista(); },
  });
  escuchar(f, () => avisoF.actualizar());
  const filtrosMain = h('span', { class: 'ac-fila', style: 'gap:8px;flex-wrap:wrap' }, selRemesa, selBanco, chk('Solo con avisos ⚠', 'soloAvisos'));
  const btnGestion = h('button', { class: 'btn', type: 'button', onclick: () => { pintarGestion(); ventana('Gestionar remesas', gestionEl, { ancho: 700 }); } }, 'Gestionar remesas');
  const csv = h('button', { class: 'btn', type: 'button', onclick: () => descargarCSV(`domiciliaciones-${curso.nombre}.csv`, [['ID', 'Alumno', 'Responsable', 'IBAN', 'Importe', 'Cambios/Comentarios', 'Mandato', 'Remesa', 'Banco'], ...main.filter((x) => pasa(x, 'main')).map((x) => [x.a.num, nombreAlumno(x.a), respTxt(x.a), ibanDe(x), x.importe.toFixed(2).replace('.', ','), notasDe(x.a.id).map((n, i) => `${i + 1}) ${n.texto}`).join(' | '), x.dom?.ref_mandato || x.a.num, x.rem?.nombre || '', x.rem ? nombreBanco(x.rem.banco) : ''])]) }, 'Descargar CSV');

  await cargarLineas();
  clear(view,
    cabecera(`Remesas · ${curso.nombre}`, 'Domiciliaciones por remesa. El mes elegido arriba manda: los meses ya enviados se editan sin afectar al resto', btnGestion, mesSel, btnEnviadas, csv, h('a', { class: 'btn ghost small', href: '#/ac_remesas_mensuales' }, 'Remesas mensuales (antiguo)')),
    resumenEl, cambiosEl, tabsEl,
    h('div', { class: 'filters filters-2', style: 'gap:8px;flex-wrap:wrap' }, busca, filtrosMain, chk('Solo cuota distinta a la última remesa enviada', 'soloCambios')),
    avisoF, statsEl, listaEl);
  pintarResumen(); pintarGestion(); pintarVista(); cargarCambios();
}
