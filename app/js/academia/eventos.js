// Eventos del calendario: formaciones, eventos e hitos (tabla ac_calendario_eventos).
// Se diferencian de las «marcas» de día (festivo, vacaciones…) en que pueden ser varios el mismo día y llevan hora, lugar y descripción.
// Este módulo guarda el formulario de alta/edición y convierte los eventos en marcas por día para que se pinten junto a las demás.
import { h, clear, toast, confirmar, hoyISO } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, area, fecha, drawer, guardarBoton, hhmm, selCentro } from './kit.js';

// [clave en la tabla, nombre, color]. En el calendario se pintan con el prefijo «ev_» para no chocar con la marca antigua «evento».
export const TIPOS_EVENTO = [
  ['formacion', 'Formación', '#0f766e'],
  ['evento', 'Evento', '#7c3aed'],
  ['hito', 'Hito', '#c2410c'],
];
export const AUDIENCIAS_EVENTO = [['equipo', 'Solo el equipo (profes)'], ['familias', 'Equipo y familias'], ['interno', 'Solo yo (administración)']];
export const claveMarca = (tipo) => `ev_${tipo}`;
export const esMarcaEvento = (tipo) => String(tipo).startsWith('ev_');
export const NOMBRE_EVENTO = Object.fromEntries(TIPOS_EVENTO.map(([k, n]) => [claveMarca(k), n]));
export const COLOR_EVENTO = Object.fromEntries(TIPOS_EVENTO.map(([k, , c]) => [claveMarca(k), c]));

const iso = (d) => d.toISOString().slice(0, 10);
const sumar = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

// días que ocupa un evento (como mucho 400, para no colgar la pantalla con un error de fechas)
export function diasDeEvento(ev) {
  const out = []; const fin = ev.fecha_fin || ev.fecha;
  for (let d = ev.fecha, i = 0; d <= fin && i < 400; d = sumar(d, 1), i++) out.push(d);
  return out;
}
// eventos -> una marca por día (misma forma que las filas de ac_calendario_marcas, más _ev con el evento original)
export function eventosComoMarcas(eventos) {
  return eventos.flatMap((ev) => diasDeEvento(ev).map((f) => ({ fecha: f, tipo: claveMarca(ev.tipo), nombre: ev.titulo, audiencia: ev.audiencia, _ev: ev })));
}
// «11:00–13:00 · Formación de Teens», para listas y etiquetas
export const horaEvento = (ev) => (ev.hora_inicio ? `${hhmm(ev.hora_inicio)}${ev.hora_fin ? '–' + hhmm(ev.hora_fin) : ''}` : '');

const hora = (valor) => h('input', { type: 'time', value: hhmm(valor) });

