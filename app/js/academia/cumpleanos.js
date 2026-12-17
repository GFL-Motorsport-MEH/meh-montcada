// Cumpleaños de los alumnos, semana a semana: siete columnas (lunes a domingo) con quién cumple años cada día, junto a los festivos,
// eventos e hitos de esa semana (las formaciones no: solo en el calendario). Debajo, una tira con las próximas semanas (cuántos cumpleaños hay en cada una).
// Solo salen los alumnos inscritos con fecha de nacimiento; por defecto solo los menores de 18. Los cumpleaños no salen nunca en los
// enlaces .ics: son datos de niños y solo los ve quien ya puede ver a los alumnos (la base de datos lo decide).
import { h, clear } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import * as api from './api.js';
import { COLORES_NIVEL, nivelNum, iniciales, hhmm } from './kit.js';

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.toISOString().slice(0, 10);
const aFecha = (s) => new Date(`${s}T00:00:00Z`);
const sumar = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const lunesDe = (f) => sumar(f, -((aFecha(f).getUTCDay() + 6) % 7));
const corto = (f) => aFecha(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
const bisiesto = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// Día en que se celebra el cumpleaños de una fecha de nacimiento en un año. El 29 de febrero se celebra el 28 en los años que no son bisiestos.
export function cumpleEnAnio(fnac, y) {
  const mes = fnac.slice(5, 7); let dia = fnac.slice(8, 10);
  if (mes === '02' && dia === '29' && !bisiesto(y)) dia = '28';
  return `${y}-${mes}-${dia}`;
}
// cumpleaños entre dos fechas (incluidas): Map fecha -> [{ a: alumno, edad: años que cumple }]
export function cumplesEntre(alumnos, desde, hasta, { adultos = false } = {}) {
  const out = new Map();
  for (const a of alumnos) {
    if (!a.fecha_nacimiento) continue;
    const nac = Number(a.fecha_nacimiento.slice(0, 4));
    for (let y = Number(desde.slice(0, 4)); y <= Number(hasta.slice(0, 4)); y++) {
      const f = cumpleEnAnio(a.fecha_nacimiento, y);
      const edad = y - nac;
      if (f < desde || f > hasta || edad < 0 || (!adultos && edad >= 18)) continue;
      (out.get(f) || out.set(f, []).get(f)).push({ a, edad });
    }
  }
  for (const l of out.values()) l.sort((x, y) => `${x.a.apellidos} ${x.a.nombre}`.localeCompare(`${y.a.apellidos} ${y.a.nombre}`, 'es'));
  return out;
}
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const rangoTexto = (lun) => {
  const dom = sumar(lun, 6); const a = aFecha(lun); const b = aFecha(dom);
  const y = b.getUTCFullYear();
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()} – ${corto(dom)} ${y}` : `${corto(lun)} – ${corto(dom)} ${y}`;
};

let semana = null; // lunes de la semana que se está viendo (se conserva al cambiar de pestaña y volver)

// capas() -> Map fecha -> [marcas] (festivos, vacaciones, eventos…; ya filtradas por «Ver como»)
// estilo(tipo) -> { color, nombre } de una marca; nuevoEvento(fecha) / editarEvento(ev) abren el formulario (solo si se puede editar)
export async function vistaCumpleanos({ curso, editor, capas, estilo, nuevoEvento, editarEvento }) {
  const [todos, porAlumno, marcas] = await Promise.all([api.alumnos(), api.gruposDeAlumnos(curso.id).catch(() => new Map()), capas()]);
  const inscritos = todos.filter((a) => a.estado === 'inscrito');
  const sinFecha = inscritos.filter((a) => !a.fecha_nacimiento).length;
  const alumnos = inscritos.filter((a) => a.fecha_nacimiento);
  let adultos = leerV('calendario.cumple.adultos', '0') === '1';
  if (!semana) semana = lunesDe(hoyISO());
  const caja = h('div', { class: 'ac-cum' });

  function tarjeta({ a, edad }) {
    const [bg, fg] = COLORES_NIVEL[nivelNum(a.nivel)] || ['#e5e7eb', '#374151'];
    const grupo = (porAlumno.get(a.id) || [])[0];
    return h('div', { class: 'ac-cum-cumple', style: `--bg:${bg};--fg:${fg}`, title: [`${a.nombre} ${a.apellidos}`, `cumple ${edad} años`, a.nivel, grupo?.nombre].filter(Boolean).join(' · ') },
      h('span', { class: 'ac-cum-av' }, iniciales(`${a.nombre} ${a.apellidos}`)),
      h('span', { class: 'ac-cum-txt' }, h('b', {}, `${a.nombre} ${a.apellidos}`.trim()), h('small', {}, `🎂 ${edad} años`, grupo ? ` · ${grupo.nombre}` : a.nivel ? ` · ${a.nivel}` : '')));
  }
  function marcaDia(m) {
    const e = estilo(m.tipo);
    return h('div', { class: 'ac-cum-marca', style: `--c:${e.color}`, title: e.nombre }, m.nombre || e.nombre);
  }
  function eventoDia(ev) {
    const e = estilo(`ev_${ev.tipo}`);
    const detalle = [e.nombre, ev.hora_inicio ? `${hhmm(ev.hora_inicio)}${ev.hora_fin ? '–' + hhmm(ev.hora_fin) : ''}` : 'todo el día', ev.lugar, ev.descripcion].filter(Boolean).join(' · ');
    return h(editor ? 'button' : 'div', { class: 'ac-cum-ev' + (editor ? ' clic' : ''), type: editor ? 'button' : null, style: `--c:${e.color}`, title: detalle, onclick: editor ? () => editarEvento(ev) : null },
      ev.hora_inicio ? h('b', {}, hhmm(ev.hora_inicio)) : null, ' ', ev.titulo, ev.lugar ? h('small', {}, ` · ${ev.lugar}`) : null);
  }

  function pintar() {
    const dom = sumar(semana, 6); const hoy = hoyISO();
    const cumples = cumplesEntre(alumnos, semana, dom, { adultos });
    const total = [...cumples.values()].reduce((n, l) => n + l.length, 0);
    const irA = (lun) => { semana = lun; pintar(); };
    const barra = h('div', { class: 'ac-cum-barra' },
      h('div', { class: 'ac-cum-nav' },
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Semana anterior', onclick: () => irA(sumar(semana, -7)) }, '‹'),
        h('button', { class: 'btn small', type: 'button', onclick: () => irA(lunesDe(hoyISO())) }, 'Hoy'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Semana siguiente', onclick: () => irA(sumar(semana, 7)) }, '›'),
        h('h3', {}, rangoTexto(semana))),
      h('span', { class: 'ac-cum-total' + (total ? ' hay' : '') }, total ? `🎂 ${plural(total, 'cumpleaños', 'cumpleaños')} esta semana` : 'Sin cumpleaños esta semana'),
      h('label', { class: 'small ac-cum-adultos' }, h('input', { type: 'checkbox', checked: adultos, onchange: (e) => { adultos = e.target.checked; guardarV('calendario.cumple.adultos', adultos ? '1' : '0'); pintar(); } }), ' Incluir mayores de 18'),
      editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => nuevoEvento(semana <= hoy && hoy <= dom ? hoy : semana) }, '＋ Nuevo evento') : null);

    const columnas = DIAS.map((nombre, i) => {
      const f = sumar(semana, i); const ms = marcas.get(f) || [];
      const vistos = new Set();
      const eventos = ms.filter((m) => m._ev && m._ev.tipo !== 'formacion' && !vistos.has(m._ev.id) && vistos.add(m._ev.id)).map((m) => m._ev) // las formaciones no salen en Cumpleaños
        .sort((x, y) => (x.hora_inicio || '').localeCompare(y.hora_inicio || '') || x.titulo.localeCompare(y.titulo, 'es'));
      const dias = ms.filter((m) => !m._ev);
      const cs = cumples.get(f) || [];
      return h('section', { class: 'ac-cum-dia' + (i >= 5 ? ' finde' : '') + (f === hoy ? ' hoy' : '') + (cs.length ? ' con-cumple' : ''), 'aria-label': `${nombre} ${corto(f)}` },
        h('header', { class: 'ac-cum-cab' }, h('span', { class: 'ac-cum-dsem' }, nombre.slice(0, 3)), h('span', { class: 'ac-cum-num' }, String(Number(f.slice(8)))), h('span', { class: 'ac-cum-mes' }, corto(f).split(' ').slice(1).join(' '))),
        dias.map(marcaDia), eventos.map(eventoDia), cs.map(tarjeta),
        !dias.length && !eventos.length && !cs.length ? h('div', { class: 'ac-cum-vacio' }, '·') : null,
        editor ? h('button', { class: 'ac-cum-mas', type: 'button', title: `Añadir un evento el ${corto(f)}`, 'aria-label': `Añadir un evento el ${corto(f)}`, onclick: () => nuevoEvento(f) }, '＋') : null);
    });

    // tira con las próximas semanas (desde la semana de hoy): barra proporcional al número de cumpleaños
    const lunHoy = lunesDe(hoy); const sems = Array.from({ length: 12 }, (_, i) => sumar(lunHoy, i * 7));
    const porSemana = cumplesEntre(alumnos, sems[0], sumar(sems[11], 6), { adultos });
    const cuenta = sems.map((lun) => { let n = 0; for (let i = 0; i < 7; i++) n += (porSemana.get(sumar(lun, i)) || []).length; return n; });
    const max = Math.max(1, ...cuenta);
    const tira = h('div', { class: 'ac-cum-tira' }, h('h4', {}, 'Próximas semanas'), h('div', { class: 'ac-cum-semanas' }, sems.map((lun, i) =>
      h('button', { type: 'button', class: 'ac-cum-sem' + (lun === semana ? ' on' : ''), title: `${rangoTexto(lun)}: ${plural(cuenta[i], 'cumpleaños', 'cumpleaños')}`, onclick: () => irA(lun) },
        h('span', { class: 'ac-cum-barrita' }, h('i', { style: `height:${Math.round((cuenta[i] / max) * 100)}%` })), h('b', {}, String(cuenta[i])), h('small', {}, corto(lun))))));

    clear(caja, barra, h('div', { class: 'ac-cum-semana' }, columnas), tira,
      sinFecha ? h('div', { class: 'small muted' }, `${plural(sinFecha, 'alumno inscrito no tiene', 'alumnos inscritos no tienen')} fecha de nacimiento en su ficha y no sale${sinFecha === 1 ? '' : 'n'} aquí.`) : null,
      !alumnos.length ? h('div', { class: 'small muted' }, 'No hay alumnos con fecha de nacimiento que ver (o no tienes permiso para verlos).') : null);
  }
  pintar();
  return caja;
}
