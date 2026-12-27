// Calendario de LECCIONES de Teens y Adultos (dentro de Calendario › Talleres) y parrilla semanal Kids + Teens/Adultos.
// Cada libro (Gold Experience A2/B1/B2, Speak Out A2/B1/B2, Gold Maximizer B2) tiene su calendario día a día
// (U2L3, U2 TEST, REVIEW, FUN DAY, MID YEAR EXAM…) en ac_lecciones_plan. Mismo formato que el de talleres Kids:
// «Todos los libros» (día × libro, por meses), un libro (calendario por meses) y la parrilla semanal.
import { leerV, guardarV } from '../vista.js';
import { h, clear, toast } from '../ui.js';
import { supabase } from '../db.js';
import { txt, drawer, guardarBoton } from './kit.js';

export const LIBROS = [
  ['ge_a2', 'A2 Gold Experience', 'A2 GE'], ['ge_b1', 'B1 Gold Experience', 'B1 GE'], ['ge_b2', 'B2 Gold Experience', 'B2 GE'],
  ['so_a2', 'A2 Speak Out', 'A2 SO'], ['so_b1', 'B1 Speak Out', 'B1 SO'], ['so_b2', 'B2 Speak Out', 'B2 SO'], ['gm_b2', 'B2 Gold Maximizer', 'B2 GM'],
];
const NOMBRE = Object.fromEntries(LIBROS.map(([k, n]) => [k, n]));
const CORTO = Object.fromEntries(LIBROS.map(([k, , c]) => [k, c]));
const PALETA = ['#4c8bd9', '#2e9d5b', '#e08a3c', '#8c6bc8', '#d4b106', '#e0709a', '#17a2b8', '#7a8b99', '#b5651d'];
export function colorLeccion(l) {
  const s = String(l || '');
  if (/FUN DAY/i.test(s)) return '#e0709a';
  if (/REVIEW/i.test(s)) return '#7a8b99';
  if (/EXAM/i.test(s)) return '#d9534f';
  if (/TEST/i.test(s)) return '#e08a3c';
  const u = Number((s.match(/^U(\d+)/) || [])[1]);
  return Number.isFinite(u) ? PALETA[u % PALETA.length] : '#888';
}
export const chipLeccion = (l, libro) => h('span', { class: 'ac-tall-chip ac-lec-chip', style: `--c:${colorLeccion(l)}`, title: `${NOMBRE[libro] || ''}: ${l}` }, l);

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DSEM = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

// d: { lecciones, editor, curso, dsem, sumar, lunesDe, hoyISO, corto, sinClase, motivo, primerDia, finClases, repintar }
export function vistaLecciones(d, libro) {
  const { lecciones, editor } = d;
  const hoy = d.hoyISO();
  const mapa = new Map(lecciones.map((x) => [`${x.libro}|${x.fecha}`, x]));
  const de = (lb, f) => mapa.get(`${lb}|${f}`);
  const libros = libro === 'todos' ? LIBROS.map(([k]) => k) : [libro];
  if (!lecciones.length) return h('div', { class: 'card empty' }, 'Este curso todavía no tiene el calendario de lecciones de Teens y Adultos.');
  function editar(lb, f) {
    if (!editor) return;
    const x = de(lb, f); const dr = drawer({ titulo: `${NOMBRE[lb]} · ${d.corto(f)}`, ancho: 420 });
    const t = txt(x?.leccion || '', { placeholder: 'U3L2, U3 TEST, REVIEW, FUN DAY…', 'aria-label': 'Lección' });
    dr.cuerpo.append(h('p', { class: 'small muted' }, 'Lección de ese día. Vacío = sin lección.'), t);
    dr.pie.append(guardarBoton('Guardar', async () => {
      const v = t.value.trim();
      const r = v ? await supabase.from('ac_lecciones_plan').upsert({ curso_id: d.curso.id, libro: lb, fecha: f, leccion: v }, { onConflict: 'curso_id,libro,fecha' })
        : await supabase.from('ac_lecciones_plan').delete().eq('curso_id', d.curso.id).eq('libro', lb).eq('fecha', f);
      if (r.error) { toast(r.error.message, 'error'); return; }
      toast('Guardado'); dr.cerrar(); await d.repintar();
    }));
  }
  const dias = [];
  for (let f = d.primerDia(); f <= d.finClases(); f = d.sumar(f, 1)) if (d.dsem(f) < 5 && (d.lectivo(f) || libros.some((lb) => de(lb, f)))) dias.push(f);
  if (libro === 'todos') {
    const porMes = new Map(); for (const f of dias) (porMes.get(f.slice(0, 7)) || porMes.set(f.slice(0, 7), []).get(f.slice(0, 7))).push(f);
    return h('div', { class: 'ac-tall-meses ac-lec-todos' }, [...porMes.entries()].map(([k, fs]) => h('div', { class: 'card ac-tall-mes' },
      h('h3', {}, `${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`),
      h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, ''), libros.map((lb) => h('th', { title: NOMBRE[lb] }, CORTO[lb])))),
        h('tbody', {}, fs.map((f) => h('tr', { class: (f === hoy ? 'hoy ' : '') + (d.sinClase(f) ? 'fiesta' : '') },
          h('td', { class: 'ac-tall-f' }, `${DSEM[d.dsem(f)]} ${Number(f.slice(8))}`),
          libros.map((lb) => { const x = de(lb, f);
            return h('td', { class: editor ? 'clic' : '', title: x ? '' : (d.sinClase(f) ? d.motivo(f) : ''), onclick: editor ? () => editar(lb, f) : null },
              x ? chipLeccion(x.leccion, lb) : (d.sinClase(f) ? h('small', { class: 'muted' }, '—') : '')); }))))))));
  }
  // un libro: calendario por meses
  const meses = []; const p0 = d.primerDia(); const fF = d.finClases();
  for (let y = Number(p0.slice(0, 4)), m = Number(p0.slice(5, 7)) - 1; meses.length < 12; m++) { if (m > 11) { m = 0; y++; } if (`${y}-${String(m + 1).padStart(2, '0')}` > fF.slice(0, 7)) break; meses.push([y, m]); }
  const mes = ([y, m]) => {
    const p = `${y}-${String(m + 1).padStart(2, '0')}`; const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const celdas = []; for (let i = 0; i < d.dsem(`${p}-01`); i++) celdas.push(h('span', { class: 'ac-tall-v' }));
    for (let dd = 1; dd <= n; dd++) {
      const f = `${p}-${String(dd).padStart(2, '0')}`; const x = de(libro, f); const ds = d.dsem(f);
      const clic = ds < 5 && editor;
      celdas.push(h('div', { 'data-fecha': f, class: 'ac-tall-d' + (ds >= 5 ? ' fin' : '') + (f === hoy ? ' hoy' : '') + (d.sinClase(f) ? ' fiesta' : '') + (clic ? ' clic' : ''),
        title: d.sinClase(f) ? d.motivo(f) : '', onclick: clic ? () => editar(libro, f) : null },
        h('span', { class: 'ac-tall-n' }, String(dd)), x ? chipLeccion(x.leccion, libro) : (d.sinClase(f) && ds < 5 ? h('small', { class: 'muted ac-tall-fest' }, d.motivo(f)) : null)));
    }
    return h('div', { class: 'card ac-tall-mesn' }, h('h3', {}, `${MESES[m]} ${y}`), h('div', { class: 'ac-tall-sem' }, DSEM.map((x) => h('span', {}, x))), h('div', { class: 'ac-tall-dias' }, celdas));
  };
  return h('div', { class: 'ac-tall-nivel' }, h('div', { class: 'ac-tall-cal' }, meses.map(mes)));
}

