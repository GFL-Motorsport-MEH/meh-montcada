// Calendario del curso (como el PDF «Calendario MEH Montcada»): los días de septiembre a agosto con festivos, comienzo de clases, fun days,
// storytimes, fechas temáticas, camps, vacaciones, días sin clase y eventos. Un día puede tener varias marcas (p. ej. festivo dentro de un camp).
// Clic en un día = editarlo; Mayús + clic en otro día = marcar todo el rango. El horario semanal está en «Horarios».
// Además de las marcas de día hay EVENTOS (formaciones, eventos, hitos; ver eventos.js), que pueden ser varios el mismo día y llevan hora y lugar.
// Segunda pestaña: los cumpleaños de los alumnos semana a semana (cumpleanos.js).
// Pestaña Talleres: qué taller (aula) y unidad hace cada nivel de Kids cada día (talleres.js).
// Última pestaña: el calendario de Google de la academia (se incrusta; hay que haber iniciado sesión en Google o tenerlo compartido).
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, fecha, drawer, guardarBoton, selCentro, etiquetaCentro, nombreCentro } from './kit.js';
import { supabase } from '../db.js';
import { cargarColegios, gestionarColegios, cortoCole } from './colegios.js';
import { SUPABASE_URL } from '../config.js';
import { TIPOS_EVENTO, COLOR_EVENTO, NOMBRE_EVENTO, claveMarca, esMarcaEvento, eventosComoMarcas, formularioEvento, horaEvento, tarjetaMisEventos } from './eventos.js';
import { vistaCumpleanos } from './cumpleanos.js';
import { vistaTalleres } from './talleres.js';

