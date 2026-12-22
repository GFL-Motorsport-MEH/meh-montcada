// Alumnos › Alergias: resumen de los alumnos con alergias o intolerancias, con la forma del horario: columnas por día, bandas por franja
// horaria y una línea por nivel. Cada grupo solo enseña a los alumnos de ese día que tienen algo apuntado en «Alergias / intolerancias».
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando } from '../ui.js';
import * as api from './api.js';
import { cabecera, sel, hhmm, DIAS, nombreAlumno, refrescar } from './kit.js';
import { segAlumnos } from './fichas_inscripcion.js';
import { vistaAgenda } from './recogidas_agenda.js';
import { abrirFicha } from './alumnos.js'; // importación circular: solo se usa al pulsar


const sinAlergia = (t) => !String(t || '').trim() || /^(no|no tienen?|ninguna|ninguno|-|no tiene|nada)\.?$/i.test(String(t).trim());
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// icono de cada alergia o intolerancia sencilla (se detectan por palabras del texto; varias a la vez); sin coincidencia, ⚠️
const ICONOS = [
  [/cacahuete|man[ií]|cacahuate/, '🥜', 'Cacahuete'], [/frutos? secos?|nuez|nueces|almendra|avellana|pistacho|anacardo/, '🌰', 'Frutos secos'],
  [/lactosa|leche|l[aá]cteo|queso|caseina|case[ií]na/, '🥛', 'Lácteos'], [/gluten|trigo|cel[ií]a|harina/, '🌾', 'Gluten'],
  [/huevo/, '🥚', 'Huevo'], [/pescado|at[uú]n|salm[oó]n|merluza/, '🐟', 'Pescado'], [/marisco|gamba|crust[aá]ceo|langostino|mejill[oó]n|molusco/, '🦐', 'Marisco'],
  [/soja/, '🫘', 'Soja'], [/kiwi/, '🥝', 'Kiwi'], [/fresa/, '🍓', 'Fresa'], [/pl[aá]tano|banana/, '🍌', 'Plátano'], [/manzana/, '🍎', 'Manzana'], [/melocot[oó]n/, '🍑', 'Melocotón'],
  [/fruta/, '🍎', 'Fruta'], [/chocolate|cacao/, '🍫', 'Chocolate'], [/s[eé]samo/, '⚪', 'Sésamo'], [/mostaza/, '🟡', 'Mostaza'], [/tomate/, '🍅', 'Tomate'],
  [/polen|gram[ií]nea|[aá]caros?|polvo|asma|rinitis/, '🌼', 'Polen / ácaros'], [/picadura|abeja|avispa/, '🐝', 'Picaduras'], [/l[aá]tex/, '🧤', 'Látex'],
  [/penicilina|antibi[oó]tic|medicament/, '💊', 'Medicamentos'], [/gato|perro|animal|pelo/, '🐾', 'Animales'],
];
function listaIconos(texto) {
  const t = norm(texto); const out = [];
  for (const [re, ic, nombre] of ICONOS) if (re.test(t) && !out.some((x) => x[0] === ic)) out.push([ic, nombre]);
  if (!out.length) out.push(['⚠️', 'Alergia / intolerancia']);
  return out;
}
export const iconosTexto = (texto) => listaIconos(texto).map(([ic]) => ic).join('');
export function iconosAlergia(texto) {
  const out = listaIconos(texto);
  return h('span', { class: 'ac-al-icons' }, out.map(([ic, n]) => h('span', { title: n, role: 'img', 'aria-label': n }, ic)));
}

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
    // una entrada por alumno, grupo y día de clase (solo lunes a viernes): se repite cada semana
    const recs = []; const colocados = new Set();
    for (const g of grupos) {
      if (g.activo === false || (f.modalidad && g.modalidad !== f.modalidad)) continue;
      for (const m of g.miembros || []) if (conPor.has(m.alumno_id) && (!m.fecha_baja || m.fecha_baja > hoy)) colocados.add(m.alumno_id);
      for (const s of g.sesiones || []) {
        if (s.dia > 5) continue;
        for (const m of g.miembros || []) {
          const a = conPor.get(m.alumno_id); if (!a) continue;
          if ((m.fecha_alta && m.fecha_alta > hoy) || (m.fecha_baja && m.fecha_baja <= hoy) || (m.dias?.length && !m.dias.includes(s.dia))) continue;
          if (q && !norm(`${nombreAlumno(a)} ${a.intolerancias} ${g.nombre}`).includes(q)) continue;
          recs.push({ id: `${a.id}|${s.id}`, alumno: a, grupo: g, dias: [s.dia], hora: hhmm(s.hora_inicio) });
        }
      }
    }
    const sinGrupo = f.modalidad ? [] : con.filter((a) => !colocados.has(a.id) && (!q || norm(`${nombreAlumno(a)} ${a.intolerancias}`).includes(q)));
    const nAl = new Set(recs.map((r) => r.alumno.id));
    // lista día a día
    const lista = h('div', { class: 'ac-al-dias' }, [1, 2, 3, 4, 5].map((d) => {
      const rs = recs.filter((r) => r.dias[0] === d).sort((x, y) => x.hora.localeCompare(y.hora) || nombreAlumno(x.alumno).localeCompare(nombreAlumno(y.alumno), 'es'));
      return h('section', { class: 'card ac-al-dia' }, h('h3', { class: 'sub-titulo' }, DIAS[d], h('span', { class: 'muted small' }, ` · ${new Set(rs.map((r) => r.alumno.id)).size} alumno(s)`)),
        rs.length ? h('table', { class: 'ac-tall-tabla ac-al-tabla' }, h('tbody', {}, rs.map((r) => h('tr', {},
          h('td', { class: 'ac-al-h' }, r.hora), h('td', {}, h('b', {}, nombreAlumno(r.alumno))), h('td', { class: 'small' }, r.grupo.nombre),
          h('td', {}, h('span', { class: 'ac-al-ic' }, iconosAlergia(r.alumno.intolerancias)), ' ', h('span', { class: 'small ac-al-txt' }, r.alumno.intolerancias.trim())))))) : h('div', { class: 'muted small' }, 'Sin alumnos con alergias.'));
    }));
    // listado total: todos los alumnos inscritos con alergia, con sus grupos y días
    const gruposDe = new Map();
    for (const g of grupos) { if (g.activo === false) continue; for (const m of g.miembros || []) { if (!conPor.has(m.alumno_id) || (m.fecha_baja && m.fecha_baja <= hoy)) continue;
      const dias = (g.sesiones || []).filter((s) => s.dia <= 5 && (!m.dias?.length || m.dias.includes(s.dia))).map((s) => `${DIAS[s.dia].slice(0, 3)} ${hhmm(s.hora_inicio)}`);
      if (!gruposDe.has(m.alumno_id)) gruposDe.set(m.alumno_id, []); gruposDe.get(m.alumno_id).push({ g, dias }); } }
    const total = con.filter((a) => (!q || norm(`${nombreAlumno(a)} ${a.intolerancias}`).includes(q)) && (!f.modalidad || (gruposDe.get(a.id) || []).some((x) => x.g.modalidad === f.modalidad)))
      .sort((x, y) => nombreAlumno(x).localeCompare(nombreAlumno(y), 'es'));
    const tablaTotal = h('section', { class: 'card ac-al-total' }, h('h3', { class: 'sub-titulo' }, `Listado total de alergias e intolerancias · ${total.length}`),
      total.length ? h('table', { class: 'ac-tall-tabla ac-al-tabla' }, h('thead', {}, h('tr', {}, ['ID', 'Alumno', 'Grupo y horario', 'Alergia / intolerancia'].map((t) => h('th', {}, t)))),
        h('tbody', {}, total.map((a) => h('tr', {}, h('td', { class: 'ac-al-h' }, String(a.num ?? '')), h('td', {}, h('b', {}, nombreAlumno(a))),
          h('td', { class: 'small' }, (gruposDe.get(a.id) || []).map((x) => `${x.g.nombre}${x.dias.length ? ` (${x.dias.join(', ')})` : ''}`).join(' · ') || 'Sin grupo'),
          h('td', {}, h('span', { class: 'ac-al-ic' }, iconosAlergia(a.intolerancias)), ' ', h('span', { class: 'small ac-al-txt' }, a.intolerancias.trim())))))) : h('div', { class: 'muted small' }, 'Ningún alumno con alergias.'));
    const diaCont = h('div', { class: 'ac-al-sec' }, h('h3', { class: 'sub-titulo' }, 'Día a día (lunes a viernes)'), lista,
      sinGrupo.length ? h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Con alergias y sin grupo en el horario'),
        h('ul', { class: 'ac-al-lista' }, sinGrupo.sort((x, y) => nombreAlumno(x).localeCompare(nombreAlumno(y), 'es')).map((a) => h('li', {}, h('b', {}, nombreAlumno(a)), ' ', h('span', { class: 'ac-al-ic' }, iconosAlergia(a.intolerancias)), h('span', { class: 'small ac-al-txt' }, ` ${a.intolerancias.trim()}`))))) : null);
    clear(cuerpo,
      h('div', { class: 'count' }, `${nAl.size} alumno(s) con alergias o intolerancias en horario${sinGrupo.length ? ` · ${sinGrupo.length} sin grupo` : ''}`),
      con.length ? vistaAgenda({ clave: 'alergias', recs, extra: { clave: 'total', label: 'Listado total', render: () => tablaTotal }, onModo: (m) => { diaCont.hidden = m === 'total'; }, nombre: (a) => nombreAlumno(a), clase: (r) => iconosTexto(r.alumno.intolerancias), abrir: (r) => abrirFicha(r.alumno, ctx, () => { api.invalidar(); refrescar(); }), hora: (r) => r.hora })
        : h('div', { class: 'card empty' }, con.length ? 'Ningún alumno con alergias coincide con el filtro.' : 'Ningún alumno tiene alergias apuntadas.'),
      diaCont);
  }
  clear(view, cabecera('Alumnos', null, segAlumnos('alergias')),
    h('div', { class: 'section-actions ac-al-barra', style: 'margin:4px 0 8px' }, h('span', { class: 'muted small' }, 'Alumnos con alergias o intolerancias, por día y franja horaria'), selMod, buscador, h('button', { class: 'btn small', type: 'button', onclick: () => { document.body.classList.add('imprimir-alergias'); window.print(); } }, '🖨 Imprimir')),
    h('h2', { class: 'solo-imprimir' }, `Alergias e intolerancias · ${curso.nombre}`), cuerpo);
  window.onafterprint = () => document.body.classList.remove('imprimir-alergias');
  pintar();
}
