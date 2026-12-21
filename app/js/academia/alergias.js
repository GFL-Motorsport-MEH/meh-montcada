// Alumnos › Alergias: resumen de los alumnos con alergias o intolerancias, con la forma del horario: columnas por día, bandas por franja
// horaria y una línea por nivel. Cada grupo solo enseña a los alumnos de ese día que tienen algo apuntado en «Alergias / intolerancias».
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando } from '../ui.js';
import * as api from './api.js';
import { cabecera, sel, hhmm, DIAS, nivelNum, COLORES_NIVEL, nombreAlumno } from './kit.js';
import { segAlumnos } from './fichas_inscripcion.js';

const ORDEN_DIAS = [1, 3, 2, 4, 5, 6]; // como el horario: L y X juntos, M y J juntos, luego V
const aMin = (t) => { const [a, b] = hhmm(t).split(':').map(Number); return a * 60 + b; };
const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const sinAlergia = (t) => !String(t || '').trim() || /^(no|no tienen?|ninguna|ninguno|-|no tiene|nada)\.?$/i.test(String(t).trim());
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const mcer = (n) => (/\b([ABC][12])\b/i.exec(String(n || '')) || [])[1]?.toUpperCase() || null;
const ordenNivel = (g) => { const n = nivelNum(g.nivel); if (n) return n; if (/bab/i.test(`${g.nivel} ${g.nombre}`)) return 0; const m = mcer(g.nivel); return m ? 10 + ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(m) : 99; };
const etiquetaNivel = (n) => (n >= 1 && n <= 5 ? `Level ${n}` : n === 0 ? 'Babies' : n >= 10 && n < 16 ? ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'][n - 10] : 'Sin nivel');
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function renderAlergias(view, ctx) {
  clear(view, cargando());
  const curso = ctx.cursoActual();
  const [alumnos, grupos] = await Promise.all([api.alumnos(), api.grupos(curso.id)]);
  const hoy = hoyISO();
  const con = alumnos.filter((a) => a.estado === 'inscrito' && !sinAlergia(a.intolerancias));
  const conPor = new Map(con.map((a) => [a.id, a]));
  const f = { modalidad: leerV('alergias.modalidad', ''), q: '' };
  const modalidades = [...new Set(grupos.map((g) => g.modalidad).filter(Boolean))].sort();
  const cuerpo = h('div');
  const buscador = h('input', { type: 'search', placeholder: 'Buscar alumno o alergia…', 'aria-label': 'Buscar', class: 'ac-buscar', oninput: (e) => { f.q = e.target.value; pintar(); } });
  const selMod = sel([['', 'Todas las modalidades'], ...modalidades.map((m) => [m, m])], f.modalidad, { onchange: (e) => { f.modalidad = e.target.value; guardarV('alergias.modalidad', f.modalidad); pintar(); } });

  function pintar() {
    const q = norm(f.q);
    // sesiones con al menos un alumno con alergia ese día
    const sesiones = []; const colocados = new Set();
    for (const g of grupos) {
      if (g.activo === false || (f.modalidad && g.modalidad !== f.modalidad)) continue;
      for (const s of g.sesiones || []) {
        const alus = (g.miembros || []).filter((m) => (!m.fecha_alta || m.fecha_alta <= hoy) && (!m.fecha_baja || m.fecha_baja > hoy) && (!m.dias?.length || m.dias.includes(s.dia)) && conPor.has(m.alumno_id))
          .map((m) => conPor.get(m.alumno_id)).filter((a) => !q || norm(`${nombreAlumno(a)} ${a.intolerancias}`).includes(q))
          .sort((x, y) => nombreAlumno(x).localeCompare(nombreAlumno(y), 'es'));
        for (const a of (g.miembros || []).filter((m) => conPor.has(m.alumno_id) && (!m.fecha_baja || m.fecha_baja > hoy))) colocados.add(a.alumno_id);
        if (alus.length) sesiones.push({ g, s, alus, ini: aMin(s.hora_inicio), fin: aMin(s.hora_fin), nv: ordenNivel(g) });
      }
    }
    const sinGrupo = con.filter((a) => !colocados.has(a.id) && (!q || norm(`${nombreAlumno(a)} ${a.intolerancias}`).includes(q)) && !f.modalidad);
    const nAl = new Set(sesiones.flatMap((x) => x.alus.map((a) => a.id)));
    const dias = ORDEN_DIAS.filter((d) => d <= 5 || sesiones.some((x) => x.s.dia === d));
    const parDe = (d) => (d === 1 || d === 3 ? 0 : d === 2 || d === 4 ? 1 : 2);
    const sep = (i) => (i > 0 && parDe(dias[i]) !== parDe(dias[i - 1]) ? ' sep' : '');
    const out = h('div', { class: 'ac-cas ac-al', style: `--cols:${dias.length}` }, h('div', { class: 'ac-cas-cab' }, dias.map((d, i) => h('div', { class: 'ac-cas-dia' + sep(i) }, DIAS[d]))));
    const turnos = [...new Set(sesiones.map((x) => x.ini))].sort((a, b) => a - b);
    for (const t of turnos) {
      const xs = sesiones.filter((x) => x.ini === t);
      out.append(h('div', { class: 'ac-cas-turno' }, h('strong', {}, `${aHora(t)} – ${aHora(Math.max(...xs.map((x) => x.fin)))}`), h('span', {}, ` · ${new Set(xs.flatMap((x) => x.alus.map((a) => a.id))).size} alumno(s) con alergias`)));
      for (const nv of [...new Set(xs.map((x) => x.nv))].sort((a, b) => a - b)) {
        const porDia = new Map(dias.map((d) => [d, xs.filter((x) => x.s.dia === d && x.nv === nv).sort((a, b) => a.g.nombre.localeCompare(b.g.nombre, 'es', { numeric: true }))]));
        const lineas = Math.max(...[...porDia.values()].map((l) => l.length));
        for (let k = 0; k < lineas; k++) {
          const fila = h('div', { class: 'ac-cas-fila' });
          for (const d of dias) {
            const x = porDia.get(d)[k]; const [bg, fg] = COLORES_NIVEL[nv] || ['#e6e6ea', '#222'];
            fila.append(h('div', { class: 'ac-fr-bloque' + sep(dias.indexOf(d)) }, x ? h('div', { class: 'card ac-al-card' },
              h('div', { class: 'ac-al-cab', style: `background:${bg};color:${fg}` }, h('b', {}, x.g.nombre), h('span', { class: 'small' }, ` · ${etiquetaNivel(nv)}`)),
              h('ul', { class: 'ac-al-lista' }, x.alus.map((a) => h('li', {}, h('b', {}, nombreAlumno(a)), h('div', { class: 'small ac-al-txt' }, `⚠ ${a.intolerancias.trim()}`))))) : null));
          }
          out.append(fila);
        }
      }
    }
    clear(cuerpo,
      h('div', { class: 'count' }, `${nAl.size} alumno(s) con alergias o intolerancias en horario${sinGrupo.length ? ` · ${sinGrupo.length} sin grupo` : ''}`),
      sesiones.length ? out : h('div', { class: 'card empty' }, con.length ? 'Ningún alumno con alergias coincide con el filtro.' : 'Ningún alumno tiene alergias apuntadas.'),
      sinGrupo.length ? h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Con alergias y sin grupo en el horario'),
        h('ul', { class: 'ac-al-lista' }, sinGrupo.sort((x, y) => nombreAlumno(x).localeCompare(nombreAlumno(y), 'es')).map((a) => h('li', {}, h('b', {}, nombreAlumno(a)), h('span', { class: 'small ac-al-txt' }, ` ⚠ ${a.intolerancias.trim()}`))))) : null);
  }
  clear(view, cabecera('Alumnos', 'Alumnos con alergias o intolerancias, por día, franja horaria y nivel', segAlumnos('alergias'), selMod, buscador), cuerpo);
  pintar();
}