// Formulario de evento en un panel lateral. ev = evento a editar (o nada para uno nuevo); f0 = fecha por defecto del nuevo.
export function formularioEvento({ curso, ev = null, f0 = '', tipo0 = 'evento', alGuardar }) {
  const d = drawer({ titulo: ev ? 'Editar evento' : tipo0 === 'formacion' ? 'Nueva formación' : 'Nuevo evento', ancho: 480 });
  const F = {
    tipo: sel(TIPOS_EVENTO.map(([k, n]) => [k, n]), ev?.tipo || tipo0),
    titulo: txt(ev?.titulo || '', { placeholder: 'Formación de primeros auxilios, Reunión con el colegio, Apertura de matrícula…', maxlength: 120 }),
    desde: fecha(ev?.fecha || f0), hasta: fecha(ev?.fecha_fin || ''),
    ini: hora(ev?.hora_inicio), fin: hora(ev?.hora_fin),
    lugar: txt(ev?.lugar || '', { placeholder: 'Opcional' }),
    nota: area(ev?.descripcion || '', { placeholder: 'Opcional', rows: 4 }),
    aud: sel(AUDIENCIAS_EVENTO, ev?.audiencia || 'equipo'),
    pide: h('input', { type: 'checkbox', checked: ev ? !!ev.pide_asistencia : false }),
    tareas: h('input', { type: 'checkbox', checked: ev ? ev.en_tareas !== false : true }),
    centro: selCentro(ev ? (ev.centro_id || '') : undefined),
  };
  // a quién se asigna (cada trabajador lo ve en su calendario y, si se pide, marca que ha asistido)
  const cajaAsig = h('div', { class: 'full ac-ev-asig' }, h('span', { class: 'muted small' }, 'Cargando el equipo…'));
  const marcados = new Set(); let antes = [];
  Promise.all([api.usuarios().catch(() => []), ev ? api.eventoAsignados().catch(() => []) : []]).then(([us, asig]) => {
    antes = asig.filter((a) => a.evento_id === ev?.id); antes.forEach((a) => marcados.add(a.profile_id));
    const estado = (id) => { const a = antes.find((x) => x.profile_id === id); return !a || !ev?.pide_asistencia ? null : a.asistio ? h('span', { class: 'pill ok' }, 'Asistió') : h('span', { class: 'pill off' }, 'Sin confirmar'); };
    clear(cajaAsig, us.length ? us.map((u) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', value: u.id, checked: marcados.has(u.id), onchange: (e) => { if (e.target.checked) marcados.add(u.id); else marcados.delete(u.id); } }), ` ${u.nombre || u.email} `, estado(u.id)))
      : h('span', { class: 'muted small' }, 'No hay trabajadores para asignar.'));
  });
  d.cuerpo.append(h('div', { class: 'form-section' },
    campo('Qué es', F.tipo, { full: true }), campo('Título', F.titulo, { full: true, req: true }),
    campo('Desde', F.desde, { req: true }), campo('Hasta (si dura varios días)', F.hasta),
    campo('Hora de inicio', F.ini), campo('Hora de fin', F.fin),
    campo('Lugar', F.lugar, { full: true }), campo('Descripción', F.nota, { full: true }), ...(api.centrosLista().length > 1 ? [campo('Calendario', F.centro, { full: true })] : []), campo('Quién lo ve', F.aud, { full: true }),
    h('label', { class: 'check full' }, F.tareas, ' Mostrarlo también en el calendario de Reuniones y Tareas'),
    h('h3', { class: 'full' }, 'Asignar a trabajadores'), cajaAsig,
    h('label', { class: 'check full' }, F.pide, ' Pedir que confirmen asistencia (cada persona asignada marca «He asistido» en su calendario)')),
  h('div', { class: 'small muted' }, 'Formación: cursos para el equipo. Evento: reuniones, jornadas, actividades. Hito: una fecha importante (apertura de matrícula, entrega de informes…). Sin hora = todo el día.'));
  const guardar = guardarBoton('Guardar', async () => {
    const titulo = F.titulo.value.trim(); const a = F.desde.value; const b = F.hasta.value || null;
    if (!titulo) { toast('Ponle un título al evento.', 'error'); return; }
    if (!a) { toast('Falta la fecha de inicio.', 'error'); return; }
    if (b && b < a) { toast('«Hasta» no puede ser anterior a «Desde».', 'error'); return; }
    if (F.ini.value && F.fin.value && F.fin.value < F.ini.value) { toast('La hora de fin no puede ser anterior a la de inicio.', 'error'); return; }
    const fila = { tipo: F.tipo.value, titulo, fecha: a, fecha_fin: b && b !== a ? b : null, hora_inicio: F.ini.value || null, hora_fin: F.fin.value || null, lugar: F.lugar.value.trim() || null, descripcion: F.nota.value.trim() || null, audiencia: F.aud.value, pide_asistencia: F.pide.checked, en_tareas: F.tareas.checked , centro_id: F.centro.value || null };
    try {
      const guardado = ev ? await api.upd('ac_calendario_eventos', ev.id, fila) : await api.ins('ac_calendario_eventos', { curso_id: curso.id, ...fila });
      const id = ev?.id || guardado?.id;
      const quitar = antes.filter((a) => !marcados.has(a.profile_id)); const poner = [...marcados].filter((p) => !antes.some((a) => a.profile_id === p));
      if (id) { for (const a of quitar) await api.del('ac_evento_asignados', a.id); for (const p of poner) await api.ins('ac_evento_asignados', { evento_id: id, profile_id: p }); }
      toast(ev ? 'Evento guardado' : 'Evento creado'); d.cerrar(); alGuardar?.();
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  });
  const borrar = ev ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
    if (!await confirmar({ titulo: 'Borrar evento', texto: `Se borrará «${ev.titulo}».`, ok: 'Borrar', peligro: true })) return;
    try { await api.del('ac_calendario_eventos', ev.id); toast('Evento borrado'); d.cerrar(); alGuardar?.(); } catch (ex) { toast(ex.message, 'error'); }
  } }, 'Borrar') : h('span');
  d.pie.append(borrar, guardar);
  setTimeout(() => F.titulo.focus(), 30);
  return d;
}