// orden = prioridad de color cuando un día tiene varias marcas
export const TIPOS = [
  ['festivo', 'Festivo', '#d64545'],
  ['inicio_clases', 'Comienzo de clases', '#2e9d5b'],
  ['fun_day', 'Fun Day', '#e0a21b'],
  ['storytime', 'Storytime', '#b05fc2'],
  ['camp', 'Camp', '#1f9bb0'],
  ['tematica', 'Fecha temática', '#e0709a'],
  ['vacaciones', 'Vacaciones', '#3f7ad9'],
  ['evento', 'Evento / reunión', '#8c6bc8'],
];
// capas del calendario: quién ve cada marca. «Ver como» enseña el calendario tal y como lo verá esa capa.
export const AUDIENCIAS = [['familias', 'Equipo y familias'], ['equipo', 'Solo el equipo (profes)'], ['interno', 'Solo yo (administración)']];
const NIVEL = { interno: 0, equipo: 1, familias: 2 }; // una vista enseña las marcas con nivel >= al suyo
const VISTAS = [['todo', 'Todo (administración)', 0], ['equipo', 'Calendario del equipo', 1], ['familias', 'Calendario de familias', 2]];
const visibleEn = (m, vista) => (NIVEL[m.audiencia || 'familias'] ?? 2) >= (VISTAS.find((v) => v[0] === vista)?.[2] ?? 0);
const urlIcs = (token) => `${SUPABASE_URL}/functions/v1/calendario-ics?t=${token}`;
const SIN_CLASE = ['festivo', 'vacaciones', 'sin_clase', 'camp']; // los días con estas marcas no hay clase (en los camps no hay clases normales)
// grupos de la lista «Días marcados»
const GRUPOS_LISTA = [
  ['Festivos y días sin clase', ['festivo', 'vacaciones', 'sin_clase']],
  ['Eventos y actividades', ['inicio_clases', 'fun_day', 'storytime', 'camp', 'tematica', 'evento', 'ev_evento', 'ev_hito']],
  ['Formaciones', ['ev_formacion']],
];
export const GOOGLE_CALENDAR = 'meh.montcada@gmail.com';
let vistaCal = 'curso';
const COLOR = { ...Object.fromEntries(TIPOS.map(([k, , c]) => [k, c])), ...COLOR_EVENTO };
const NOMBRE = { ...Object.fromEntries(TIPOS.map(([k, n]) => [k, n])), ...NOMBRE_EVENTO };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEM = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const iso = (d) => d.toISOString().slice(0, 10);
const aFecha = (s) => new Date(`${s}T00:00:00Z`);
const sumar = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const rango = (a, b) => { const out = []; for (let d = a; d <= b; d = sumar(d, 1)) out.push(d); return out; };
const largo = (s) => aFecha(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const corto = (s) => aFecha(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Domingo de Pascua (algoritmo anónimo gregoriano)
function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const mes = Math.floor((hh + l - 7 * m + 114) / 31), dia = ((hh + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
// Festivos habituales en Cataluña dentro del curso (los locales de cada municipio no se incluyen: se añaden a mano)
export function festivosHabituales(ini, fin) {
  const y1 = Number(ini.slice(0, 4)); const y2 = y1 + 1;
  const p = pascua(y2);
  const lista = [[`${y1}-09-11`, 'Diada de Catalunya'], [`${y1}-10-12`, 'Fiesta Nacional'], [`${y1}-11-01`, 'Todos los Santos'], [`${y1}-12-06`, 'Día de la Constitución'], [`${y1}-12-08`, 'Inmaculada'], [`${y1}-12-25`, 'Navidad'], [`${y1}-12-26`, 'Sant Esteve'],
    [`${y2}-01-01`, 'Año Nuevo'], [`${y2}-01-06`, 'Reyes'], [sumar(p, -2), 'Viernes Santo'], [sumar(p, 1), 'Lunes de Pascua'], [`${y2}-05-01`, 'Fiesta del Trabajo'], [`${y2}-06-24`, 'Sant Joan'], [`${y2}-08-15`, 'Asunción']];
  return lista.filter(([f]) => f >= ini && f <= fin);
}
// rango de fechas del curso: las de la tabla de cursos o, si faltan, de septiembre a agosto según el nombre («2026.27»)
export function rangoCurso(curso) {
  if (curso.fecha_inicio && curso.fecha_fin) return [curso.fecha_inicio, curso.fecha_fin];
  const y = Number((curso.nombre || '').slice(0, 4)) || new Date().getFullYear();
  return [`${y}-09-01`, `${y + 1}-08-31`];
}

// «Ver como» (capa): quien edita elige; los demás solo ven la del equipo o la de familias
const verComoDe = (ctx) => (ctx.edita('ac_calendario') ? leerV('calendario.ver', 'todo') : (leerV('calendario.ver', 'equipo') === 'familias' ? 'familias' : 'equipo'));
// marcas de día + eventos (como marcas por día) visibles en esa capa
async function cargarCapas(ctx, curso) {
  const verComo = verComoDe(ctx);
  const [dias, evs] = await Promise.all([api.calendarioDias(curso.id), api.calendarioEventos(curso.id)]);
  const eventos = evs.filter((e) => visibleEn(e, verComo));
  return { verComo, eventos, dias: [...dias.filter((m) => visibleEn(m, verComo)), ...eventosComoMarcas(eventos)] };
}

export async function renderCalendario(view, ctx) {
  const editor = ctx.edita('ac_calendario');
  const veCumples = ctx.veAlgo('ac_alumnos') || ctx.veAlgo('ac_grupos');
  const VISTAS_CAL = [['curso', 'Calendario del curso'], ...(veCumples ? [['cumples', '🎂 Cumpleaños']] : []), ['talleres', '🎨 Talleres'], ['google', 'Google Calendar']];
  vistaCal = leerV('calendario.vista', 'curso'); if (!VISTAS_CAL.some(([k]) => k === vistaCal)) vistaCal = 'curso';
  const curso = ctx.cursoActual();
  const cuerpo = h('div', { class: 'ac-cal-cuerpo' });
  const seg = h('div', { class: 'segmented', role: 'tablist' }, VISTAS_CAL.map(([k, l]) =>
    h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'data-vista': k, 'aria-selected': String(vistaCal === k), onclick: () => { vistaCal = k; guardarV('calendario.vista', k); seg.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.vista === k))); pintar(); } }, l)));
  clear(view, h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, `Calendario · ${curso.nombre}`)), h('div', { class: 'section-actions' }, seg)), cuerpo);
  async function pintar() {
    if (vistaCal === 'google') { clear(cuerpo, googleCalendar()); return; }
    clear(cuerpo, cargando());
    try {
      if (vistaCal === 'cumples') {
        const porDia = async () => { const m = new Map(); for (const d of (await cargarCapas(ctx, curso)).dias) (m.get(d.fecha) || m.set(d.fecha, []).get(d.fecha)).push(d); return m; };
        const estilo = (tipo) => ({ color: COLOR[tipo] || '#888', nombre: NOMBRE[tipo] || tipo });
        clear(cuerpo, await vistaCumpleanos({ curso, editor, capas: porDia, estilo, nuevoEvento: (f) => formularioEvento({ curso, f0: f, alGuardar: pintar }), editarEvento: (ev) => formularioEvento({ curso, ev, alGuardar: pintar }) }));
      } else if (vistaCal === 'talleres') clear(cuerpo, await vistaTalleres(ctx, curso, rangoCurso(curso)));
      else clear(cuerpo, ...(await calendarioCurso(ctx, curso, pintar)).childNodes);
    } catch (ex) { clear(cuerpo, h('div', { class: 'banner error', role: 'alert' }, 'No se ha podido cargar el calendario: ', ex.message)); }
  }
  await pintar();
}

