// Eventos del calendario: formaciones, eventos e hitos (tabla ac_calendario_eventos).
// Se diferencian de las «marcas» de día (festivo, vacaciones…) en que pueden ser varios el mismo día y llevan hora, lugar y descripción.
// Este módulo guarda el formulario de alta/edición y convierte los eventos en marcas por día para que se pinten junto a las demás.
import { h, toast, confirmar } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, area, fecha, drawer, guardarBoton, hhmm } from './kit.js';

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
export function formularioEvento({ curso, ev = null, f0 = '', alGuardar }) {
  const d = drawer({ titulo: ev ? 'Editar evento' : 'Nuevo evento', ancho: 480 });
  const F = {
    tipo: sel(TIPOS_EVENTO.map(([k, n]) => [k, n]), ev?.tipo || 'evento'),
    titulo: txt(ev?.titulo || '', { placeholder: 'Formación de primeros auxilios, Reunión con el colegio, Apertura de matrícula…', maxlength: 120 }),
    desde: fecha(ev?.fecha || f0), hasta: fecha(ev?.fecha_fin || ''),
    ini: hora(ev?.hora_inicio), fin: hora(ev?.hora_fin),
    lugar: txt(ev?.lugar || '', { placeholder: 'Opcional' }),
    nota: area(ev?.descripcion || '', { placeholder: 'Opcional', rows: 4 }),
    aud: sel(AUDIENCIAS_EVENTO, ev?.audiencia || 'equipo'),
  };
  d.cuerpo.append(h('div', { class: 'form-section' },
    campo('Qué es', F.tipo, { full: true }), campo('Título', F.titulo, { full: true, req: true }),
    campo('Desde', F.desde, { req: true }), campo('Hasta (si dura varios días)', F.hasta),
    campo('Hora de inicio', F.ini), campo('Hora de fin', F.fin),
    campo('Lugar', F.lugar, { full: true }), campo('Descripción', F.nota, { full: true }), campo('Quién lo ve', F.aud, { full: true })),
  h('div', { class: 'small muted' }, 'Formación: cursos para el equipo. Evento: reuniones, jornadas, actividades. Hito: una fecha importante (apertura de matrícula, entrega de informes…). Sin hora = todo el día.'));
  const guardar = guardarBoton('Guardar', async () => {
    const titulo = F.titulo.value.trim(); const a = F.desde.value; const b = F.hasta.value || null;
    if (!titulo) { toast('Ponle un título al evento.', 'error'); return; }
    if (!a) { toast('Falta la fecha de inicio.', 'error'); return; }
    if (b && b < a) { toast('«Hasta» no puede ser anterior a «Desde».', 'error'); return; }
    if (F.ini.value && F.fin.value && F.fin.value < F.ini.value) { toast('La hora de fin no puede ser anterior a la de inicio.', 'error'); return; }
    const fila = { tipo: F.tipo.value, titulo, fecha: a, fecha_fin: b && b !== a ? b : null, hora_inicio: F.ini.value || null, hora_fin: F.fin.value || null, lugar: F.lugar.value.trim() || null, descripcion: F.nota.value.trim() || null, audiencia: F.aud.value };
    try {
      if (ev) await api.upd('ac_calendario_eventos', ev.id, fila); else await api.ins('ac_calendario_eventos', { curso_id: curso.id, ...fila });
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