// ---------- «Mis formaciones y eventos»: lo asignado a quien ha entrado, con «He asistido» si se pide ----------
export async function tarjetaMisEventos(ctx, curso, alCambiar) {
  const yo = ctx.state?.perfil?.id; if (!yo) return null;
  const [asig, evs] = await Promise.all([api.eventoAsignados().catch(() => []), api.calendarioEventos(curso.id).catch(() => [])]);
  const mios = asig.filter((a) => a.profile_id === yo).map((a) => ({ a, ev: evs.find((e) => e.id === a.evento_id) })).filter((x) => x.ev).sort((x, y) => x.ev.fecha.localeCompare(y.ev.fecha));
  if (!mios.length) return null;
  const hoy = hoyISO();
  const marcar = async (a, si) => { try { await api.upd('ac_evento_asignados', a.id, { asistio: si, marcado_at: si ? new Date().toISOString() : null }); toast(si ? 'Asistencia marcada' : 'Asistencia quitada'); alCambiar?.(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); } };
  const pend = mios.filter((x) => x.ev.pide_asistencia && !x.a.asistio && x.ev.fecha <= hoy).length;
  return h('div', { class: 'card ac-mis-ev' }, h('h3', { class: 'sub-titulo' }, 'Mis formaciones y eventos', pend ? h('span', { class: 'pill warn', style: 'margin-left:8px' }, `${pend} por confirmar asistencia`) : null),
    h('ul', { class: 'ac-mis-ev-l' }, mios.map(({ a, ev }) => h('li', { class: ev.fecha < hoy ? 'pas' : '' },
      h('span', { class: 'ac-punto', style: `background:${COLOR_EVENTO[claveMarca(ev.tipo)] || '#888'}` }),
      h('strong', {}, ev.titulo), h('span', { class: 'muted small' }, ` · ${ev.fecha.split('-').reverse().join('/')}${horaEvento(ev) ? ' ' + horaEvento(ev) : ''}${ev.lugar ? ' · ' + ev.lugar : ''}`),
      ev.pide_asistencia ? (a.asistio
        ? h('button', { class: 'btn small ghost', type: 'button', title: 'Quitar la marca de asistencia', onclick: () => marcar(a, false) }, '✓ Asistí')
        : h('button', { class: 'btn small primary', type: 'button', disabled: ev.fecha > hoy, title: ev.fecha > hoy ? 'Se podrá marcar el día del evento' : '', onclick: () => marcar(a, true) }, 'He asistido')) : null))));
}

// ---------- calendario del mes con los eventos del calendario global (para Reuniones y Tareas) ----------
// Solo los eventos marcados «en Reuniones y Tareas»; las reuniones que se han llevado al calendario global no se repiten.
export const eventosParaTareas = (evs) => evs.filter((e) => e.en_tareas !== false && !e.reunion_id);
export function eventosPorDia(evs) {
  const m = new Map(); for (const ev of evs) for (const f of diasDeEvento(ev)) (m.get(f) || m.set(f, []).get(f)).push(ev);
  return m;
}
export const puntosEventos = (l) => (l?.length ? h('span', { class: 'ac-mini-ev' }, l.slice(0, 3).map((ev) => h('i', { style: `background:${COLOR_EVENTO[claveMarca(ev.tipo)] || '#888'}` }))) : null);
export const tituloEventos = (l) => (l || []).map((ev) => `${NOMBRE_EVENTO[claveMarca(ev.tipo)] || ev.tipo}: ${ev.titulo}${horaEvento(ev) ? ' ' + horaEvento(ev) : ''}`).join('\n');
export function miniCalendarioGlobal(evs, estado = {}) {
  const porDia = eventosPorDia(eventosParaTareas(evs)); const hoy = hoyISO();
  if (!estado.mes) estado.mes = hoy.slice(0, 7);
  const caja = h('div', { class: 'card ac-mini ac-mini-global' });
  const pintar = () => {
    const [y, m] = estado.mes.split('-').map(Number);
    const off = (new Date(y, m - 1, 1).getDay() + 6) % 7; const celdas = [];
    for (let i = 0; i < off; i++) celdas.push(h('span', { class: 'ac-mini-d fuera' }));
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const f = `${estado.mes}-${String(d).padStart(2, '0')}`; const l = porDia.get(f);
      celdas.push(h('span', { class: `ac-mini-d${f === hoy ? ' hoy' : ''}${l ? ' con-ev' : ''}`, title: l ? tituloEventos(l) : '' }, String(d), puntosEventos(l)));
    }
    const delMes = [...porDia.entries()].filter(([f]) => f.startsWith(estado.mes)).sort();
    const vistos = new Set(); const lista = [];
    for (const [f, l] of delMes) for (const ev of l) if (!vistos.has(ev.id)) { vistos.add(ev.id); lista.push([f, ev]); }
    const nombre = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const mover = (n) => { const dd = new Date(y, m - 1 + n, 1); estado.mes = `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, '0')}`; pintar(); };
    clear(caja, h('div', { class: 'ac-mini-h' }, h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, '◀'),
      h('span', {}, 'Calendario · ', nombre.charAt(0).toUpperCase() + nombre.slice(1)), h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, '▶')),
    h('div', { class: 'ac-mini-g' }, ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => h('span', { class: 'ac-mini-dow' }, x)), celdas),
    lista.length ? h('ul', { class: 'ac-mini-lista small' }, lista.map(([f, ev]) => h('li', {}, h('span', { class: 'ac-punto', style: `background:${COLOR_EVENTO[claveMarca(ev.tipo)] || '#888'}` }), h('b', {}, `${Number(f.slice(8))} `), ev.titulo, horaEvento(ev) ? h('span', { class: 'muted' }, ` ${horaEvento(ev)}`) : null)))
      : h('div', { class: 'muted small' }, 'Sin formaciones ni eventos este mes.'));
  };
  pintar();
  return caja;
}