// ---------- pestaña Google Calendar ----------
function googleCalendar() {
  const src = encodeURIComponent(GOOGLE_CALENDAR);
  const url = `https://calendar.google.com/calendar/embed?src=${src}&ctz=Europe%2FMadrid&hl=es&mode=MONTH&showTitle=0&showPrint=0&showTz=0&wkst=2`;
  return h('div', { class: 'ac-gcal' },
    h('div', { class: 'small muted' }, `Calendario de Google de ${GOOGLE_CALENDAR}. Solo se ve si has iniciado sesión en Google en este navegador con una cuenta que tenga acceso, o si el calendario está compartido como público.`,
      ' ', h('a', { href: `https://calendar.google.com/calendar/u/0/r?cid=${src}`, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir en Google Calendar ↗')),
    h('iframe', { class: 'ac-gcal-marco', src: url, title: 'Google Calendar de la academia', loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade' }));
}

// ---------- pestaña Calendario del curso ----------
async function calendarioCurso(ctx, curso, repintar) {
  const editor = ctx.edita('ac_calendario');
  const [ini, fin] = rangoCurso(curso);
  const { verComo, dias } = await cargarCapas(ctx, curso); // marcas de día + eventos (cada día de un evento es una marca con _ev)
  const nuevoEvento = (f0 = '') => formularioEvento({ curso, f0, alGuardar: () => { api.invalidar(); repintar(); } });
  const editarEvento = (ev) => formularioEvento({ curso, ev, alGuardar: () => { api.invalidar(); repintar(); } });
  const cole = await cargarColegios(ini, fin);
  const nombreCole = Object.fromEntries(cole.colegios.map((c) => [c.id, cortoCole(c.nombre)]));
  const coleDia = new Map(); // fecha -> [{colegio, motivo}]
  for (const x of cole.dias) if (x.estado !== 'propuesto') (coleDia.get(x.fecha) || coleDia.set(x.fecha, []).get(x.fecha)).push({ n: nombreCole[x.colegio_id] || '?', motivo: x.motivo });
  const colePropuestos = cole.dias.filter((x) => x.estado === 'propuesto').length;
  const textoCole = (f) => (coleDia.get(f) || []).map((x) => `${x.n}${x.motivo ? ' (' + x.motivo + ')' : ''}`).join(', ');
  const prioridad = Object.fromEntries(TIPOS.map(([k], i) => [k, i]));
  const marcas = new Map(); // fecha -> [marca], la más importante primero
  for (const d of dias) (marcas.get(d.fecha) || marcas.set(d.fecha, []).get(d.fecha)).push(d);
  for (const l of marcas.values()) l.sort((a, b) => (prioridad[a.tipo] ?? 99) - (prioridad[b.tipo] ?? 99));
  const recargar = () => { api.invalidar(); repintar(); };
  let ultimo = null; // último día pulsado (para marcar un rango con Mayús)

  const sinClase = (f) => (marcas.get(f) || []).some((m) => SIN_CLASE.includes(m.tipo));
  // periodo de clases: desde el primer «Comienzo de clases» (o el inicio del curso) hasta el 30 de junio
  const iniClases = dias.filter((d) => d.tipo === 'inicio_clases' && d.fecha >= ini).map((d) => d.fecha).sort()[0] || ini;
  const finClases = `${Number(ini.slice(0, 4)) + 1}-06-30` < fin ? `${Number(ini.slice(0, 4)) + 1}-06-30` : fin;
  const conClase = (f) => { const dsem = (aFecha(f).getUTCDay() + 6) % 7; return dsem < 5 && f >= iniClases && f <= finClases && !sinClase(f); };
  const hoyF = iso(new Date(Date.now() - new Date().getTimezoneOffset() * 60000));
  const todos = rango(ini, fin);
  const cuentaTipo = (t) => { const l = dias.filter((d) => d.tipo === t && d.fecha >= ini && d.fecha <= fin); return esMarcaEvento(t) ? new Set(l.map((d) => d._ev.id)).size : l.length; }; // un evento de varios días cuenta una vez
  const textoMarcas = (f) => (marcas.get(f) || []).map((m) => `${NOMBRE[m.tipo] || m.tipo}${m.nombre ? ': ' + m.nombre : ''}`).join(' · ');

  function mes(y, m) {
    const primero = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const nDias = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const offset = (aFecha(primero).getUTCDay() + 6) % 7;
    const celdas = [];
    for (let i = 0; i < offset; i++) celdas.push(h('span', { class: 'ac-ano-v' }));
    let lectivos = 0;
    for (let d = 1; d <= nDias; d++) {
      const f = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const fuera = f < ini || f > fin; const mk = marcas.get(f) || []; const dsem = (aFecha(f).getUTCDay() + 6) % 7;
      if (!fuera && conClase(f)) lectivos++;
      const estilo = mk.length ? `--c:${COLOR[mk[0].tipo] || '#888'}${mk[1] ? `;--c2:${COLOR[mk[1].tipo] || '#888'}` : ''}` : null;
      celdas.push(h('button', { type: 'button', class: 'ac-ano-d' + (f === hoyF ? ' hoy' : '') + (dsem >= 5 ? ' fin' : '') + (mk.length ? ' marcado' : '') + (mk[1] ? ' doble' : '') + (fuera ? ' fuera' : '') + (coleDia.has(f) ? ' cole' : ''), 'data-fecha': f, disabled: fuera || null,
        'aria-current': f === hoyF ? 'date' : null, style: estilo, title: [f === hoyF ? 'Hoy' : '', largo(f), mk.length ? textoMarcas(f) : '', coleDia.has(f) ? `🏫 Sin cole: ${textoCole(f)}` : ''].filter(Boolean).join(' · '),
        onclick: (e) => { if (e.shiftKey && ultimo && ultimo !== f) abrirDia(ultimo < f ? ultimo : f, ultimo < f ? f : ultimo); else { ultimo = f; abrirDia(f, f); } } }, String(d)));
    }
    return h('div', { class: 'ac-ano-mes card' }, h('h3', {}, `${MESES[m]} ${y}`, h('span', { class: 'small muted' }, `${lectivos} días con clase`)),
      h('div', { class: 'ac-ano-sem' }, DIAS_SEM.map((x) => h('span', {}, x))), h('div', { class: 'ac-ano-dias' }, celdas));
  }

  const meses = [];
  for (let y = Number(ini.slice(0, 4)), m = Number(ini.slice(5, 7)) - 1; `${y}-${String(m + 1).padStart(2, '0')}` <= fin.slice(0, 7); m++) { if (m > 11) { m = 0; y++; } meses.push(mes(y, m)); if (meses.length > 14) break; }

  // lista de días marcados: los consecutivos (saltando fines de semana) con el mismo tipo y nombre se juntan
  const marcados = dias.filter((d) => d.fecha >= ini && d.fecha <= fin).sort((a, b) => a.tipo.localeCompare(b.tipo) || (a.nombre || '').localeCompare(b.nombre || '') || a.fecha.localeCompare(b.fecha));
  const siguiente = (f) => { let n = sumar(f, 1); while (((aFecha(n).getUTCDay() + 6) % 7) >= 5) n = sumar(n, 1); return n; };
  const tramos = [];
  for (const d of marcados) {
    const t = tramos[tramos.length - 1];
    if (t && t.tipo === d.tipo && (t.nombre || '') === (d.nombre || '') && t.audiencia === d.audiencia && t.ev?.id === d._ev?.id && (t.centro || null) === ((d._ev ? d._ev.centro_id : d.centro_id) || null) && (sumar(t.hasta, 1) === d.fecha || (d.tipo !== 'festivo' && siguiente(t.hasta) === d.fecha && d.fecha > t.hasta))) t.hasta = d.fecha;
    else tramos.push({ desde: d.fecha, hasta: d.fecha, tipo: d.tipo, nombre: d.nombre, audiencia: d.audiencia, ev: d._ev, centro: (d._ev ? d._ev.centro_id : d.centro_id) || null });
  }
  tramos.sort((a, b) => a.desde.localeCompare(b.desde) || (prioridad[a.tipo] ?? 99) - (prioridad[b.tipo] ?? 99));

  function abrirDia(desde, hasta) {
    if (!editor) return;
    const d = drawer({ titulo: desde === hasta ? largo(desde) : `${corto(desde)} → ${corto(hasta)}`, ancho: 460 });
    const existentes = desde === hasta ? marcas.get(desde) || [] : [];
    const marcasDia = existentes.filter((m) => !m._ev); // las de eventos se editan con su propio formulario
    const centroIni = marcasDia.length ? (marcasDia[0].centro_id || '') : undefined;
    const F = { tipo: sel([['', 'Quitar todas las marcas de estos días'], ...TIPOS.map(([k, n]) => [k, n])], marcasDia[0]?.tipo || 'festivo', {}), nombre: txt(marcasDia[0]?.nombre || '', { placeholder: 'Navidad, puente, Open day…' }), desde: fecha(desde), hasta: fecha(hasta), aud: sel(AUDIENCIAS, marcasDia[0]?.audiencia || 'familias', {}),
      lv: h('input', { type: 'checkbox', checked: desde !== hasta }), centro: selCentro(centroIni) };
    const cajaEx = h('div');
    const quitarEvento = async (ev) => {
      if (!await confirmar({ titulo: 'Borrar evento', texto: `Se borrará «${ev.titulo}»${ev.fecha_fin ? ' (todos sus días)' : ''}.`, ok: 'Borrar', peligro: true })) return;
      try { await api.del('ac_calendario_eventos', ev.id); toast('Evento borrado'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    };
    const pintarEx = () => clear(cajaEx, existentes.length ? h('div', { class: 'form-section' }, h('h3', {}, 'Marcas y eventos de este día'), h('div', { class: 'full' }, existentes.map((m) => h('div', { class: 'ac-fila' },
      h('span', { class: 'ac-punto', style: `background:${COLOR[m.tipo] || '#888'}` }), h('strong', {}, NOMBRE[m.tipo] || m.tipo), etiquetaCentro(m._ev ? m._ev.centro_id : m.centro_id), h('span', { class: 'muted small' }, m._ev ? [m.nombre, horaEvento(m._ev)].filter(Boolean).join(' · ') : (m.nombre || '')),
      m._ev ? h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); editarEvento(m._ev); } }, 'Editar') : null,
      h('button', { class: 'btn small ghost', type: 'button', onclick: m._ev ? () => quitarEvento(m._ev) : async () => { try { await api.delMany('ac_calendario_marcas', [m.id]); toast('Marca quitada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar')))))
      : null);
    pintarEx();
    d.cuerpo.append(cajaEx, h('div', { class: 'form-section' }, h('h3', {}, marcasDia.length ? 'Añadir o cambiar una marca' : 'Marcar'), campo('Qué es', F.tipo, { full: true }), campo('Nombre', F.nombre, { full: true }), ...(api.centrosLista().length > 1 ? [campo('Calendario', F.centro, { full: true })] : []), campo('Quién lo ve', F.aud, { full: true }), campo('Desde', F.desde), campo('Hasta', F.hasta),
      h('label', { class: 'check full' }, F.lv, ' Solo de lunes a viernes (para camps y semanas temáticas)')),
      h('div', { class: 'small muted' }, 'Si ya hay una marca del mismo tipo ese día se actualiza. Para varios días seguidos cambia «Hasta» o usa Mayús + clic en el calendario.'),
      h('div', { class: 'form-section' }, h('h3', {}, 'Formación, evento o hito'), h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); nuevoEvento(desde); } }, desde === hasta ? '＋ Crear un evento este día' : '＋ Crear un evento desde el ' + corto(desde))));
    const guardar = guardarBoton('Guardar', async () => {
      const a = F.desde.value; const b = F.hasta.value || a;
      if (!a || b < a) { toast('Revisa las fechas: «Hasta» no puede ser anterior a «Desde».', 'error'); return; }
      let fs = rango(a, b); if (fs.length > 400) { toast('Demasiados días de golpe.', 'error'); return; }
      if (F.lv.checked && a !== b) fs = fs.filter((f) => ((aFecha(f).getUTCDay() + 6) % 7) < 5);
      try {
        const cen = F.centro.value || null; // el calendario elegido (vacío = común a todos los centros)
        if (!F.tipo.value) { const ids = fs.flatMap((f) => (marcas.get(f) || []).filter((m) => !m._ev && (m.centro_id || null) === cen).map((m) => m.id)); if (ids.length) await api.delMany('ac_calendario_marcas', ids); }
        else await api.insMany('ac_calendario_marcas', fs.map((f) => ({ curso_id: curso.id, fecha: f, tipo: F.tipo.value, nombre: F.nombre.value.trim() || null, audiencia: F.aud.value, centro_id: cen })), { onConflict: 'curso_id,fecha,tipo,centro_id' });
        toast('Calendario guardado'); d.cerrar(); recargar();
      } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    d.pie.append(h('span'), guardar);
  }

  // enlaces .ics (Google/Apple/Outlook) para el equipo y para las familias: se actualizan solos; quien tiene el enlace ve solo esa capa
  async function enlaces() {
    const d = drawer({ titulo: 'Enlaces para suscribirse al calendario', ancho: 560 });
    const caja = h('div');
    const nombre = txt('', { placeholder: 'p. ej. Familias 2026-27' });
    const tipo = sel([['familias', 'Familias (solo marcas «Equipo y familias»)'], ['equipo', 'Equipo (marcas del equipo y de familias)']], 'familias', {});
    const cenF = selCentro(); // el enlace enseña el calendario de ese centro y lo común (vacío = los dos centros)
    const nomCen = (id) => (id ? nombreCentro(api.centrosLista().find((c) => c.id === id)) : 'los dos centros');
    async function pintarLista() {
      let qf = supabase.from('ac_calendario_feeds').select('*').order('created_at'); if (api.centroActual()) qf = qf.or(`centro_id.is.null,centro_id.eq.${api.centroActual()}`);
      const { data, error } = await qf;
      if (error) { clear(caja, h('div', { class: 'banner error' }, error.message)); return; }
      clear(caja, (data || []).length ? data.map((f) => h('div', { class: 'form-section' }, h('strong', {}, f.nombre), h('span', { class: 'small muted' }, ` · ${f.audiencia === 'equipo' ? 'Equipo' : 'Familias'} · ${nomCen(f.centro_id)}`),
        h('input', { type: 'text', readonly: true, value: urlIcs(f.token), style: 'width:100%', onfocus: (e) => e.target.select() }),
        h('div', { class: 'section-actions' },
          h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(urlIcs(f.token)); toast('Enlace copiado'); } catch { window.prompt('Copia el enlace:', urlIcs(f.token)); } } }, 'Copiar'),
          h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { if (!await confirmar({ titulo: 'Quitar enlace', texto: 'Quien lo tenga dejará de recibir el calendario. Los calendarios ya suscritos se quedan sin actualizar.', ok: 'Quitar' })) return; const r = await supabase.from('ac_calendario_feeds').delete().eq('id', f.id); if (r.error) toast(r.error.message, 'error'); else pintarLista(); } }, 'Quitar enlace')))) : h('p', { class: 'muted small' }, 'Todavía no hay enlaces.'));
    }
    d.cuerpo.append(h('p', { class: 'small muted' }, 'Crea un enlace por capa y compártelo (con las familias o el equipo). Se añade una sola vez a Google Calendar, Apple Calendar u Outlook y se actualiza solo. Lo que marques como «Solo yo» nunca sale en estos enlaces.'),
      h('div', { class: 'form-section' }, campo('Nombre del enlace', nombre, { full: true }), campo('Qué enseña', tipo, { full: true }), ...(api.centrosLista().length > 1 ? [campo('De qué centro', cenF, { full: true })] : []),
        h('button', { class: 'btn primary small', type: 'button', onclick: async () => { const n = nombre.value.trim(); if (!n) { toast('Ponle un nombre al enlace.', 'error'); return; } const r = await supabase.from('ac_calendario_feeds').insert({ nombre: n, audiencia: tipo.value, centro_id: cenF.value || null }); if (r.error) toast(r.error.message, 'error'); else { nombre.value = ''; pintarLista(); } } }, 'Crear enlace')), caja);
    d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'));
    pintarLista();
  }

  async function anadirHabituales() {
    const nuevos = festivosHabituales(ini, fin).filter(([f]) => !(marcas.get(f) || []).some((m) => m.tipo === 'festivo'));
    if (!nuevos.length) { toast('Los festivos habituales ya están marcados.'); return; }
    if (!await confirmar({ titulo: 'Añadir festivos habituales', texto: `Se marcarán ${nuevos.length} festivos de Cataluña (${nuevos.map(([f]) => corto(f)).join(', ')}). No se tocan las marcas que ya tienes. Los festivos locales de tu municipio añádelos a mano. Revisa las fechas del curso.`, ok: 'Añadir' })) return;
    // son los de Cataluña: van al calendario de Montcada (nunca comunes ni a Alcantarilla)
    const cat = api.centrosLista().find((c) => /montcada/i.test(c.nombre || ''));
    try { await api.insMany('ac_calendario_marcas', nuevos.map(([f, n]) => ({ curso_id: curso.id, fecha: f, tipo: 'festivo', nombre: n, centro_id: cat ? cat.id : (api.centroActual() || null) })), { onConflict: 'curso_id,fecha,tipo,centro_id', ignorar: true }); toast('Festivos añadidos'); recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }

  const leyenda = h('div', { class: 'ac-leyenda small' }, [...TIPOS, ...TIPOS_EVENTO.map(([k, n, c]) => [claveMarca(k), n, c])].map(([k, n, c]) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${c}` }), `${n} (${cuentaTipo(k)})`)), h('span', { class: 'muted' }, `Días con clase (L–V): ${todos.filter(conClase).length}`));
  // días de clase de cada día de la semana (sin festivos, vacaciones, días sin clase ni camps)
  const porDsem = [0, 0, 0, 0, 0]; for (const f of todos) if (conClase(f)) porDsem[(aFecha(f).getUTCDay() + 6) % 7]++;
  const diasClase = h('div', { class: 'ac-dias-clase small', title: `Del ${corto(iniClases)} al ${corto(finClases)}, sin los días marcados como festivo, vacaciones, sin clase o camp` },
    h('strong', {}, 'Días de clase: '), ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].map((n, i) => h('span', { class: 'ac-dc' }, `${n} `, h('b', {}, String(porDsem[i])))),
    h('span', { class: 'muted' }, `= ${porDsem.reduce((a, b) => a + b, 0)} (del ${corto(iniClases)} al ${corto(finClases)})`));
  // lista resumida: una línea por mes, cada tramo es una etiqueta pequeña (día + nombre); clic para editarlo
  const porMes = new Map();
  for (const t of tramos) { const k = t.desde.slice(0, 7); (porMes.get(k) || porMes.set(k, []).get(k)).push(t); }
  const etiquetaTramo = (t) => {
    const dia = t.desde === t.hasta ? String(Number(t.desde.slice(8))) : (t.desde.slice(0, 7) === t.hasta.slice(0, 7) ? `${Number(t.desde.slice(8))}–${Number(t.hasta.slice(8))}` : `${Number(t.desde.slice(8))}/${Number(t.desde.slice(5, 7))}–${Number(t.hasta.slice(8))}/${Number(t.hasta.slice(5, 7))}`);
    return h('span', { class: 'ac-chip' + (editor ? ' clic' : ''), title: `${NOMBRE[t.tipo] || t.tipo}${t.desde === t.hasta ? '' : ' · ' + corto(t.desde) + ' → ' + corto(t.hasta)}`, onclick: editor ? () => (t.ev ? editarEvento(t.ev) : abrirDia(t.desde, t.hasta)) : null },
      h('span', { class: 'ac-punto', style: `background:${COLOR[t.tipo] || '#888'}` }), h('b', {}, dia), ' ', t.nombre || NOMBRE[t.tipo] || t.tipo, etiquetaCentro(t.centro), t.ev && horaEvento(t.ev) ? h('small', { class: 'muted' }, ` ${horaEvento(t.ev)}`) : null, t.audiencia && t.audiencia !== 'familias' ? h('span', { class: 'muted', title: t.audiencia === 'interno' ? 'Solo administración' : 'Solo el equipo' }, t.audiencia === 'interno' ? ' 🔒' : ' 👥') : null);
  };
  // separada en Festivos / Eventos / Formaciones: cada grupo con una línea por mes
  const grupoDe = (tipo) => GRUPOS_LISTA.findIndex(([, ts]) => ts.includes(tipo));
  const bloqueGrupo = (gi) => {
    const pm = new Map();
    for (const [k, ts] of porMes) { const l = ts.filter((t) => (grupoDe(t.tipo) < 0 ? 1 : grupoDe(t.tipo)) === gi); if (l.length) pm.set(k, l); }
    if (!pm.size) return null;
    const n = [...pm.values()].reduce((a, l) => a + l.length, 0);
    return h('div', { class: 'ac-lista-grupo' }, h('h4', { class: 'ac-lista-gtit' }, `${GRUPOS_LISTA[gi][0]} (${n})`),
      [...pm.entries()].map(([k, ts]) => h('div', { class: 'ac-mes-fila' }, h('span', { class: 'ac-mes-n' }, `${MESES[Number(k.slice(5)) - 1].slice(0, 3)} ${k.slice(2, 4)}`), h('span', { class: 'ac-mes-c' }, ts.map(etiquetaTramo)))));
  };
  const lista = h('div', { class: 'card ac-ano-lista compacta' }, h('h3', { class: 'sub-titulo' }, 'Días marcados'),
    tramos.length ? GRUPOS_LISTA.map((_, gi) => bloqueGrupo(gi)).filter(Boolean)
      : h('div', { class: 'muted small' }, 'Todavía no hay días marcados. Pulsa un día del calendario para marcarlo.'));
  const raiz = h('div', { style: 'display:flex; flex-direction:column; gap:8px' });
  const misEv = await tarjetaMisEventos(ctx, curso, () => { api.invalidar(); repintar(); }).catch(() => null); if (misEv) raiz.append(misEv); // lo asignado a quien ha entrado (formaciones: «He asistido»)
  raiz.append(h('div', { class: 'section-actions' }, h('span', { class: 'small muted' }, `${corto(ini)} ${ini.slice(0, 4)} – ${corto(fin)} ${fin.slice(0, 4)}`),
      h('label', { class: 'small' }, 'Ver como: ', sel(VISTAS.filter((v) => editor || v[2] > 0).map(([k, n]) => [k, n]), verComo, { onchange: (e) => { guardarV('calendario.ver', e.target.value); repintar(); } })),
      editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => nuevoEvento() }, '＋ Nuevo evento') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => gestionarColegios({ colegios: cole.colegios, ini, fin, alCerrar: recargar }) }, 'Colegios de referencia') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => enlaces() }, 'Enlaces para suscribirse') : null, editor ? h('button', { class: 'btn small', type: 'button', onclick: anadirHabituales }, 'Añadir festivos habituales') : null),
    editor ? h('div', { class: 'small muted' }, 'Clic en un día para marcarlo; Mayús + clic en otro día marca el rango. Un día puede tener varias marcas (el color grande es la más importante, la franja de abajo es la segunda).') : null, leyenda, diasClase, editor && colePropuestos ? h('div', { class: 'banner warn small' }, `🏫 Hay ${colePropuestos} días sin cole de los colegios de referencia propuestos por validar. `, h('button', { class: 'btn small', type: 'button', onclick: () => gestionarColegios({ colegios: cole.colegios, ini, fin, alCerrar: recargar }) }, 'Revisarlos')) : null, h('div', { class: 'ac-ano' }, meses), lista);
  for (const n of [...raiz.childNodes]) if (n.nodeType === 3 && n.textContent === 'null') n.remove(); // append(null) escribe «null»
  return raiz;
}