// Parrilla semanal: una semana, una fila por día; columnas = talleres de Kids (L1–L5) y lección de cada libro de Teens/Adultos.
// k: { de(nivel, f) -> fila del plan Kids, chip(x), nombreTaller }
export function parrillaSemanal(d, k) {
  const hoy = d.hoyISO();
  // misma semana que la vista «Talleres» (clave compartida): moverse en una mueve la otra
  let lunes = d.lunesDe(leerV('talleres.semana', '') || hoy);
  const mapa = new Map(d.lecciones.map((x) => [`${x.libro}|${x.fecha}`, x]));
  const caja = h('div', { class: 'ac-tall-parrilla-caja' });
  const pintar = () => {
    const dias = [0, 1, 2, 3, 4].map((i) => d.sumar(lunes, i));
    const kids = [1, 2, 3, 4, 5];
    const cab = h('tr', {}, h('th', {}, ''), dias.map((f) => h('th', { class: f === hoy ? 'hoy' : '' }, h('b', {}, DSEM[d.dsem(f)]), ` ${d.corto(f)}`)));
    const fest = (f) => d.sinClase(f);
    const celda = (f, contenido) => fest(f) ? h('td', { class: 'fiesta muted small', title: d.motivo(f) }, d.motivo(f) || '—') : h('td', { class: f === hoy ? 'hoy' : '' }, contenido);
    const sec = (t, cls) => h('tr', { class: 'ac-par-sec' }, h('th', { colspan: dias.length + 1, class: `ac-par-grupo ${cls}` }, t));
    const filas = [
      sec('🧒 Kids · talleres', 'kids'),
      ...kids.map((n) => h('tr', {}, h('th', { class: 'ac-par-lat' }, `L${n}`), dias.map((f) => celda(f, k.chip(k.de(n, f)))))),
      sec('🧑‍🎓 Teens y Adultos · lecciones', 'adul'),
      ...LIBROS.map(([key, nom, c]) => h('tr', {}, h('th', { class: 'ac-par-lat', title: nom }, nom), dias.map((f) => { const x = mapa.get(`${key}|${f}`); return celda(f, x ? chipLeccion(x.leccion, key) : null); }))),
    ];
    clear(caja,
      h('div', { class: 'section-actions' },
        h('button', { class: 'btn small', type: 'button', onclick: () => { lunes = d.sumar(lunes, -7); guardarV('talleres.semana', lunes); pintar(); } }, '← Anterior'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { lunes = d.lunesDe(hoy); guardarV('talleres.semana', lunes); pintar(); } }, 'Esta semana'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { lunes = d.sumar(lunes, 7); guardarV('talleres.semana', lunes); pintar(); } }, 'Siguiente →'),
        h('b', { class: 'ac-tall-semana' }, `Semana del ${d.corto(lunes)} al ${d.corto(d.sumar(lunes, 4))}`)),
      h('div', { class: 'ac-par-scroll' }, h('table', { class: 'ac-tall-tabla ac-par-tabla' }, h('thead', {}, cab), h('tbody', {}, filas))));
  };
  pintar();
  return h('div', { class: 'ac-tall-parrilla card' }, caja);
}
