// Recogidas en formato Agenda (como Cumpleaños): vista semanal y mensual con quién se recoge cada día de la semana.
// Info reducida: hora, niño y curso (su grupo, o su nivel si no tiene grupo). Las recogidas se repiten cada semana en los días marcados.
import { h, clear } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import * as api from './api.js';
import { COLORES_NIVEL, nivelNum, hhmm } from './kit.js';

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.toISOString().slice(0, 10);
const aFecha = (s) => new Date(`${s}T00:00:00Z`);
const sumar = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const lunesDe = (f) => sumar(f, -((aFecha(f).getUTCDay() + 6) % 7));
const diaSemana = (f) => ((aFecha(f).getUTCDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo (igual que r.dias)
const corto = (f) => aFecha(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
const mesTxt = (f) => aFecha(f).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

let modo = null; let ancla = null; // 'semana' | 'mes' y fecha que se está viendo (se conservan al cambiar de pestaña)

// recs: recogidas ya filtradas (activas, con alumno); devuelve la caja con la agenda
export async function vistaAgendaRecogidas({ recs, curso, nombre, abrir }) {
  const porAlumno = await api.gruposDeAlumnos(curso.id).catch(() => new Map());
  if (!modo) modo = leerV('recogidas.agenda.modo', 'semana') === 'mes' ? 'mes' : 'semana';
  if (!ancla) ancla = hoyISO();
  const caja = h('div', { class: 'ac-cum ac-rag' });
  const cursoDe = (r) => (porAlumno.get(r.alumno_id) || [])[0]?.nombre || r.alumno?.nivel || '';

  // recogidas de un día concreto de la semana, por hora y nombre
  const delDia = (f) => { const d = diaSemana(f); return recs.filter((r) => (r.dias || []).includes(d)).sort((a, b) => (a.hora_recogida || '99').localeCompare(b.hora_recogida || '99') || nombre(a.alumno).localeCompare(nombre(b.alumno), 'es')); };

  function linea(r, { compacta = false } = {}) {
    const [bg, fg] = COLORES_NIVEL[nivelNum(r.alumno?.nivel)] || ['#e5e7eb', '#374151'];
    const nom = nombre(r.alumno); const cur = cursoDe(r);
    return h('button', { class: 'ac-rag-r' + (compacta ? ' mini' : ''), type: 'button', style: `--bg:${bg};--fg:${fg}`, title: [nom, cur, r.hora_recogida ? hhmm(r.hora_recogida) : null, r.centro].filter(Boolean).join(' · '), onclick: () => abrir(r) },
      r.hora_recogida ? h('b', {}, hhmm(r.hora_recogida)) : null, ' ', h('span', { class: 'ac-rag-n' }, nom), cur ? h('small', {}, ` · ${cur}`) : null);
  }

  function pintar() {
    const hoy = hoyISO();
    const semana = lunesDe(ancla);
    const nav = (paso) => { ancla = modo === 'mes' ? (() => { const d = aFecha(ancla); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + paso); return iso(d); })() : sumar(ancla, 7 * paso); pintar(); };
    const titulo = modo === 'mes' ? mesTxt(ancla) : `${corto(semana)} – ${corto(sumar(semana, 6))} ${aFecha(sumar(semana, 6)).getUTCFullYear()}`;
    const cambiaModo = (m) => { modo = m; guardarV('recogidas.agenda.modo', m); pintar(); };
    const barra = h('div', { class: 'ac-cum-barra' },
      h('div', { class: 'ac-cum-nav' },
        h('button', { class: 'btn small', type: 'button', 'aria-label': modo === 'mes' ? 'Mes anterior' : 'Semana anterior', onclick: () => nav(-1) }, '‹'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { ancla = hoyISO(); pintar(); } }, 'Hoy'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': modo === 'mes' ? 'Mes siguiente' : 'Semana siguiente', onclick: () => nav(1) }, '›'),
        h('h3', {}, titulo)),
      h('div', { class: 'segmented', role: 'tablist' }, [['semana', 'Semana'], ['mes', 'Mes']].map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(modo === k), onclick: () => cambiaModo(k) }, l))));

    let cuerpo;
    if (modo === 'semana') {
      cuerpo = h('div', { class: 'ac-cum-semana' }, DIAS.map((nom, i) => {
        const f = sumar(semana, i); const lista = i < 5 ? delDia(f) : [];
        return h('section', { class: 'ac-cum-dia' + (i >= 5 ? ' finde' : '') + (f === hoy ? ' hoy' : ''), 'aria-label': `${nom} ${corto(f)}` },
          h('header', { class: 'ac-cum-cab' }, h('span', { class: 'ac-cum-dsem' }, nom.slice(0, 3)), h('span', { class: 'ac-cum-num' }, String(Number(f.slice(8)))), h('span', { class: 'ac-cum-mes' }, corto(f).split(' ').slice(1).join(' ')),
            lista.length ? h('span', { class: 'ac-rag-cuenta', title: plural(lista.length, 'recogida', 'recogidas') }, String(lista.length)) : null),
          lista.map((r) => linea(r)), !lista.length ? h('div', { class: 'ac-cum-vacio' }, '·') : null);
      }));
    } else {
      const primero = `${ancla.slice(0, 7)}-01`; const ini = lunesDe(primero);
      const ult = (() => { const d = aFecha(primero); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return iso(d); })();
      const semanas = Math.ceil(((aFecha(lunesDe(ult)) - aFecha(ini)) / 864e5 + 7) / 7);
      const celdas = [];
      for (let i = 0; i < semanas * 7; i++) {
        const f = sumar(ini, i); const fuera = f.slice(0, 7) !== ancla.slice(0, 7); const finde = i % 7 >= 5;
        const lista = !fuera && !finde ? delDia(f) : [];
        celdas.push(h('div', { class: 'ac-rag-celda' + (fuera ? ' fuera' : '') + (finde ? ' finde' : '') + (f === hoy ? ' hoy' : '') },
          h('div', { class: 'ac-rag-num' }, String(Number(f.slice(8))), lista.length ? h('span', { class: 'ac-rag-cuenta' }, String(lista.length)) : null),
          lista.slice(0, 5).map((r) => linea(r, { compacta: true })),
          lista.length > 5 ? h('button', { class: 'ac-rag-mas', type: 'button', title: lista.slice(5).map((r) => nombre(r.alumno)).join(', '), onclick: () => { modo = 'semana'; ancla = f; pintar(); } }, `+${lista.length - 5} más`) : null));
      }
      cuerpo = h('div', { class: 'ac-rag-mes' }, DIAS.map((n, i) => h('div', { class: 'ac-rag-cab' + (i >= 5 ? ' finde' : '') }, n.slice(0, 3))), celdas);
    }
    clear(caja, barra, cuerpo, !recs.length ? h('div', { class: 'small muted' }, 'No hay recogidas activas con este filtro.') : h('div', { class: 'small muted' }, 'Cada recogida se repite todas las semanas en los días marcados. Pulsa una para abrir su ficha.'));
  }
  pintar();
  return caja;
}
