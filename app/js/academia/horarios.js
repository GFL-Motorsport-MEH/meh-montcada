// Horarios: cómo se reparte la semana. Cuatro vistas del mismo horario, todas editables arrastrando:
//  · Por franjas  — en cascada como el Excel: columnas Lunes · Miércoles · Martes · Jueves · Viernes y filas por franja horaria;
//    cada grupo con su ficha arriba, sus alumnos (los de ese día) numerados hasta su capacidad (línea roja), los apuntados a mano
//    en amarillo y debajo la lista de espera (zona amarilla: nombre, teléfono, nuevo/cambio).
//  · Parrilla semanal — todas las sesiones en una rejilla de tiempo, rellenas de inicio a fin para ver los solapes.
//  · Por profesora — una rejilla por profesora (con sus horas no disponibles en gris oscuro).
//  · Uso de aulas — una rejilla por aula como en el Excel, la ocupación de cada media hora y los grupos sin aula para arrastrarlos.
// Clic en una sesión = editarla; arrastrar = moverla (a otro día/hora o, en las rejillas, a otra profesora/aula).
import { leerV, guardarV, crearAviso, busqueda } from '../vista.js';
import { h, clear, cargando, toast, confirmar } from '../ui.js';
import * as apiReal from './api.js';
import * as B from './borradores.js';
// dentro de un borrador, Horarios lee y escribe en el borrador (ver borradores.js); si no, en la base real
let api = apiReal;
import { campo, sel, drawer, cabecera, hhmm, DIAS, DIAS_CORTO, colorGrupo, colorNivel, nivelNum, COLORES_NIVEL, nombreAlumno, pill, guardarBoton, refrescar } from './kit.js';
import { abrirGrupo, sesionesTexto, renderGrupos } from './grupos.js';
import { avisosAlumnoGrupo, confirmarAvisos, fueraDeEdad } from './avisos.js';

const aMin = (t) => { const [a, b] = hhmm(t).split(':').map(Number); return a * 60 + b; };
const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const horasTxt = (min) => `${(min / 60).toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`;
const TODOS = '*'; // «recurso» de las vistas que no separan por profesora ni aula
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PASO = 5; // las rejillas van de 5 en 5 minutos (hay clases a las 16:05, 18:05, 19:10…)
const PX = 4; // alto de cada tramo de 5 minutos
// horas marcadas en el horario de una profesora: «no disponible» (gris oscuro, no suma) u horas de trabajo que no son clase (sí suman)
const TIPOS_BLOQ = { no_disponible: 'No disponible', reunion: 'Reunión', coordinacion: 'Coordinación', marketing: 'Marketing', otro: 'Otro trabajo', uno_a_uno: '1to1 (clase particular con bono)' };
const ORDEN_DIAS = [1, 3, 2, 4, 5, 6]; // como el Excel: L y X juntos, M y J juntos, luego V
// colores de nivel: L1–L5 como en el resto de la app; A1–C2 (Teens y Adults) con su propio color
const COLOR_MCER = { A1: '#d3f3f6', A2: '#b5e6ee', B1: '#fde2b3', B2: '#f9cdb3', C1: '#f3c4d6', C2: '#dfcdef' }; // pastel
const mcer = (n) => (/\b([ABC][12])\b/i.exec(String(n || '')) || [])[1]?.toUpperCase() || null;
export const colorDeNivel = (g) => colorNivel(g.nivel) || COLOR_MCER[mcer(g.nivel)] || colorGrupo(g);
export const nivelCorto = (n) => (nivelNum(n) ? `L${nivelNum(n)}` : mcer(n) || (/bab/i.test(n || '') ? 'Babies' : (n || '')));
// nombre de un grupo: MODALIDAD · DÍAS · HORA · NIVEL (p. ej. «KIDS · L-X · 17:00 · L1»; extraescolares con su colegio)
export const nombreGrupo = (g, dias, hora) => {
  const mod = /extra/i.test(g.modalidad || '') ? `EXTRA${g.colegio ? ' ' + String(g.colegio).toUpperCase() : ''}` : String(g.modalidad || 'Grupo').toUpperCase();
  const ds = [...new Set(dias)].sort((a, b) => a - b).map((k) => DIAS_CORTO[k]).join('-');
  return [mod, ds, hora, nivelCorto(g.nivel)].filter(Boolean).join(' · ');
};
// código LX-Y de las sesiones nuevas de grupos confirmados: siguiente número libre de su tipo (K, T, A, E, B), sin tocar los que ya tienen
export async function asegurarCodigos(grupos) {
  const letra = (g) => ({ kids: 'K', teens: 'T', adults: 'A', babies: 'B' }[String(g.modalidad || '').toLowerCase()] || (/extra/i.test(g.modalidad || '') ? 'E' : null));
  const max = {}; for (const g of grupos) for (const s of g.sesiones || []) if (s.codigo) { const [l, n] = s.codigo.split('-'); max[l[0]] = Math.max(max[l[0]] || 0, Number(n) || 0); }
  const faltan = grupos.filter((g) => g.activo && letra(g)).flatMap((g) => (g.sesiones || []).filter((s) => !s.codigo).map((s) => ({ g, s })))
    .sort((a, b) => a.s.dia - b.s.dia || a.s.hora_inicio.localeCompare(b.s.hora_inicio));
  for (const { g, s } of faltan) {
    const l = letra(g); max[l] = (max[l] || 0) + 1;
    const niv = String(nivelCorto(g.nivel) || '').replace(/^L/, '').replace(/^Babies$/, '');
    s.codigo = `${l}${niv}-${max[l]}`;
    try { await api.upd('ac_sesiones', s.id, { codigo: s.codigo }); } catch { s.codigo = null; }
  }
  return faltan.length;
}
const MAX_ALUMNOS = 10; // máximo de alumnos por grupo Kids (y extraescolares): línea roja después del 10.º
// plazas por grupo: Kids 10, Teens 8, Adults 8 (los demás, 10)
const maxDe = (g) => (/teens|adults/i.test(g?.modalidad || '') ? 8 : MAX_ALUMNOS);
// orden de los niveles en las franjas: L1…L5, Babies, A1…C2, sin nivel
const ordenNivel = (g) => { const n = nivelNum(g.nivel); if (n) return n; if (/bab/i.test(`${g.nivel} ${g.nombre}`)) return 0; const m = mcer(g.nivel); return m ? 10 + ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(m) : 99; };
// color de la franja de cabecera de cada grupo = color de su nivel (con texto legible encima)
function colorCab(g) {
  const k = nivelNum(g.nivel); if (k) return COLORES_NIVEL[k];
  const c = colorDeNivel(g); const m = /^#?([0-9a-f]{6})$/i.exec(c || '');
  if (!m) return [c, '#fff'];
  const v = parseInt(m[1], 16); const lum = (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
  return [c, lum > 0.6 ? '#222' : '#fff'];
}
const etiquetaNivel = (n) => (n >= 1 && n <= 5 ? `L${n}` : n === 0 ? 'Babies' : n >= 10 && n < 16 ? ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'][n - 10] : 'Sin nivel');
const hojaDe = (g) => { const t = norm(`${g.modalidad} ${g.nombre}`); return t.includes('extra') || /^level /.test(t) ? 'extra' : /teen|adult/.test(t) ? 'ta' : 'kids'; };

// estado que se recuerda al cambiar de pestaña
let vista = 'franjas';
let color = 'nivel';
let diasSel = []; // días elegidos (uno o varios; vacío = todos)
let profSel = '';
let nivelSel = ''; // filtro de nivel (orden del nivel, ver ordenNivel)
let busca = '';
let hoja = 'kids';
let modoBloq = false;
let yaCargadoH = false;
// lo elegido (vista, colores, día, profesora, búsqueda, hoja) se recuerda al refrescar la página
const guardaH = () => guardarV('horarios', { vista, color, diasSel, profSel, nivelSel, busca, hoja });
function cargaH() {
  const g = leerV('horarios', {}) || {};
  if (['franjas', 'parrilla', 'profesora', 'aula', 'grupos'].includes(g.vista)) vista = g.vista;
  if (['nivel', 'modalidad', 'profesora'].includes(g.color)) color = g.color;
  if (Array.isArray(g.diasSel)) diasSel = g.diasSel.filter((d) => Number.isInteger(d) && d >= 1 && d <= 6); else if (Number.isInteger(g.diaSel) && g.diaSel >= 1) diasSel = [g.diaSel];
  if (typeof g.profSel === 'string') profSel = g.profSel;
  if (typeof g.nivelSel === 'string') nivelSel = g.nivelSel;
  if (typeof g.busca === 'string') busca = g.busca;
  if (['kids', 'ta', 'extra', 'todos'].includes(g.hoja)) hoja = g.hoja;
}

// ---------- ventana flotante con la ficha del grupo (al pasar el ratón) ----------
let pop = null; let temporizador = null;
export function ocultarPop() { clearTimeout(temporizador); if (pop) { pop.remove(); pop = null; } }
function conInfo(el, construir) {
  el.addEventListener('mouseenter', (e) => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      ocultarPop();
      pop = h('div', { class: 'ac-pop', role: 'tooltip' }, construir());
      document.body.append(pop);
      const r = pop.getBoundingClientRect();
      const x = Math.min(e.clientX + 14, window.innerWidth - r.width - 8); const y = e.clientY + 16 + r.height > window.innerHeight ? Math.max(8, e.clientY - r.height - 10) : e.clientY + 16;
      pop.style.left = `${Math.max(8, x)}px`; pop.style.top = `${y}px`;
    }, 200);
  });
  el.addEventListener('mouseleave', ocultarPop);
  el.addEventListener('dragstart', ocultarPop);
  el.addEventListener('click', ocultarPop);
}

export async function renderHorarios(view, ctx) {
  ocultarPop();
  if (!yaCargadoH) { cargaH(); yaCargadoH = true; } // solo la primera vez tras abrir la página: después manda lo que se vaya eligiendo
  clear(view, cargando());
  const cursoReal = ctx.cursoActual(); // matrícula, fichas y material se miran siempre en el curso actual
  let curso = cursoReal; // el borrador del próximo curso trabaja sobre ese curso
  // borradores (solo administradores): si hay uno abierto, todo lo de Horarios va contra él
  const admin = !!ctx.esAdmin?.();
  const conBorradores = await B.puedeUsar(ctx).catch(() => false); // administradores y quien tenga acceso dado
  let borr = null; let listaBorr = [];
  if (conBorradores) {
    listaBorr = await B.listar(cursoReal, ctx.state?.cursos || []).catch(() => []);
    const idB = leerV('horarios.borrador', '');
    if (idB && listaBorr.some((x) => x.id === idB)) borr = await B.leer(idB).catch(() => null);
  }
  api = borr ? B.apiBorrador(borr) : apiReal;
  if (borr && borr.curso_id !== cursoReal.id) curso = (ctx.state?.cursos || []).find((c) => c.id === borr.curso_id) || cursoReal;
  const marcasB = borr?.datos?.marcas || {}; // marcas del horario del próximo curso (subir de nivel / no va por su edad)
  const editor = ctx.edita('ac_calendario');
  const veGrupos = ctx.veAlgo('ac_grupos'); // también la profesora («lo suyo»): ve sus grupos // el listado de grupos va dentro de Horarios
  if (vista === 'grupos' && !veGrupos) vista = 'franjas';
  const [todosGrupos, profes, aulas, alumnos, ls, bloqueosTodos, insc, docs, cuotasCurso, aulaUsos] = await Promise.all([api.grupos(curso.id), api.profesoras(), api.aulas(), api.alumnos(), api.listas(), api.bloqueos().catch(() => []), api.inscripciones(cursoReal.id).catch(() => []), api.alumnoDocs().catch(() => []), api.cuotas(cursoReal.id).catch(() => []), api.aulaUsos(curso.id).catch(() => [])]);
  // código de colores de los alumnos: rojo = apuntado pero no matriculado · verde = falta la ficha de inscripción · naranja = fuera de edad
  const matriculados = new Set(insc.filter((i) => i.activa !== false).map((i) => i.alumno_id));
  const conFicha = new Set(docs.filter((d) => d.tipo === 'Ficha de inscripción' && d.curso_id === cursoReal.id).map((d) => d.alumno_id));
  // rojo = no ha completado el proceso: ficha de inscripción del curso + pago del material (welcome pack)
  const materialPagado = new Set(cuotasCurso.filter((c) => c.concepto === 'welcome_pack' && c.estado === 'pagado').map((c) => c.alumno_id));
  const faltaDe = (a) => [a.estado !== 'inscrito' || !matriculados.has(a.id) ? 'inscripción en el curso' : '', !conFicha.has(a.id) ? 'ficha de inscripción' : '', !materialPagado.has(a.id) ? 'pago del material' : ''].filter(Boolean);
  const estadoAl = (a) => (!a ? '' : faltaDe(a).length ? 'no-matr' : '');
  if (profSel && !profes.some((p) => p.id === profSel)) profSel = '';
  const propio = !ctx.ve('ac_calendario');
  const yo = propio ? ctx.miProfesora(profes) : null;
  if (editor) await asegurarCodigos(todosGrupos).catch(() => 0); // los grupos confirmados nuevos reciben su código LX-Y
  const grupos = todosGrupos;
  const bloqueos = bloqueosTodos.filter((b) => !b.curso_id || b.curso_id === curso.id);
  const pPor = new Map(profes.map((p) => [p.id, p])); const aPor = new Map(aulas.map((a) => [a.id, a]));
  const aluPor = new Map(alumnos.map((a) => [a.id, a]));
  const activos = (g) => g.miembros.filter((m) => !m.fecha_baja);
  const ordenNombre = (a, b) => a.n.localeCompare(b.n, 'es');
  const nomAp = (a) => (a ? `${a.nombre || ''} ${a.apellidos || ''}`.trim() : '—'); // en el horario: nombre y luego apellidos
  // alumnos de un grupo (todos o solo los que vienen el día d), con el nombre tal y como está en la base de datos
  const alumnosDe = (g, d) => activos(g).filter((m) => !d || !m.dias?.length || m.dias.includes(d)).map((m) => ({ m, a: aluPor.get(m.alumno_id) })).filter((x) => x.a).map((x) => ({ ...x, n: nomAp(x.a) })).sort(ordenNombre);
  // días de la semana a los que viene cada alumno sumando todos sus grupos del curso (p. ej. KIDS 3 el lunes + KIDS 33 el viernes = L-V)
  const diasAlumno = new Map();
  for (const g of grupos) for (const m of g.miembros) if (!m.fecha_baja) {
    const set = diasAlumno.get(m.alumno_id) || new Set();
    (m.dias?.length ? m.dias : g.sesiones.map((s2) => s2.dia)).forEach((k) => set.add(k)); diasAlumno.set(m.alumno_id, set);
  }
  const conflictoAl = new Map(); // alumno → motivo (está en 3 o más grupos, o en dos el mismo día)
  { const porAl = new Map();
    for (const g of grupos) for (const m of g.miembros) if (!m.fecha_baja) { const l = porAl.get(m.alumno_id) || []; l.push({ g, dias: m.dias?.length ? m.dias : [...new Set(g.sesiones.map((s2) => s2.dia))] }); porAl.set(m.alumno_id, l); }
    for (const [id, l] of porAl) {
      if (l.length >= 3) { conflictoAl.set(id, `Está en ${l.length} grupos: ${l.map((x) => x.g.nombre).join(', ')}`); continue; }
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const com = l[i].dias.filter((k) => l[j].dias.includes(k)); if (com.length) conflictoAl.set(id, `${l[i].g.nombre} y ${l[j].g.nombre} el mismo día (${com.map((k) => DIAS_CORTO[k]).join('-')})`); }
    }
  }
  const nombrePend = (p) => (p.alumno_id && aluPor.get(p.alumno_id) ? nomAp(aluPor.get(p.alumno_id)) : p.nombre || '—');
  const pendientesDe = (g, tipo, d) => (g.pendientes || []).filter((p) => p.tipo === tipo && (!d || !p.dias?.length || p.dias.includes(d))).sort((a, b) => a.orden - b.orden || nombrePend(a).localeCompare(nombrePend(b), 'es'));
  // quien solo ve «lo suyo» no ve los alumnos de grupos ajenos (la base de datos no se los da)
  const veMiembros = (g) => !propio || (yo && (g.profesora_id === yo.id || g.sesiones.some((s) => s.profesora_id === yo.id)));
  const aSes = (g, s) => ({ g, s, prof: s.profesora_id || g.profesora_id || null, aula: s.aula_id || g.aula_id || null, ini: aMin(s.hora_inicio), fin: aMin(s.hora_fin) });
  const sesiones = grupos.filter((g) => g.activo).flatMap((g) => g.sesiones.map((s) => aSes(g, s)));
  const cerradas = grupos.filter((g) => !g.activo).flatMap((g) => g.sesiones.map((s) => aSes(g, s)));
  const recargar = () => { refrescar(); };
  const cont = h('div');
  const aviso = h('div');
  const barra = h('div', { class: 'ac-barra' });
  const avisoH = crearAviso({
    obtener: () => (vista === 'franjas' ? [['Profesora', profSel ? profes.find((p) => p.id === profSel)?.nombre || '' : ''], ['Nivel', nivelSel ? etiquetaNivel(Number(nivelSel)) : ''], ['Búsqueda', busqueda(busca)], ['Día', diasSel.map((d) => DIAS[d]).join(' y ')]] : vista === 'parrilla' ? [['Profesora', profSel ? profes.find((p) => p.id === profSel)?.nombre || '' : '']] : []),
    limpiar: () => { profSel = ''; nivelSel = ''; busca = ''; diasSel = []; pintar(); },
  });
  const modo = () => (vista === 'aula' ? 'aula' : 'profesora');
  const colorDe = (x) => (color === 'profesora' ? pPor.get(x.prof)?.color || '#8c8a81' : color === 'nivel' ? colorDeNivel(x.g) : colorGrupo(x.g));
  // nombre corto para la cabecera: sin la profesora, el nivel ni la hora (ya salen dentro del cuadro)
  const sobra = new Set(profes.flatMap((p) => { const n = norm(p.nombre); return [n, n.split(' ')[0], ...(p.siglas ? [norm(p.siglas)] : [])]; }));
  const nombreCab = (g) => { const partes = String(g.nombre || '').split(' · '); return [partes[0], ...partes.slice(1).filter((t) => { const n = norm(t).trim(); return !sobra.has(n) && !/^(mar|mar moreno|mar franco|ana|nuria|fabiana|aroa|paula)$/.test(n) && !/^[abc][12]$/.test(n) && !/^(level|l)\s*\d$/.test(n) && !/^([lmxjvs] )?\d{1,2}:\d\d$/.test(n); })].join(' · '); };
  // cabecera de la tarjeta: «KIDS · L-X» (la hora y el día ya salen al lado y el nivel es el color); nombres antiguos, como antes
  const cabCorta = (g) => (/^(KIDS|TEENS|ADULTS|BABIES|EXTRA)\b.* · \d\d:\d\d · /.test(g.nombre || '') ? g.nombre.split(' · ').slice(0, 2).join(' · ') : nombreCab(g));
  const etiqueta = (g) => [g.modalidad, nivelCorto(g.nivel)].filter(Boolean).join(' ');

  const seg = h('div', { class: 'segmented', role: 'tablist' }, [['franjas', 'Por franjas'], ['parrilla', 'Parrilla semanal'], ['profesora', 'Por profesora'], ['aula', 'Uso de aulas'], ...(veGrupos ? [['grupos', 'Grupos']] : [])].map(([k, l]) =>
    h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(vista === k), onclick: () => { vista = k; seg.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === l))); pintar(); } }, l)));

  // ---------- ficha que sale al pasar el ratón ----------
  function ficha(x) {
    const g = x.g; const al = veMiembros(g) ? alumnosDe(g, x.s.dia) : null; const altas = pendientesDe(g, 'alta', x.s.dia); const esp = pendientesDe(g, 'espera', x.s.dia);
    return [
      h('div', { class: 'ac-pop-cab', style: `--c:${colorDeNivel(g)}` }, h('strong', {}, g.nombre), h('span', { class: 'small muted' }, [g.modalidad, g.nivel].filter(Boolean).join(' · '))),
      h('div', { class: 'ac-pop-meta small' },
        h('div', {}, `${DIAS[x.s.dia]} ${hhmm(x.s.hora_inicio)}–${hhmm(x.s.hora_fin)}`),
        h('div', {}, `Profesora: ${pPor.get(x.prof)?.nombre || 'sin asignar'} · Aula: ${aPor.get(x.aula)?.nombre || 'sin asignar'}`),
        g.anios_nacimiento ? h('div', {}, `Nacidos: ${g.anios_nacimiento}`) : null,
        h('div', { class: 'muted' }, `Semana: ${sesionesTexto(g)}`)),
      al ? h('div', { class: 'ac-pop-al' }, h('div', { class: 'small muted' }, `${al.length + altas.length}/${g.capacidad ?? '—'} alumnos este día`),
        h('ol', { class: al.length + altas.length > 10 ? 'dos' : '' }, al.map((a) => h('li', {}, a.n)), altas.map((p) => h('li', { class: 'ac-amarillo' }, nombrePend(p)))),
        esp.length ? h('div', { class: 'small' }, h('strong', {}, 'Lista de espera: '), esp.map(nombrePend).join(', ')) : null) : h('div', { class: 'small muted' }, 'Los alumnos de este grupo no son tuyos.'),
    ];
  }

  // ---------- mover una sesión ----------
  async function mover(id, dia, ini, recurso, fin) {
    const x = [...sesiones, ...cerradas].find((q) => q.s.id === id); if (!x) return;
    const parche = { dia, hora_inicio: aHora(ini), hora_fin: aHora(fin ?? ini + (x.fin - x.ini)) };
    if (recurso && recurso !== TODOS) {
      if (modo() === 'profesora') parche.profesora_id = recurso === (x.g.profesora_id || null) ? null : recurso;
      else parche.aula_id = recurso === (x.g.aula_id || null) ? null : recurso;
    }
    if (parche.dia === x.s.dia && parche.hora_inicio === aHora(x.ini) && !('profesora_id' in parche) && !('aula_id' in parche)) return;
    const destino = [`${DIAS[dia]} ${parche.hora_inicio}–${parche.hora_fin}`, 'profesora_id' in parche ? `profesora: ${pPor.get(recurso)?.nombre || '—'}` : '', 'aula_id' in parche ? `aula: ${aPor.get(recurso)?.nombre || '—'}` : ''].filter(Boolean).join(' · ');
    if (!await confirmar({ titulo: 'Confirmar cambio', texto: `¿Mover ${x.g.nombre} de ${DIAS[x.s.dia]} ${aHora(x.ini)}–${aHora(x.fin)} a ${destino}?`, ok: 'Mover' })) return;
    try { await api.upd('ac_sesiones', id, parche); toast('Sesión movida'); recargar(); } catch (ex) { toast('No se ha movido: ' + ex.message, 'error'); }
  }
  let agarre = 0; // minutos entre el inicio de la sesión y el punto por el que se ha cogido (para soltarla donde se ve)
  const arrastrable = (el, x) => {
    if (!editor) return;
    el.setAttribute('draggable', 'true');
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', x.s.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('arrastrando');
      agarre = el.classList.contains('ac-cal-ses') ? Math.max(0, Math.round((e.clientY - el.getBoundingClientRect().top) / PX) * PASO) : 0;
    });
    el.addEventListener('dragend', () => el.classList.remove('arrastrando'));
  };
  const soltable = (el, alSoltar) => {
    if (!editor) return;
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const id = e.dataTransfer.getData('text/plain'); if (id) alSoltar(id, e); });
  };

  // ---------- 1) por franjas, en cascada como el Excel ----------
  // horario del próximo curso: resumen de la comprobación y lista de los de L5 que pasan a Teens (se colocan a mano)
  function tarjetasProximo() {
    const D = borr?.datos; if (!D?.resumen?.total) return null;
    const r = D.resumen; const enTeens = new Set(grupos.filter((g) => /teens/i.test(g.modalidad || '')).flatMap((g) => g.miembros.filter((m) => !m.fecha_baja).map((m) => m.alumno_id)));
    const pend = (D.pasanTeens || []).filter((x) => !enTeens.has(x.alumno_id));
    const nomA = (id) => { const a = aluPor.get(id); return a ? nomAp(a) : 'Alumno'; };
    return h('div', { class: 'ac-prox' },
      h('div', { class: 'card ac-prox-res small' }, h('strong', {}, `Horario ${curso.nombre} creado a partir de ${cursoReal.nombre}`), ' · ',
        `${r.alumnos} alumnos comprobados: ${r.quedan} plazas se quedan, ${r.suben} suben de nivel (mismo día y hora), ${r.teens} pasan a Teens, ${r.marcadosSube} Teens deberían subir, ${r.marcadosEdad + r.sinFecha} no van por su edad${r.sinFecha ? ` (${r.sinFecha} sin fecha de nacimiento)` : ''}.`,
        r.faltan?.length ? h('div', { class: 'ac-aviso-rojo' }, `Atención: faltan ${r.faltan.length}: ${r.faltan.join(', ')}`) : h('span', { class: 'pill ok', style: 'margin-left:6px' }, 'No falta nadie'),
        r.gruposCreados?.length ? h('div', { class: 'muted' }, `Grupos nuevos: ${r.gruposCreados.join(' · ')}`) : null),
      (D.pasanTeens || []).length ? h('div', { class: 'card ac-prox-teens' }, h('strong', {}, `Acaban L5 y pasan a TEENS: ${pend.length} por colocar`, pend.length < D.pasanTeens.length ? h('span', { class: 'muted small' }, ` (${D.pasanTeens.length - pend.length} ya colocados)`) : null),
        h('p', { class: 'small muted' }, 'Colócalos a mano en un grupo de Teens (botón «+» del grupo o escribiendo en un hueco). Al colocarlos desaparecen de esta lista.'),
        pend.length ? h('ul', { class: 'ac-prox-l small' }, pend.sort((a, b) => nomA(a.alumno_id).localeCompare(nomA(b.alumno_id), 'es')).map((x) => h('li', {}, h('strong', {}, nomA(x.alumno_id)), ` · ${x.anio || '¿?'} · venía de ${x.desde} (${x.dias.map((k) => DIAS_CORTO[k]).join('-')} ${x.hora || ''})`))) : null) : null);
  }
  function franjas() {
    const q = norm(busca);
    const base = [...sesiones, ...cerradas]; // los grupos sin alumnos también salen (en blanco) para tenerlos en cuenta al inscribir
    const visibles = base.filter((x) => (hoja === 'todos' || hojaDe(x.g) === hoja) && (!diasSel.length || diasSel.includes(x.s.dia)) && (!profSel || x.prof === profSel) && (!nivelSel || ordenNivel(x.g) === Number(nivelSel))
      && (!q || norm(x.g.nombre).includes(q) || norm(x.g.nombre_anterior).includes(q) || norm(x.s.codigo).includes(q) || (veMiembros(x.g) && alumnosDe(x.g).some((a) => norm(a.n).includes(q))) || (x.g.pendientes || []).some((p) => norm(nombrePend(p)).includes(q))));
    if (!visibles.length) return h('div', { class: 'card empty' }, base.length ? 'Ninguna sesión coincide con el filtro.' : 'Todavía no hay sesiones. Crea grupos con sus sesiones en «Grupos».');
    const ordenDias = hoja === 'extra' ? [1, 2, 3, 4, 5, 6] : ORDEN_DIAS; // extraescolares: L, M, X, J, V seguidos
    const dias = diasSel.length ? ordenDias.filter((d) => diasSel.includes(d)) : ordenDias.filter((d) => d <= 5 || visibles.some((x) => x.s.dia === d));
    // franjas: por hora en la academia; las extraescolares, por colegio (FEDAC, Elvira Cuyàs, Mas Rampinyo… no se mezclan)
    // orden de los colegios: Mas Rampinyo, Elvira Cuyàs, FEDAC (los demás detrás)
    const ordenCole = (c) => { const n = norm(c || ''); const i = ['rampinyo', 'elvira', 'fedac'].findIndex((k) => n.includes(k)); return i < 0 ? 9 : i; };
    const bandaDe = (x) => (hojaDe(x.g) === 'extra' ? `c:${ordenCole(x.g.colegio)}:${x.g.colegio || 'Sin colegio'}` : `t:${String(x.ini).padStart(4, '0')}`);
    const turnos = [...new Set(visibles.map(bandaDe))].sort();
    // línea negra entre L·X | M·J | V (cada pareja de días es como un mismo grupo)
    const parDe = (d) => (hoja === 'extra' ? d : d === 1 || d === 3 ? 0 : d === 2 || d === 4 ? 1 : 2); // extraescolares: línea entre cada día
    const sepDe = (i) => (i > 0 && parDe(dias[i]) !== parDe(dias[i - 1]) ? ' sep' : '');
    const out = h('div', { class: 'ac-cas', style: `--cols:${dias.length}` },
      h('div', { class: 'ac-cas-cab' }, dias.map((d, i) => h('div', { class: 'ac-cas-dia' + sepDe(i) }, DIAS[d]))));
    let nTurno = 0;
    turnos.forEach((banda) => {
      const xs = visibles.filter((x) => bandaDe(x) === banda);
      const esCole = banda.startsWith('c:'); const t = esCole ? null : Math.min(...xs.map((x) => x.ini));
      const fin = Math.max(...xs.map((x) => x.fin));
      out.append(h('div', { class: 'ac-cas-turno' + (esCole ? ' cole' : '') }, esCole
        ? [h('strong', {}, `Extraescolares · ${banda.split(':').slice(2).join(':')}`), h('span', {}, ` · ${new Set(xs.map((x) => x.g.id)).size} grupo(s)`)]
        : [h('strong', {}, `${aHora(t)} – ${aHora(fin)}`), h('span', {}, ` · ${['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'][nTurno++] || `${nTurno}.º`} turno · ${new Set(xs.map((x) => x.g.id)).size} grupo(s)`)]));
      // una línea por nivel (y si hay dos grupos del mismo nivel a la vez, una línea para cada uno): todo cuadrado como en el Excel
      // si en el colegio hay un solo grupo por día (Elvira, FEDAC), todos los niveles van en la misma línea para ahorrar espacio
      const unaLinea = esCole && dias.every((d) => xs.filter((x) => x.s.dia === d).length <= 1);
      const niveles = unaLinea ? ['todos'] : [...new Set(xs.map((x) => ordenNivel(x.g)))].sort((a, b) => a - b);
      xs.sort((a, b) => a.ini - b.ini);
      for (const nv of niveles) {
        const porDia = new Map(dias.map((d) => [d, xs.filter((x) => x.s.dia === d && (nv === 'todos' || ordenNivel(x.g) === nv)).sort((a, b) => a.g.nombre.localeCompare(b.g.nombre, 'es', { numeric: true }))]));
        const lineas = Math.max(...[...porDia.values()].map((l) => l.length));
        for (let k = 0; k < lineas; k++) {
          const enLinea = [...porDia.values()].map((l) => l[k]).filter(Boolean);
          const medidas = enLinea.map((x) => medir(x));
          const filasN = Math.max(...enLinea.map((x) => maxDe(x.g)), ...medidas.map((m) => m.total));
          const esperaN = Math.max(0, ...medidas.map((m) => m.espera));
          const fila_ = h('div', { class: 'ac-cas-fila' });
          for (const d of dias) {
            const x = porDia.get(d)[k];
            // hueco: el grupo que podría existir a esa hora y nivel (sale atenuado; al apuntar a alguien se crea y se activa)
            const posible = !x && k === 0 && !profSel && !q && enLinea.length ? tarjetaHueco(enLinea[0], d, filasN, esperaN) : null;
            const celda = h('div', { class: 'ac-fr-bloque' + (x ? '' : ' hueco') + sepDe(dias.indexOf(d)), 'data-dia': d, 'data-min': t ?? (x || enLinea[0])?.ini ?? '' }, x ? tarjeta(x, q, filasN, esperaN) : posible);
            soltable(celda, (id) => { const y = [...sesiones, ...cerradas].find((z) => z.s.id === id); mover(id, d, t ?? y?.ini ?? 0, TODOS); });
            fila_.append(celda);
          }
          out.append(fila_);
        }
      }
    });
    return out;
  }
  // nº de alumnos de ese día y de la lista de espera (para que todas las tarjetas de una línea tengan el mismo alto)
  function medir(x) {
    const d = x.s.dia; const ve = veMiembros(x.g);
    return { total: ve ? alumnosDe(x.g, d).length + pendientesDe(x.g, 'alta', d).length : 0, espera: ve ? pendientesDe(x.g, 'espera', d).length : 0 };
  }
  function tarjeta(x, q, filasN = MAX_ALUMNOS, esperaN = 0) {
    const g = x.g; const d = x.s.dia; const ve = veMiembros(g); const MAX = maxDe(g);
    const diasG = [...new Set(g.sesiones.map((s) => s.dia))];
    const al = ve ? alumnosDe(g, d) : []; const altas = pendientesDe(g, 'alta', d); const esp = pendientesDe(g, 'espera', d);
    const p = pPor.get(x.prof); const n = al.length + altas.length;
    const hit = (s) => (q && norm(s).includes(q) ? ' hit' : '');
    // los que vienen todos los días del grupo arriba (mismo número en L y X / M y J); los de un solo día desde abajo; los huecos en medio
    const todosLosDias = (dd) => !dd?.length || diasG.every((k) => dd.includes(k));
    const diasDe = (dd) => `(${(dd?.length ? dd : diasG).slice().sort((a, b) => a - b).map((k) => DIAS_CORTO[k]).join('-')})`;
    const anio = (a) => (a?.fecha_nacimiento ? String(a.fecha_nacimiento).slice(0, 4) : '');
    const items = [
      ...al.map((a) => ({ dos: todosLosDias(a.m.dias), n: a.n, anio: anio(a.a), fuera: fueraDeEdad(a.a, g), diasTxt: diasDe(diasAlumno.has(a.a.id) ? [...diasAlumno.get(a.a.id)] : a.m.dias), cls: '', m: a.m, a: a.a })),
      ...altas.map((pe) => { const a = pe.alumno_id ? aluPor.get(pe.alumno_id) : null; return { dos: todosLosDias(pe.dias), n: nombrePend(pe), anio: anio(a), fuera: fueraDeEdad(a, g), diasTxt: diasDe(pe.dias), cls: ' ac-amarillo', pe, a }; }),
    ];
    const dos = diasG.length > 1 ? items.filter((it) => it.dos) : items; const uno = diasG.length > 1 ? items.filter((it) => !it.dos) : [];
    const huecos = Array(filasN).fill(null);
    dos.forEach((it, k) => { huecos[k] = it; });
    if (dos.length + uno.length <= MAX) uno.forEach((it, k) => { huecos[MAX - uno.length + k] = it; });
    else uno.forEach((it, k) => { huecos[dos.length + k] = it; });
    const anios = [...new Set(items.map((it) => it.anio).filter(Boolean))].sort();
    const filas = huecos.map((it, k) => {
      const est = it ? estadoAl(it.a) : ''; const conf = it?.a ? conflictoAl.get(it.a.id) : null;
      const li = it
        ? alumnoLi(it, x, k, [it.pe ? 'Apuntado a mano: falta terminar la inscripción' : '', est === 'no-matr' ? `No ha completado la inscripción: falta ${faltaDe(it.a).join(' y ')}` : '', conf ? `Revisar: ${conf}` : '', it.a && marcasB[it.a.id] ? marcasB[it.a.id].motivo : '', it.dos ? '' : 'Viene un solo día', it.fuera ? `Fuera de rango de edad (grupo: ${g.anios_nacimiento})` : ''].filter(Boolean).join(' · '), hit,
          h('span', { class: 'ac-num' }, `${k + 1}.`), h('span', {}, it.n, h('small', { class: 'ac-dias' }, ` ${it.diasTxt}`)), h('span', { class: 'ac-anio' + (anios.indexOf(it.anio) === 1 ? ' b' : anios.indexOf(it.anio) > 1 ? ' c' : '') }, it.anio))
        : h('li', { class: 'vacio' + (editor && ve ? ' ed' : ''), title: editor && ve ? 'Pulsa para escribir aquí un alumno' : '', onclick: editor && ve ? (e) => escribirEnHueco(e.currentTarget, g, d, k) : null }, h('span', { class: 'ac-num' }, `${k + 1}.`));
      if (it && est && !it.pe) li.classList.add(est);
      if (it && conf && !it.pe) li.classList.add('conflicto');
      if (it?.a && marcasB[it.a.id] && !it.pe) li.classList.add(marcasB[it.a.id].tipo);
      if (!it) soltarAlumno(li, g, d);
      if (k === MAX - 1) li.classList.add('ac-cap-fin'); // línea roja: máximo de plazas (Kids 10, Teens y Adults 8); los que pasen quedan debajo
      return li;
    });
    const [bg, fg] = colorCab(g);
    const esperaFilas = esp.map((pe) => {
      const f = h('div', { class: 'ac-espera-f small' + hit(nombrePend(pe)) + (editor ? ' ed' : ''), onclick: editor ? () => abrirPendiente(g, pe) : null },
        h('span', {}, nombrePend(pe)), h('span', {}, pe.telefono || ''), h('span', {}, pe.nota || ''), h('span'));
      arrastraAlumno(f, { pe, g, d }); return f;
    });
    for (let k = esp.length; k < esperaN; k++) esperaFilas.push(h('div', { class: 'ac-espera-f small vacia' }, h('span', {}, ' ')));
    const el = h('article', { class: 'ac-fr-card' + (g.activo ? '' : ' cerrado'), style: `--c:${colorDe(x)}` },
      h('header', { class: 'ac-fr-cab', style: `background:${bg};color:${fg}` }, h('strong', { class: 'ac-fr-nombre', title: `${g.nombre}${g.nombre_anterior ? ` (antes ${g.nombre_anterior})` : ''} · abrir la ficha del grupo`, onclick: () => abrirFicha(g) }, x.s.codigo ? h('span', { class: 'ac-fr-cod' }, x.s.codigo) : null, cabCorta(g)),
        h('span', { class: 'small' }, `${DIAS[d]} ${aHora(x.ini)}-${aHora(x.fin)}`),
        editor ? h('button', { class: 'btn small ghost ac-fr-ed', type: 'button', style: `color:${fg}`, title: 'Editar esta sesión (hora, profesora, aula)', onclick: (e) => { e.stopPropagation(); abrirSesion(x); } }, '✎') : null),
      h('div', { class: 'ac-fr-meta small' },
        !g.activo ? h('span', {}, ' ') : h('span', {}, p ? h('span', {}, h('span', { class: 'ac-punto', style: `background:${p.color}` }), p.nombre) : h('span', { class: 'muted' }, 'sin profesora')),
        g.colegio ? h('span', { class: 'ac-cole', title: 'Colegio (extraescolar fuera del centro)' }, g.colegio) : null,
        g.anios_nacimiento ? h('span', {}, g.anios_nacimiento) : null,
        g.nivel ? h('span', { class: 'ac-niv', style: `background:${bg};color:${fg}` }, nivelCorto(g.nivel)) : null,
        g.activo && aPor.get(x.aula) ? h('span', {}, aPor.get(x.aula).nombre) : null,
        ve && g.activo ? pill(`${n}/${MAX}`, n > MAX ? 'warn' : n === MAX ? 'ok' : 'off') : null,
        editor && ve ? h('button', { class: 'ac-fr-add', type: 'button', title: 'Añadir alumno a este grupo', 'aria-label': `Añadir alumno a ${g.nombre}`, onclick: (e) => { e.stopPropagation(); nuevoAlumno({ g, d }); } }, '+') : null),
      ve ? h('ol', { class: 'ac-fr-alu' }, filas) : h('div', { class: 'small muted' }, 'Alumnos no visibles'),
      ve ? h('div', { class: 'ac-espera' },
        h('div', { class: 'ac-espera-cab small' }, h('span', {}, 'En espera'), h('span', {}, 'Tel.'), h('span', {}, 'Nuevo/cambio'),
          editor ? h('button', { class: 'btn small ghost', type: 'button', title: 'Añadir a la lista de espera', onclick: () => abrirPendiente(g, null, 'espera', d) }, '+') : h('span')),
        esperaFilas) : null);
    arrastrable(el.querySelector('.ac-fr-cab'), x); // se arrastra el grupo cogiéndolo por su cabecera; los nombres se arrastran solos
    soltarAlumno(el, g, d);
    return el;
  }
  // crea (sin activar) un grupo como g0 un día y hora: mismo nivel, modalidad y años
  async function crearGrupoComo(g0, d, ini, fin) {
    const nombre = nombreGrupo(g0, [d], aHora(ini)); // «KIDS · V · 17:00 · L1»
    const g = await api.ins('ac_grupos', { curso_id: curso.id, nombre, modalidad: g0.modalidad, nivel: g0.nivel, anios_nacimiento: g0.anios_nacimiento, colegio: g0.colegio || null, capacidad: maxDe(g0), activo: false });
    const s = await api.ins('ac_sesiones', { grupo_id: g.id, dia: d, hora_inicio: aHora(ini), hora_fin: aHora(fin) });
    return { ...g, sesiones: [s], miembros: [], pendientes: [] };
  }
  // grupo «posible» en un hueco: mismo nivel, modalidad, años y horario que los de su línea, sin profesora ni alumnos
  function tarjetaHueco(modelo, d, filasN, esperaN) {
    const g0 = modelo.g;
    const crear = () => crearGrupoComo(g0, d, modelo.ini, modelo.fin);
    const conGrupo = (fn) => async () => { try { fn(await crear()); } catch (ex) { toast('No se ha creado el grupo: ' + ex.message, 'error'); } };
    const [bg, fg] = colorCab(g0);
    const filas = Array.from({ length: filasN }, (_, k) => h('li', { class: 'vacio' + (editor ? ' ed' : '') + (k === maxDe(g0) - 1 ? ' ac-cap-fin' : ''), title: editor ? 'Pulsa para escribir aquí un alumno (se crea el grupo)' : '', onclick: editor ? (e) => escribirEnHueco(e.currentTarget, null, d, k, { g0, d, ini: modelo.ini, fin: modelo.fin }) : null }, h('span', { class: 'ac-num' }, `${k + 1}.`)));
    const el = h('article', { class: 'ac-fr-card posible', title: 'Grupo posible: todavía no existe. Apunta a alguien (o arrastra un nombre aquí) para crearlo.' },
      h('header', { class: 'ac-fr-cab', style: `background:${bg};color:${fg}` }, h('strong', { class: 'ac-fr-nombre' }, `${nivelCorto(g0.nivel) || g0.modalidad || ''}`), h('span', { class: 'small' }, `${DIAS[d]} ${aHora(modelo.ini)}-${aHora(modelo.fin)}`)),
      h('div', { class: 'ac-fr-meta small' }, h('span', {}, ' '), g0.anios_nacimiento ? h('span', {}, g0.anios_nacimiento) : null,
        editor ? h('button', { class: 'ac-fr-add', type: 'button', title: 'Añadir alumno (se crea este grupo)', 'aria-label': 'Añadir alumno a este grupo posible', onclick: (e) => { e.stopPropagation(); nuevoAlumno({ hueco: { g0, d, ini: modelo.ini, fin: modelo.fin }, d }); } }, '+') : null),
      h('ol', { class: 'ac-fr-alu' }, filas),
      h('div', { class: 'ac-espera' }, h('div', { class: 'ac-espera-cab small' }, h('span', {}, 'En espera'), h('span', {}, 'Tel.'), h('span', {}, 'Nuevo/cambio'),
        editor ? h('button', { class: 'btn small ghost', type: 'button', title: 'Crea este grupo y apunta a alguien en su lista de espera', onclick: conGrupo((g) => abrirPendiente(g, null, 'espera', d)) }, '+') : h('span')),
      ...Array.from({ length: esperaN }, () => h('div', { class: 'ac-espera-f small vacia' }, h('span', {}, ' ')))));
    if (editor) {
      el.addEventListener('dragover', (e) => { if (!arrastrado) return; e.preventDefault(); e.stopPropagation(); el.classList.add('drop-al'); });
      el.addEventListener('dragleave', () => el.classList.remove('drop-al'));
      el.addEventListener('drop', (e) => { if (!arrastrado) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('drop-al'); const info = arrastrado; arrastrado = null; const quien = info.a ? nomAp(info.a) : nombrePend(info.pe);
        confirmar({ titulo: 'Confirmar cambio', texto: `¿Pasar a ${quien} de ${info.g.nombre} a un grupo nuevo de ${etiquetaNivel(ordenNivel(g0))} el ${DIAS[d].toLowerCase()} ${aHora(modelo.ini)}? (se crea el grupo)`, ok: 'Mover' }).then((ok) => { if (ok) conGrupo((g) => moverAlumno(info, g, d, true))(); }); });
    }
    return el;
  }
  // escribir un alumno directamente en una plaza libre: si el nombre es de un alumno con ficha, entra en el grupo;
  // si no, queda apuntado a mano (amarillo). Plazas de arriba = todos los días del grupo; de la mitad para abajo = solo ese día.
  const listaAl = h('datalist', { id: 'ac-hor-alumnos' });
  function escribirEnHueco(li, dameGrupo, d, k, hueco) {
    if (li.querySelector('input')) return;
    if (!listaAl.childElementCount) listaAl.append(...alumnos.filter((a) => a.estado !== 'baja' && a.estado !== 'BAJA').map((a) => h('option', { value: nomAp(a) })));
    if (!listaAl.isConnected) document.body.append(listaAl);
    const unDia = k >= maxDe(dameGrupo && typeof dameGrupo !== 'function' ? dameGrupo : hueco?.g0) / 2;
    const inp = h('input', { type: 'text', class: 'ac-hueco-in', list: 'ac-hor-alumnos', placeholder: unDia ? `Nombre (solo ${DIAS_CORTO[d]})` : 'Nombre (todos los días)', 'aria-label': 'Alumno en esta plaza' });
    let hecho = false;
    // al escribir el nombre se abre la ventana de alta con lo escrito: hay que completar los datos obligatorios
    const fin = (seguir) => {
      if (hecho) return; hecho = true;
      const txt = inp.value.trim(); inp.remove();
      if (seguir && txt) nuevoAlumno({ g: hueco ? null : dameGrupo, hueco, d, texto: txt, soloDia: unDia });
    };
    inp.setAttribute('enterkeyhint', 'done'); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } if (e.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    li.append(inp); inp.focus();
  }

  // ---------- añadir alumno: nombre, apellidos, contacto del padre/madre, días y grupo (con plaza libre los dos días) ----------
  // sin plaza libre: se puede apuntar igualmente, pero con doble confirmación
  async function confirmarSinPlaza(llenos) {
    const txt = llenos.map(({ o, k, n }) => `${o.nombre} el ${DIAS[k].toLowerCase()} (${n}/${maxDe(o)})`).join(', ');
    if (!await confirmar({ titulo: 'No hay plaza libre', texto: `No queda plaza en ${txt}. ¿Quieres apuntarlo igualmente?`, ok: 'Sí, apuntar', peligro: true })) return false;
    return confirmar({ titulo: '¿Estás seguro?', texto: `El grupo superará el máximo de ${maxDe(llenos[0]?.o)} alumnos (${llenos.map(({ o, n }) => `${o.nombre}: ${n + 1}`).join(', ')}). Confirma de nuevo para apuntarlo.`, ok: 'Confirmar', peligro: true });
  }
  const ocupadosDia = (g, d) => activos(g).filter((m) => !m.dias?.length || m.dias.includes(d)).length + pendientesDe(g, 'alta', d).length;
  async function nuevoAlumno({ g: g0, hueco, d: d0, texto = '', soloDia = false } = {}) {
    ocultarPop(); cerrarEditorAl();
    const g0r = typeof g0 === 'function' ? await g0() : g0;
    const ya = texto ? alumnos.find((x) => norm(nomAp(x)) === norm(texto)) : null;
    const resp = ya?.responsable_id ? (await api.responsables().catch(() => [])).find((r) => r.id === ya.responsable_id) : null;
    const partes = texto.trim().split(/\s+/);
    const opcionesGrupo = grupos.slice().sort((p, q) => ordenNivel(p) - ordenNivel(q) || p.nombre.localeCompare(q.nombre, 'es', { numeric: true }))
      .map((o) => [o.id, `${o.nombre} · ${sesionesTexto(o)}${o.activo ? '' : ' (sin abrir)'}`]);
    if (hueco) opcionesGrupo.unshift(['__hueco', `Nuevo grupo ${etiquetaNivel(ordenNivel(hueco.g0))} · ${DIAS[hueco.d]} ${aHora(hueco.ini)} (se crea)`]);
    const d = drawer({ titulo: 'Añadir alumno', ancho: 520 });
    const F = {
      nombre: h('input', { type: 'text', value: ya ? ya.nombre : partes[0] || '', disabled: !!ya }), apellidos: h('input', { type: 'text', value: ya ? ya.apellidos : partes.slice(1).join(' '), disabled: !!ya }),
      nac: h('input', { type: 'date', value: ya?.fecha_nacimiento || '', disabled: !!ya?.fecha_nacimiento }),
      tel: h('input', { type: 'tel', value: resp?.telefono || '', placeholder: 'Teléfono del padre/madre' }), mail: h('input', { type: 'email', value: resp?.email || '', placeholder: 'Email del padre/madre' }),
      grupo: sel(opcionesGrupo, hueco ? '__hueco' : g0r?.id || '', { vacio: 'Elige grupo…' }), dias: sel([], ''),
    };
    F.grupo.setAttribute('aria-label', 'Grupo'); F.dias.setAttribute('aria-label', 'Días');
    // días posibles según el grupo: sus días, las combinaciones permitidas que tocan alguno de ellos y cada día suelto
    const grupoSel = () => (F.grupo.value === '__hueco' ? { ...hueco.g0, id: '__hueco', sesiones: [{ dia: hueco.d, hora_inicio: aHora(hueco.ini), hora_fin: aHora(hueco.fin) }], miembros: [], pendientes: [], activo: false } : grupos.find((o) => o.id === F.grupo.value));
    const pintarDias = () => {
      const g = grupoSel(); clear(F.dias); if (!g) return;
      const dg = [...new Set(g.sesiones.map((s2) => s2.dia))].sort((p, q) => p - q);
      const ops = [];
      if (dg.length > 1) ops.push([dg.join(','), dg.map((k) => DIAS_CORTO[k]).join('-')]);
      COMBOS.filter((c) => c.some((k) => dg.includes(k)) && c.join(',') !== dg.join(',')).forEach((c) => ops.push([c.join(','), comboTxt(c)]));
      dg.forEach((k) => ops.push([String(k), `Solo ${DIAS[k].toLowerCase()}`]));
      ops.forEach(([v, t]) => F.dias.append(h('option', { value: v }, t)));
      const pref = (soloDia && d0 && dg.includes(d0)) || dg.length === 1 ? String(d0 && dg.includes(d0) ? d0 : dg[0]) : dg.join(',');
      F.dias.value = ops.some(([v]) => v === pref) ? pref : ops[0]?.[0] || '';
    };
    F.grupo.addEventListener('change', pintarDias); pintarDias();
    d.cuerpo.append(h('div', { class: 'form-section' },
      ya ? h('p', { class: 'small', style: 'grid-column:1/-1' }, `Alumno ya existente: ${nomAp(ya)}.`) : null,
      campo('Nombre', F.nombre, { req: true }), campo('Apellidos', F.apellidos, { req: true }), campo('Fecha de nacimiento', F.nac),
      campo('Teléfono padre/madre', F.tel), campo('Email padre/madre', F.mail),
      campo('Grupo', F.grupo, { full: true, req: true }), campo('Días', F.dias, { full: true, req: true })),
      h('p', { class: 'small muted' }, 'Hace falta el teléfono o el email. Si viene dos días, se comprueba que haya plaza libre (máximo 10) los dos días; si el segundo día es en otro grupo, se busca el del mismo nivel a la misma hora.'));
    const guardar = guardarBoton('Añadir', async () => {
      const nombre = F.nombre.value.trim(); const apellidos = F.apellidos.value.trim(); const tel = F.tel.value.trim(); const mail = F.mail.value.trim();
      if (!nombre || !apellidos) { toast('Faltan el nombre y los apellidos.', 'error'); return; }
      if (!tel && !mail) { toast('Falta el teléfono o el email del padre/madre.', 'error'); return; }
      if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { toast('El email no es válido.', 'error'); return; }
      const g = grupoSel(); if (!g) { toast('Elige el grupo.', 'error'); return; }
      if (!F.dias.value) { toast('Elige los días.', 'error'); return; }
      const dias = F.dias.value.split(',').map(Number);
      const sesG = g.sesiones[0]; const ini = aMin(sesG.hora_inicio); const fin = aMin(sesG.hora_fin);
      // grupo de cada día y plaza libre
      const destino = new Map(); const nv = ordenNivel(g); const hj = hojaDe(g); const llenos = [];
      for (const k of dias) {
        let o = g.sesiones.some((s2) => s2.dia === k) ? g : grupos.filter((x) => ordenNivel(x) === nv && hojaDe(x) === hj && x.sesiones.some((s2) => s2.dia === k && aMin(s2.hora_inicio) === ini)).sort((p, q) => Number(q.activo) - Number(p.activo))[0];
        if (!o) { toast(`No hay grupo de ${etiquetaNivel(nv)} el ${DIAS[k].toLowerCase()} a las ${aHora(ini)}: no se puede apuntar ${comboTxt(dias)}.`, 'error'); return; }
        const n = o.id === '__hueco' ? 0 : ocupadosDia(o, k);
        if (n >= maxDe(o)) llenos.push({ o, k, n });
        if (!destino.has(o.id)) destino.set(o.id, { o, dias: [] });
        destino.get(o.id).dias.push(k);
      }
      if (ya && [...destino.values()].some(({ o }) => o.miembros.some((m) => m.alumno_id === ya.id && !m.fecha_baja))) { toast(`${nomAp(ya)} ya está en ese grupo.`, 'error'); return; }
      if (llenos.length && !await confirmarSinPlaza(llenos)) return;
      const alu = ya || { nombre, apellidos, fecha_nacimiento: F.nac.value || null };
      const avEdad = avisosAlumnoGrupo(alu, g, []).filter((t) => t.startsWith('Alumno fuera de rango de edad'));
      if (avEdad.length && !await confirmarAvisos(avEdad)) return;
      if (!ya) {
        const dup = alumnos.find((x) => norm(nomAp(x)) === norm(`${nombre} ${apellidos}`));
        if (dup && !await confirmar({ titulo: 'Posible alumno repetido', texto: `Ya existe ${nomAp(dup)}. ¿Crear otro igualmente?`, ok: 'Crear igualmente' })) return;
      }
      try {
        let a = ya;
        if (borr && !ya) { // en un borrador no se crean alumnos: queda apuntado a mano (con nombre y teléfono) en cada grupo
          for (let { o, dias: dd } of destino.values()) {
            if (o.id === '__hueco') o = await crearGrupoComo(hueco.g0, hueco.d, hueco.ini, hueco.fin);
            const diasO = [...new Set(o.sesiones.map((s2) => s2.dia))];
            await api.ins('ac_grupo_pendientes', { grupo_id: o.id, tipo: 'alta', nombre: `${nombre} ${apellidos}`, telefono: tel || mail || null, nota: 'NUEVO', dias: diasO.every((k) => dias.includes(k)) ? null : dias.filter((k) => diasO.includes(k)), orden: (o.pendientes || []).length + 1 });
            if (!o.activo) await api.upd('ac_grupos', o.id, { activo: true });
          }
          toast('Apuntado a mano en el borrador'); d.cerrar(); recargar(); return;
        }
        if (ya && borr) { /* en un borrador no se tocan los datos del alumno, solo su sitio en el horario */ }
        else if (ya) {
          if (ya.responsable_id) { const p = {}; if (tel && !resp?.telefono) p.telefono = tel; if (mail && !resp?.email) p.email = mail; if (Object.keys(p).length) await api.upd('ac_responsables', ya.responsable_id, p); }
          else { const r = await api.ins('ac_responsables', { telefono: tel || null, email: mail || null }); await api.upd('ac_alumnos', ya.id, { responsable_id: r.id }); }
          if (F.nac.value && !ya.fecha_nacimiento) await api.upd('ac_alumnos', ya.id, { fecha_nacimiento: F.nac.value });
        } else {
          const r = await api.ins('ac_responsables', { telefono: tel || null, email: mail || null });
          a = await api.ins('ac_alumnos', { nombre, apellidos, fecha_nacimiento: F.nac.value || null, estado: 'prematricula', responsable_id: r.id, modalidad: g.modalidad || null, nivel: g.nivel || null, fecha_entrada: new Date().toISOString().slice(0, 10) });
        }
        const hoy = new Date().toISOString().slice(0, 10);
        for (let { o, dias: dd } of destino.values()) {
          if (o.id === '__hueco') o = await crearGrupoComo(hueco.g0, hueco.d, hueco.ini, hueco.fin);
          const diasO = [...new Set(o.sesiones.map((s2) => s2.dia))];
          const nd = diasO.every((k) => dd.includes(k)) ? null : dd;
          const prev = o.miembros.find((m) => m.alumno_id === a.id);
          if (prev) await api.upd('ac_alumno_grupo', prev.id, { fecha_baja: null, dias: nd }); else await api.ins('ac_alumno_grupo', { alumno_id: a.id, grupo_id: o.id, fecha_alta: hoy, dias: nd });
          if (!o.activo) await api.upd('ac_grupos', o.id, { activo: true });
        }
        toast(`${nombre} ${apellidos} apuntado (${comboTxt(dias)})`); d.cerrar(); recargar();
      } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    d.pie.append(h('span'), guardar);
    setTimeout(() => (ya ? F.tel : F.nombre.value ? F.apellidos : F.nombre).focus(), 50);
  }
  function alumnoLi(it, x, k, titulo, hit, ...hijos) {
    const li = h('li', { class: 'ac-fr-a' + it.cls + hit(it.n) + (it.dos ? '' : ' uno') + (it.fuera ? ' fuera-edad' : '') + (editor ? ' ed' : ''), title: titulo,
      onclick: editor ? (e) => { e.stopPropagation(); it.pe ? abrirPendiente(x.g, it.pe) : editarAlumno(it, x.g, li); } : null }, ...hijos);
    arrastraAlumno(li, { m: it.m, pe: it.pe, g: x.g, d: x.s.dia, a: it.a });
    return li;
  }

  // ---------- cambiar a un alumno de grupo arrastrando su nombre ----------
  let arrastrado = null; // { m | pe, g, d, a }
  function arrastraAlumno(el, info) {
    if (!editor) return;
    el.setAttribute('draggable', 'true');
    el.addEventListener('dragstart', (e) => { e.stopPropagation(); ocultarPop(); arrastrado = info; e.dataTransfer.setData('application/x-alumno', '1'); e.dataTransfer.effectAllowed = 'move'; el.classList.add('arrastrando'); });
    el.addEventListener('dragend', () => { el.classList.remove('arrastrando'); setTimeout(() => { arrastrado = null; }, 0); });
  }
  function soltarAlumno(el, g, d) {
    if (!editor) return;
    el.addEventListener('dragover', (e) => { if (!arrastrado) return; e.preventDefault(); e.stopPropagation(); el.classList.add('drop-al'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-al'));
    el.addEventListener('drop', (e) => { if (!arrastrado) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('drop-al'); const info = arrastrado; arrastrado = null; moverAlumno(info, g, d); });
  }
  async function moverAlumno(info, g2, d2, yaConfirmado = false) {
    const g1 = info.g; const diasG1 = [...new Set(g1.sesiones.map((s) => s.dia))]; const diasG2 = [...new Set(g2.sesiones.map((s) => s.dia))];
    const dias0 = info.m ? info.m.dias : info.pe.dias;
    const unDia = diasG1.length > 1 && dias0?.length && !diasG1.every((k) => dias0.includes(k)); // venía solo un día: pasa a venir el día donde se suelta
    const dias = unDia && diasG2.length > 1 ? [d2] : null;
    if (g1.id === g2.id && JSON.stringify(dias0 || null) === JSON.stringify(dias)) return;
    // confirmación de cada cambio (y, si queda fuera de edad, el aviso va en la misma ventana)
    const quien = info.a ? nomAp(info.a) : nombrePend(info.pe);
    const avEdad = info.a && g1.id !== g2.id ? avisosAlumnoGrupo(info.a, g2, []).filter((t) => t.startsWith('Alumno fuera de rango de edad')) : [];
    const diasTxt = (dd, gg) => (dd?.length ? dd : [...new Set(gg.sesiones.map((s2) => s2.dia))]).map((k) => DIAS_CORTO[k]).join('-');
    const texto = g1.id === g2.id ? `¿Cambiar a ${quien} al ${DIAS[d2].toLowerCase()} en ${g2.nombre}?` : `¿Pasar a ${quien} de ${g1.nombre} (${diasTxt(dias0, g1)}) a ${g2.nombre} (${diasTxt(dias, g2)})?`;
    const diasDest = dias || [...new Set(g2.sesiones.map((s2) => s2.dia))];
    const llenos = g1.id === g2.id ? [] : diasDest.map((k) => ({ o: g2, k, n: ocupadosDia(g2, k) })).filter((x) => x.n >= maxDe(x.o));
    if (!yaConfirmado && !await confirmar({ titulo: avEdad.length ? '¿Estás seguro? Alumno fuera de rango de edad' : 'Confirmar cambio', texto: [texto, ...avEdad].join(' '), ok: avEdad.length ? 'Aceptar' : 'Mover' })) return;
    if (llenos.length && !(info.pe && info.pe.tipo === 'espera') && !await confirmarSinPlaza(llenos)) return;
    try {
      if (info.pe) { // apuntado a mano o lista de espera: cambia de grupo / día
        await api.upd('ac_grupo_pendientes', info.pe.id, { grupo_id: g2.id, dias });
      } else if (g1.id === g2.id) {
        await api.upd('ac_alumno_grupo', info.m.id, { dias });
      } else {
        const hoy = new Date().toISOString().slice(0, 10);
        const ya = g2.miembros.find((m) => m.alumno_id === info.m.alumno_id);
        if (ya) await api.upd('ac_alumno_grupo', ya.id, { fecha_baja: null, dias }); else await api.ins('ac_alumno_grupo', { alumno_id: info.m.alumno_id, grupo_id: g2.id, fecha_alta: hoy, dias });
        await api.upd('ac_alumno_grupo', info.m.id, { fecha_baja: hoy });
      }
      if (!g2.activo && (!info.pe || info.pe.tipo === 'alta')) await api.upd('ac_grupos', g2.id, { activo: true });
      toast(`${info.a ? nomAp(info.a) : nombrePend(info.pe)} → ${g2.nombre}${dias ? ` (${DIAS_CORTO[d2]})` : ''}`); recargar();
    } catch (ex) { toast('No se ha movido: ' + ex.message, 'error'); }
  }

  // ---------- días y hora de un alumno (desde su nombre): sin tocar sus datos personales ----------
  // combinaciones posibles de dos días; también puede venir un solo día
  const COMBOS = [[1, 3], [2, 4], [1, 4], [1, 5], [2, 3], [2, 5]];
  const comboTxt = (c) => c.map((k) => DIAS_CORTO[k]).join('-');
  let editorAl = null;
  const cerrarEditorAl = () => { if (editorAl) { editorAl.remove(); editorAl = null; } };
  function editarAlumno(it, g, li) {
    cerrarEditorAl(); ocultarPop();
    const a = it.a; const nv = ordenNivel(g); const hj = hojaDe(g);
    const mismos = grupos.filter((o) => ordenNivel(o) === nv && hojaDe(o) === hj); // grupos del mismo nivel (entre los que puede moverse)
    const mias = mismos.flatMap((o) => o.miembros.filter((m) => m.alumno_id === a.id && !m.fecha_baja).map((m) => ({ o, m })));
    const diasDeM = ({ o, m }) => (m.dias?.length ? m.dias : [...new Set(o.sesiones.map((s) => s.dia))]);
    const diasAhora = [...new Set(mias.flatMap(diasDeM))].sort((p, q) => p - q);
    const sesAqui = g.sesiones.find((s2) => s2.dia === li.closest('[data-dia]')?.dataset?.dia * 1) || g.sesiones[0];
    const iniAhora = sesAqui ? aMin(sesAqui.hora_inicio) : null; const dur = sesAqui ? aMin(sesAqui.hora_fin) - aMin(sesAqui.hora_inicio) : 60;
    const horas = [...new Set(mismos.flatMap((o) => o.sesiones.map((s2) => aMin(s2.hora_inicio))))].sort((p, q) => p - q);
    const opciones = [...COMBOS.map((c) => [c.join(','), comboTxt(c)]), ...[1, 2, 3, 4, 5].map((k) => [String(k), `Solo ${DIAS[k].toLowerCase()}`])];
    const actual = diasAhora.join(',');
    if (!opciones.some(([v]) => v === actual)) opciones.unshift([actual, `${comboTxt(diasAhora)} (actual)`]);
    const F = { dias: sel(opciones, actual), hora: sel(horas.map((m2) => [String(m2), aHora(m2)]), String(iniAhora)) };
    F.dias.setAttribute('aria-label', 'Días'); F.hora.setAttribute('aria-label', 'Hora');
    const guardar = async () => {
      const dias = F.dias.value.split(',').map(Number); const t = Number(F.hora.value);
      if (F.dias.value === actual && t === iniAhora) { cerrarEditorAl(); return; }
      try {
        // para cada día, el grupo del mismo nivel que tiene clase ese día a esa hora (si no existe, se crea como los demás)
        const destino = new Map();
        for (const d of dias) {
          const cand = mismos.filter((o) => o.sesiones.some((s2) => s2.dia === d && aMin(s2.hora_inicio) === t))
            .sort((p, q) => Number(mias.some((x) => x.o.id === q.id)) - Number(mias.some((x) => x.o.id === p.id)) || Number(q.activo) - Number(p.activo) || p.nombre.localeCompare(q.nombre, 'es', { numeric: true }));
          const o = cand[0] || await crearGrupoComo(g, d, t, t + dur);
          if (!destino.has(o.id)) destino.set(o.id, { o, dias: [] });
          destino.get(o.id).dias.push(d);
        }
        const llenos = [...destino.values()].flatMap(({ o, dias: dd }) => dd.filter((k) => !o.miembros.some((m) => m.alumno_id === a.id && !m.fecha_baja && (!m.dias?.length || m.dias.includes(k))) && (o.sesiones ? ocupadosDia(o, k) : 0) >= maxDe(o)).map((k) => ({ o, k, n: ocupadosDia(o, k) })));
        if (llenos.length && !await confirmarSinPlaza(llenos)) return;
        const hoy = new Date().toISOString().slice(0, 10);
        for (const { o, dias: dd } of destino.values()) {
          const diasO = [...new Set(o.sesiones.map((s2) => s2.dia))];
          const nd = diasO.every((k) => dd.includes(k)) ? null : dd;
          const ya = o.miembros.find((m) => m.alumno_id === a.id);
          if (ya) await api.upd('ac_alumno_grupo', ya.id, { fecha_baja: null, dias: nd }); else await api.ins('ac_alumno_grupo', { alumno_id: a.id, grupo_id: o.id, fecha_alta: hoy, dias: nd });
          if (!o.activo) await api.upd('ac_grupos', o.id, { activo: true });
        }
        for (const { o, m } of mias) if (!destino.has(o.id)) await api.upd('ac_alumno_grupo', m.id, { fecha_baja: hoy });
        toast(`${nomAp(a)}: ${comboTxt(dias)} a las ${aHora(t)}`); cerrarEditorAl(); recargar();
      } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    };
    const quitar = async () => {
      if (!await confirmar({ titulo: 'Quitar del grupo', texto: `${nomAp(a)} deja ${g.nombre} (queda la fecha de baja de hoy).`, ok: 'Quitar', peligro: true })) return;
      try { await api.upd('ac_alumno_grupo', it.m.id, { fecha_baja: new Date().toISOString().slice(0, 10) }); cerrarEditorAl(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    };
    editorAl = h('div', { class: 'ac-edal', role: 'dialog', 'aria-label': 'Días y hora del alumno', onkeydown: (e) => { if (e.key === 'Escape') cerrarEditorAl(); } },
      h('strong', {}, nomAp(a)),
      h('div', { class: 'ac-edal-f' }, h('label', {}, 'Días', F.dias), h('label', {}, 'Hora', F.hora)),
      h('div', { class: 'small muted' }, `Grupos de ${etiquetaNivel(nv)}: si ese día y hora no hay grupo, se crea.`),
      h('div', { class: 'ac-edal-b' }, h('button', { class: 'btn small danger ghost', type: 'button', onclick: quitar }, 'Quitar de este grupo'),
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => { cerrarEditorAl(); import('./alumnos.js').then((mod) => mod.abrirFicha(a, ctx, recargar)); } }, 'Ficha completa'),
        h('button', { class: 'btn small primary', type: 'button', onclick: guardar }, 'Guardar')));
    document.body.append(editorAl);
    const r = li.getBoundingClientRect(); const w = editorAl.getBoundingClientRect();
    editorAl.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w.width - 8))}px`;
    editorAl.style.top = `${r.bottom + 4 + w.height > window.innerHeight ? Math.max(8, r.top - w.height - 4) : r.bottom + 4}px`;
    F.dias.focus();
    setTimeout(() => document.addEventListener('mousedown', function fuera(e) { if (editorAl && !editorAl.contains(e.target)) { cerrarEditorAl(); document.removeEventListener('mousedown', fuera); } else if (!editorAl) document.removeEventListener('mousedown', fuera); }), 0);
  }
  const abrirFicha = (g) => { ocultarPop(); if (borr) { toast('En un borrador la ficha del grupo no se abre: cambia los alumnos, días y horas desde el horario.', 'error'); return; } abrirGrupo(g, { ctx, curso, profes, aulas, alumnos, ls, recargar }); };

  // ---------- alumno apuntado a mano / lista de espera ----------
  function abrirPendiente(g, p, tipo0 = 'espera', dia0) {
    const diasG = [...new Set(g.sesiones.map((s) => s.dia))].sort((a, b) => a - b);
    const d = drawer({ titulo: p ? nombrePend(p) : tipo0 === 'alta' ? `Apuntar a mano · ${g.nombre}` : `Lista de espera · ${g.nombre}`, ancho: 480 });
    const dias0 = p ? (p.dias?.length ? p.dias : diasG) : diasG;
    const F = {
      tipo: sel([['alta', 'Apuntado a mano en el grupo (amarillo)'], ['espera', 'Lista de espera']], p?.tipo || tipo0),
      alumno: sel(alumnos.filter((a) => a.estado !== 'BAJA' || a.id === p?.alumno_id).map((a) => [a.id, nomAp(a)]).sort((a, b) => a[1].localeCompare(b[1], 'es')), p?.alumno_id || '', { vacio: '— Todavía sin ficha —' }),
      nombre: h('input', { type: 'text', value: p?.nombre || '', placeholder: 'Nombre y apellidos' }),
      tel: h('input', { type: 'text', value: p?.telefono || '' }),
      nota: h('input', { type: 'text', value: p?.nota || '', placeholder: 'Nuevo, cambio, 2.º día…' }),
      dias: diasG.map((k) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', value: k, checked: dias0.includes(k) }), ` ${DIAS[k]}`)),
    };
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Dónde', F.tipo, { full: true }), campo('Alumno (si ya tiene ficha)', F.alumno, { full: true }), campo('Nombre', F.nombre, { full: true }),
      campo('Teléfono', F.tel), campo('Nuevo/cambio', F.nota), diasG.length > 1 ? campo('Días', h('div', { class: 'ac-fila' }, F.dias), { full: true }) : null),
      h('p', { class: 'small muted' }, 'Los apuntados a mano cuentan en el grupo y salen en amarillo hasta que se termina la inscripción. Cuando el alumno ya tenga su ficha, elígelo arriba y pulsa «Pasar al grupo».'));
    if (dia0 && !p && diasG.length > 1) F.dias.forEach((l) => { l.querySelector('input').checked = true; });
    const valores = () => {
      const dias = F.dias.filter((l) => l.querySelector('input').checked).map((l) => Number(l.querySelector('input').value));
      return { tipo: F.tipo.value, alumno_id: F.alumno.value || null, nombre: F.nombre.value.trim() || null, telefono: F.tel.value.trim() || null, nota: F.nota.value.trim().toUpperCase() || null, dias: !dias.length || dias.length === diasG.length ? null : dias };
    };
    const guardar = guardarBoton('Guardar', async () => {
      const v = valores();
      if (!v.alumno_id && !v.nombre) { toast('Escribe el nombre o elige el alumno.', 'error'); return; }
      if (v.tipo === 'alta' && v.alumno_id && (v.alumno_id !== p?.alumno_id || p?.tipo !== 'alta') && !await confirmarAvisos(avisosAlumnoGrupo(aluPor.get(v.alumno_id), g, grupos))) return;
      try { p ? await api.upd('ac_grupo_pendientes', p.id, v) : await api.ins('ac_grupo_pendientes', { grupo_id: g.id, orden: (g.pendientes || []).length + 1, ...v }); if (v.tipo === 'alta' && !g.activo) await api.upd('ac_grupos', g.id, { activo: true }); toast('Guardado'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    const pasar = p ? h('button', { class: 'btn', type: 'button', title: 'Lo apunta como alumno del grupo y lo quita de aquí', onclick: async () => {
      const v = valores();
      if (!v.alumno_id) { toast('Primero elige el alumno (su ficha) en el desplegable.', 'error'); return; }
      if (!(p.tipo === 'alta' && p.alumno_id === v.alumno_id) && !await confirmarAvisos(avisosAlumnoGrupo(aluPor.get(v.alumno_id), g, grupos))) return;
      try {
        const ya = g.miembros.find((m) => m.alumno_id === v.alumno_id);
        if (ya) await api.upd('ac_alumno_grupo', ya.id, { fecha_baja: null, dias: v.dias });
        else await api.ins('ac_alumno_grupo', { alumno_id: v.alumno_id, grupo_id: g.id, fecha_alta: new Date().toISOString().slice(0, 10), dias: v.dias });
        await api.del('ac_grupo_pendientes', p.id); toast('Pasado al grupo'); d.cerrar(); recargar();
      } catch (ex) { toast('No se ha podido: ' + ex.message, 'error'); }
    } }, 'Pasar al grupo') : null;
    const quitar = p ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Quitar', texto: nombrePend(p), ok: 'Quitar', peligro: true })) { try { await api.del('ac_grupo_pendientes', p.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Quitar') : h('span');
    d.pie.append(quitar, h('div', { class: 'ac-fila' }, pasar, guardar));
  }

  // ---------- 2-4) rejillas de tiempo, rellenas de inicio a fin ----------
  // solape = dos clases a la vez. Las horas se cuentan a la media hora como en el Excel (18:05-19:05 es 18-19, 19:10 es 19:00):
  // si una acaba a una hora y la otra empieza a esa misma hora, no es solape.
  // Con mismoRecurso (parrilla de toda la semana) solo cuenta si es la misma profesora o la misma aula.
  function solapes(lista, mismoRecurso = false) {
    const out = new Set();
    for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i], b = lista[j];
      if (a.s.dia !== b.s.dia || !(nom(a.ini) < nom(b.fin) && nom(b.ini) < nom(a.fin))) continue;
      if (mismoRecurso && !((a.prof && a.prof === b.prof) || (a.aula && a.aula === b.aula))) continue;
      out.add(a); out.add(b);
    }
    return out;
  }
  // sesiones que se pisan el mismo día: se colocan una al lado de otra
  function carriles(lista) {
    const info = new Map(); const porDia = {};
    lista.forEach((x) => (porDia[x.s.dia] ||= []).push(x));
    for (const l of Object.values(porDia)) {
      l.sort((a, b) => a.ini - b.ini || a.fin - b.fin);
      let grupo = []; let finMax = -1;
      const cerrar = () => { const fines = []; for (const x of grupo) { let k = fines.findIndex((f) => f <= x.ini); if (k < 0) { k = fines.length; fines.push(0); } fines[k] = x.fin; info.set(x, { lane: k }); } grupo.forEach((x) => { info.get(x).n = fines.length; }); grupo = []; finMax = -1; };
      for (const x of l) { if (grupo.length && x.ini >= finMax) cerrar(); grupo.push(x); finMax = Math.max(finMax, x.fin); }
      if (grupo.length) cerrar();
    }
    return info;
  }
  const fila = (m, min) => Math.round((m - min) / PASO) + 2;
  const nom = (m) => Math.round(m / 30) * 30; // hora «del Excel»: a la media hora más cercana
  function rejilla(titulo, lista, recurso, { extra, bloq = [], prof = null, clase = '', rango } = {}) {
    if (!lista.length && !(editor && recurso) && !bloq.length) return null;
    const todos = [...lista.map((x) => [x.ini, x.fin]), ...bloq.map((b) => [aMin(b.hora_inicio), aMin(b.hora_fin)])];
    const min = rango ? rango[0] : Math.min(14 * 60, ...todos.map(([a]) => Math.floor(a / 30) * 30)); const max = rango ? rango[1] : Math.max(21 * 60, ...todos.map(([, b]) => Math.ceil(b / 30) * 30));
    const filas = (max - min) / PASO; const choque = solapes(lista, recurso === TODOS); const car = carriles(lista);
    const fueraHora = new Set(lista.filter((x) => bloq.some((b) => b.dia === x.s.dia && aMin(b.hora_inicio) < nom(x.fin) && nom(x.ini) < aMin(b.hora_fin))));
    const dias = lista.some((x) => x.s.dia === 6) || bloq.some((b) => b.dia === 6) ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
    const g = h('div', { class: 'ac-cal', style: `grid-template-columns: 42px repeat(${dias.length}, minmax(0, 1fr)); grid-template-rows: 24px repeat(${filas}, ${PX}px)` }, h('div', { class: 'ac-cal-h' }),
      dias.map((d, i) => h('div', { class: 'ac-cal-h' + (i ? ' sep-dia' : ''), style: `grid-column:${i + 2}` }, clase.includes('excel') && !clase.includes('sin-aula') ? DIAS_CORTO[d] : DIAS[d])));
    for (let m = min; m < max; m += 30) {
      const r = fila(m, min);
      g.append(h('div', { class: 'ac-cal-hora' + (m % 60 ? ' media' : ''), style: `grid-row:${r} / span 6` }, m % 60 === 0 ? aHora(m) : ''));
      dias.forEach((d, i) => {
        const c = h('div', { class: 'ac-cal-vacio' + (m % 60 ? ' media' : '') + (editor ? ' ed' : '') + (i ? ' sep-dia' : ''), style: `grid-column:${i + 2}; grid-row:${r} / span 6`, 'data-dia': d, 'data-min': m,
          onclick: editor ? () => (modoBloq && prof ? abrirBloqueo(prof, null, { dia: d, ini: m }) : abrirSesion(null, { dia: d, ini: m, recurso })) : null });
        if (recurso !== null) soltable(c, (id, e) => { const off = Math.round((e.offsetY || 0) / PX) * PASO - agarre; mover(id, d, Math.max(min, Math.round((m + off) / PASO) * PASO), recurso); });
        g.append(c);
      });
    }
    for (const b of bloq) {
      const i = dias.indexOf(b.dia); if (i < 0) continue;
      const tipo = b.tipo || 'no_disponible'; const tTipo = TIPOS_BLOQ[tipo] || TIPOS_BLOQ.otro;
      g.append(h('div', { class: 'ac-cal-bloq' + (tipo === 'no_disponible' ? '' : ` trabajo t-${tipo}`) + (editor ? ' ed' : ''), title: `${tTipo} ${hhmm(b.hora_inicio)}–${hhmm(b.hora_fin)}${b.nota ? ` · ${b.nota}` : ''}`,
        style: `grid-column:${i + 2}; grid-row:${fila(aMin(b.hora_inicio), min)} / ${fila(aMin(b.hora_fin), min)}`, onclick: editor && prof ? (e) => { e.stopPropagation(); abrirBloqueo(prof, b); } : null }, tipo === 'uno_a_uno' ? `1to1${b.nota ? ' · ' + b.nota.replace(/^1to1\s*/i, '') : ''}` : (b.nota || tTipo)));
    }
    if (prof) { // total de horas de cada día (clases + reuniones y otras horas de trabajo)
      const porDia = horasDe(lista, bloq).dias;
      g.append(h('div', { class: 'ac-cal-hora ac-cal-tot', style: `grid-row:${filas + 2}` }, 'Total'),
        ...dias.map((d, i) => h('div', { class: 'ac-cal-tot' + (i ? ' sep-dia' : ''), style: `grid-column:${i + 2}; grid-row:${filas + 2}` }, porDia[d] ? `${hNum(porDia[d])} h` : '—')));
    }
    for (const x of lista) {
      const i = dias.indexOf(x.s.dia); if (i < 0) continue;
      const c = car.get(x);
      const el = h('div', { class: 'ac-cal-ses' + (color === 'nivel' ? ' pastel' : '') + (choque.has(x) || fueraHora.has(x) ? ' choque' : '') + (editor ? ' ed' : '') + (x.g.activo ? '' : ' cerrado'),
        style: `grid-column:${i + 2}; grid-row:${fila(x.ini, min)} / ${fila(x.fin, min)}; --c:${colorDe(x)}; justify-self:start; width:calc(${100 / c.n}% - 2px); margin-left:${(100 / c.n) * c.lane}%`,
        title: fueraHora.has(x) ? 'Esta clase cae en horas no disponibles de la profesora' : '',
        onclick: (e) => { e.stopPropagation(); abrirSesion(x, { recurso }); } },
      h('strong', {}, x.g.nombre),
      h('span', { class: 'ac-cal-niv' }, h('i', { style: `background:${colorDeNivel(x.g)}` }), [nivelCorto(x.g.nivel), `${aHora(x.ini)}-${aHora(x.fin)}`].filter(Boolean).join(' · ')),
      h('span', {}, recurso === TODOS ? [pPor.get(x.prof)?.nombre, aPor.get(x.aula)?.nombre].filter(Boolean).join(' · ') : modo() === 'profesora' ? (aPor.get(x.aula)?.nombre || '') : (pPor.get(x.prof)?.nombre || '')));
      arrastrable(el, x); conInfo(el, () => ficha(x));
      g.append(el);
    }
    const total = lista.reduce((a, x) => a + (x.fin - x.ini), 0);
    return h('div', { class: 'card ac-cal-card ' + clase }, h('h3', { class: 'sub-titulo' }, titulo, h('span', { class: 'ac-horas small' }, extra ? extra(total) : horasTxt(total)),
      choque.size ? h('span', { class: 'pill warn', style: 'margin-left:8px' }, `${Math.max(1, choque.size / 2 | 0)} solape(s)`) : null,
      fueraHora.size ? h('span', { class: 'pill warn', style: 'margin-left:8px' }, `${fueraHora.size} en horas no disponibles`) : null,
      editor && prof ? h('span', { class: 'ac-fila', style: 'margin-left:auto' },
        h('button', { class: 'btn small ghost', type: 'button', title: 'Coordinación, marketing, reunión u otras horas de trabajo (suman en sus horas)', onclick: () => abrirBloqueo(prof, null, { tipo: 'coordinacion' }) }, '+ Horas de trabajo'),
        h('button', { class: 'btn small ghost', type: 'button', title: 'Clase particular (1 o 2 alumnos con bono): no crea grupo ni entra en el contrato; se paga como horas extra', onclick: () => abrirBloqueo(prof, null, { tipo: 'uno_a_uno' }) }, '+ 1to1'),
        h('button', { class: 'btn small ghost', type: 'button', title: 'Marcar horas en que no está disponible (salen en gris oscuro)', onclick: () => abrirBloqueo(prof, null, {}) }, '+ No disponible')) : null), g);
  }

  function parrilla() {
    const lista = sesiones.filter((x) => !profSel || x.prof === profSel);
    if (!lista.length) return h('div', { class: 'card empty' }, 'Añade sesiones a los grupos para ver la parrilla.');
    return rejilla('Semana completa', lista, TODOS, { clase: 'ancha ac-parrilla', extra: () => `${new Set(lista.map((x) => x.g.id)).size} grupos` });
  }

  // horas de cada profesora: las clases fuera del centro (extraescolares en colegios y clases de empresa) se pagan ×1,5
  const FACTOR_FUERA = 1.5;
  const fueraCentro = (g) => /empresa|extra/i.test(`${g.modalidad} ${g.nombre}`) || !!g.colegio; // extraescolares en colegios (Mas Rampinyo, Elvira Cuyàs, FEDAC…) y empresas
  // horas de clase (redondeadas a la media hora como en el Excel) + reuniones, coordinación, marketing y otras horas de trabajo
  const horasDe = (l, bl = []) => {
    const r = { dias: {}, centro: 0, fuera: 0, otras: 0, uno: 0 };
    for (const x of l) { const hh = (nom(x.fin) - nom(x.ini)) / 60; r.dias[x.s.dia] = (r.dias[x.s.dia] || 0) + hh; if (fueraCentro(x.g)) r.fuera += hh; else r.centro += hh; }
    for (const b of bl) if ((b.tipo || 'no_disponible') !== 'no_disponible') { const hh = (aMin(b.hora_fin) - aMin(b.hora_inicio)) / 60; r.dias[b.dia] = (r.dias[b.dia] || 0) + hh; if (b.tipo === 'uno_a_uno') r.uno += hh; else r.otras += hh; }
    // contrato = todo el horario menos los 1to1 (la reunión sí entra); los 1to1 se pagan como horas extra a final de mes
    r.total = r.centro + r.fuera + r.otras + r.uno; r.pagar = r.centro + r.otras + r.fuera * FACTOR_FUERA + r.uno; r.contrato = r.pagar - r.uno;
    return r;
  };
  const hNum = (n) => (n ? n.toLocaleString('es-ES', { maximumFractionDigits: 2 }) : '');
  function porProfesora() {
    const tarjetas = []; let hayChoque = false; const filas = [];
    for (const p of profes.filter((x) => x.activa)) {
      const l = sesiones.filter((x) => x.prof === p.id); const bl = bloqueos.filter((b) => b.profesora_id === p.id);
      const hp = horasDe(l, bl);
      if (l.length || hp.otras || hp.uno) filas.push([p, hp]);
      const r = rejilla(p.nombre, l, p.id, { bloq: bl, prof: p, extra: () => `${hNum(hp.total)} h${hp.otras ? ` (${hNum(hp.otras)} reunión y otras)` : ''}${hp.fuera ? ` (${hNum(hp.fuera)} fuera ×1,5)` : ''} · contrato ${hNum(hp.contrato) || 0} h${hp.uno ? ` + ${hNum(hp.uno)} h de 1to1 (extra)` : ''}` });
      if (r) tarjetas.push(r); if (solapes(l).size) hayChoque = true;
    }
    const sin = sesiones.filter((x) => !x.prof || !pPor.get(x.prof)?.activa); const r = rejilla('Sin profesora asignada', sin, null); if (r) tarjetas.push(r);
    clear(aviso, hayChoque ? h('div', { class: 'banner warn' }, 'Hay sesiones solapadas (marcadas en rojo): una profesora con dos clases a la vez.') : null);
    const tot = filas.reduce((a, [, x]) => ({ centro: a.centro + x.centro, fuera: a.fuera + x.fuera, otras: a.otras + x.otras, uno: a.uno + x.uno, total: a.total + x.total, pagar: a.pagar + x.pagar, contrato: a.contrato + x.contrato }), { centro: 0, fuera: 0, otras: 0, uno: 0, total: 0, pagar: 0, contrato: 0 });
    const resumen = filas.length ? h('div', { class: 'card ac-horas-prof' }, h('h3', { class: 'sub-titulo' }, 'Horas por profesora', h('span', { class: 'small muted' }, ' · horas de clase a la semana; fuera del centro (extraescolares en colegios y clases de empresa) 1 h cuenta 1,5 h por el desplazamiento')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-horas-t' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Profesora'), [1, 2, 3, 4, 5].map((d) => h('th', { class: 'num' }, DIAS_CORTO[d])), h('th', { class: 'num' }, 'En el centro'), h('th', { class: 'num' }, 'Fuera (×1,5)'), h('th', { class: 'num' }, 'Reunión y otras'), h('th', { class: 'num', title: 'Horas de contrato: todo el horario (fuera del centro ×1,5, reunión incluida) menos los 1to1' }, 'Contrato'), h('th', { class: 'num', title: 'Clases particulares con bono: no entran en el contrato, se pagan como horas extra a final de mes' }, '1to1 (extra)'), h('th', { class: 'num' }, 'Total'))),
        h('tbody', {}, filas.map(([p, x]) => h('tr', {}, h('td', {}, h('span', { class: 'ac-punto', style: `background:${p.color}` }), p.nombre), [1, 2, 3, 4, 5].map((d) => h('td', { class: 'num' }, hNum(x.dias[d]))),
          h('td', { class: 'num' }, hNum(x.centro)), h('td', { class: 'num' }, hNum(x.fuera)), h('td', { class: 'num' }, hNum(x.otras)), h('td', { class: 'num' }, h('strong', {}, hNum(x.contrato))), h('td', { class: 'num ac-uno' }, hNum(x.uno)),
          h('td', { class: 'num' }, hNum(x.total))))),
        h('tfoot', {}, h('tr', {}, h('th', {}, 'Total'), [1, 2, 3, 4, 5].map((d) => h('th', { class: 'num' }, hNum(filas.reduce((a, [, x]) => a + (x.dias[d] || 0), 0)))),
          h('th', { class: 'num' }, hNum(tot.centro)), h('th', { class: 'num' }, hNum(tot.fuera)), h('th', { class: 'num' }, hNum(tot.otras)), h('th', { class: 'num' }, hNum(tot.contrato)), h('th', { class: 'num' }, hNum(tot.uno)), h('th', { class: 'num' }, hNum(tot.total)))))),
      h('p', { class: 'small muted' }, 'Cuenta las clases de los grupos abiertos (a la media hora, como el Excel) y las horas de trabajo que añadas a cada profesora: reunión semanal, coordinación, marketing u otras. Contrato = todo menos los 1to1 (la reunión sí entra; fuera del centro ×1,5). Los 1to1 son clases particulares con bono: no son grupo ni entran en el contrato, se pagan como horas extra a final de mes. Las horas «no disponible» no suman. Este horario es el que ven las profesoras en Teachers y el que pueden fichar.')) : null;
    return tarjetas.length ? [resumen, h('div', { class: 'ac-cal-cont' }, tarjetas)] : h('div', { class: 'card empty' }, 'Todavía no hay profesoras ni sesiones. Las profesoras se crean en Usuarios (ficha de profesora) y las sesiones en los grupos.');
  }

  // ---------- uso de aulas (como el Excel «Uso clases 2026») ----------
  // Cada aula tiene sus bloques (ac_aula_usos) tal cual el Excel; los Kids rotan por las aulas, así que no salen de las sesiones.
  let usoArrastrado = null;
  function usoAulas() {
    const act = aulas.filter((a) => a.activa);
    const todos = [...sesiones.map((x) => [x.ini, x.fin]), ...aulaUsos.map((u) => [aMin(u.hora_inicio), aMin(u.hora_fin)])];
    const rango = [Math.min(10 * 60, ...todos.map(([a]) => Math.floor(a / 30) * 30)), Math.max(21 * 60, ...todos.map(([, b]) => Math.ceil(b / 30) * 30))];
    // ocupación: cuántos grupos hay a la vez en cada media hora (horas a la media hora como el Excel: si uno acaba a las 19 y otro empieza a las 19, no coinciden)
    const dias = [1, 2, 3, 4, 5];
    const cuenta = (d, m) => sesiones.filter((x) => x.s.dia === d && nom(x.ini) < m + 30 && m < nom(x.fin));
    const ocup = h('div', { class: 'card ac-ocup' }, h('h3', { class: 'sub-titulo' }, 'Ocupación', h('span', { class: 'small muted' }, ` grupos a la vez / ${act.length} aulas · verde: caben más · ámbar: justo · rojo: no caben`)),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-ocup-t' }, h('thead', {}, h('tr', {}, h('th', {}, ''), dias.map((d) => h('th', {}, DIAS[d])))),
        h('tbody', {}, (() => { const out = []; for (let m = rango[0]; m < rango[1]; m += 30) {
          const fs = dias.map((d) => cuenta(d, m)); if (!fs.some((l) => l.length)) continue;
          out.push(h('tr', {}, h('th', {}, `${aHora(m)}`), fs.map((l) => { const n = l.length; const cls = !n ? '' : n < act.length ? 'ok' : n === act.length ? 'justo' : 'mal';
            const td = h('td', { class: 'ac-ocup-c ' + cls }, n ? `${n}/${act.length}` : ''); if (n) conInfo(td, () => [h('strong', {}, `${n} grupo(s) a la vez`), h('ul', { class: 'small' }, l.map((x) => h('li', {}, `${x.g.nombre} · ${aHora(x.ini)}-${aHora(x.fin)}`)))]); return td; })));
        } return out; })()))));
    const tarjetas = act.map((a) => rejillaAula(a, aulaUsos.filter((u) => u.aula_id === a.id), rango));
    return [h('div', { class: 'ac-fila' }, h('p', { class: 'small muted', style: 'margin:0' }, editor ? 'Uso de cada aula como en el Excel. Clic en un hueco para añadir, clic en un bloque para cambiarlo y arrastra un bloque para moverlo (pide confirmación).' : 'Uso de cada aula como en el Excel.'),
        editor ? h('button', { class: 'btn small', type: 'button', style: 'margin-left:auto', onclick: gestionarAulas }, 'Aulas…') : null),
      ocup, act.length ? h('div', { class: 'ac-aulas-cont' }, tarjetas) : h('div', { class: 'card empty' }, 'No hay aulas: créalas con el botón «Aulas…».')];
  }
  // aulas de cada centro: nombre, aforo, centro y si se usan (antes en Grupos › Profesoras y aulas)
  function gestionarAulas() {
    const d = drawer({ titulo: 'Aulas', ancho: 560 });
    const centros = (ctx.state?.centros || []).filter((c) => c.activo !== false);
    const guardarCampo = async (id, parche) => { try { await api.upd('ac_aulas', id, parche); toast('Guardado'); cambiado = true; } catch (ex) { toast(ex.message, 'error'); } };
    let cambiado = false;
    const selCentro = (valor, onchange) => sel([['', 'Todos los centros'], ...centros.map((c) => [c.id, c.nombre])], valor || '', { onchange });
    const fila = (a) => h('div', { class: 'ac-fila ac-aula-f' },
      h('input', { type: 'text', class: 'cell cell-text', value: a.nombre, 'aria-label': 'Nombre del aula', onchange: (e) => guardarCampo(a.id, { nombre: e.target.value.trim() || a.nombre }) }),
      h('input', { type: 'number', class: 'cell ac-imp', value: a.capacidad ?? '', placeholder: 'aforo', 'aria-label': `Aforo de ${a.nombre}`, onchange: (e) => guardarCampo(a.id, { capacidad: e.target.value ? Number(e.target.value) : null }) }),
      centros.length > 1 ? selCentro(a.centro_id, (e) => guardarCampo(a.id, { centro_id: e.target.value || null })) : null,
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: a.activa, onchange: (e) => guardarCampo(a.id, { activa: e.target.checked }) }), ' activa'));
    const nuevo = h('input', { type: 'text', placeholder: 'Nombre del aula nueva', 'aria-label': 'Nombre del aula nueva' });
    const cNuevo = centros.length > 1 ? selCentro(ctx.state?.centroId || '') : null;
    d.cuerpo.append(h('div', {}, aulas.map(fila)), h('div', { class: 'fila-anadir' }, nuevo, cNuevo, h('button', { class: 'btn small', type: 'button', onclick: async () => {
      if (!nuevo.value.trim()) return;
      try { await api.ins('ac_aulas', { nombre: nuevo.value.trim(), orden: aulas.length + 1, ...(cNuevo?.value ? { centro_id: cNuevo.value } : {}) }); toast('Aula creada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    } }, 'Añadir aula')));
    d.pie.append(h('span'), h('button', { class: 'btn primary', type: 'button', onclick: () => { d.cerrar(); if (cambiado) recargar(); } }, 'Hecho'));
  }
  function rejillaAula(a, usos, [min, max]) {
    const dias = [1, 2, 3, 4, 5]; const filas = (max - min) / PASO;
    const g = h('div', { class: 'ac-cal', style: `grid-template-columns: 42px repeat(${dias.length}, minmax(0, 1fr)); grid-template-rows: 24px repeat(${filas}, ${PX}px)` }, h('div', { class: 'ac-cal-h' }),
      dias.map((d, i) => h('div', { class: 'ac-cal-h' + (i ? ' sep-dia' : ''), style: `grid-column:${i + 2}` }, DIAS_CORTO[d])));
    for (let m = min; m < max; m += 30) {
      const r = fila(m, min);
      g.append(h('div', { class: 'ac-cal-hora' + (m % 60 ? ' media' : ''), style: `grid-row:${r} / span 6` }, m % 60 === 0 ? aHora(m) : ''));
      dias.forEach((d, i) => {
        const c = h('div', { class: 'ac-cal-vacio' + (m % 60 ? ' media' : '') + (editor ? ' ed' : '') + (i ? ' sep-dia' : ''), style: `grid-column:${i + 2}; grid-row:${r} / span 6`, onclick: editor ? () => abrirUso(null, { aula: a.id, dia: d, ini: m }) : null });
        if (editor) {
          c.addEventListener('dragover', (e) => { if (usoArrastrado) { e.preventDefault(); c.classList.add('drop'); } });
          c.addEventListener('dragleave', () => c.classList.remove('drop'));
          c.addEventListener('drop', async (e) => {
            e.preventDefault(); c.classList.remove('drop'); const u = usoArrastrado; usoArrastrado = null; if (!u) return;
            const dur = aMin(u.hora_fin) - aMin(u.hora_inicio);
            if (u.aula_id === a.id && u.dia === d && aMin(u.hora_inicio) === m) return;
            if (!(await confirmar({ titulo: 'Confirmar cambio', texto: `¿Mover «${u.etiqueta}» (${aPor.get(u.aula_id)?.nombre || ''} ${DIAS[u.dia].toLowerCase()} ${hhmm(u.hora_inicio)}) a ${a.nombre} el ${DIAS[d].toLowerCase()} ${aHora(m)}-${aHora(m + dur)}?`, ok: 'Mover' }))) return;
            try { await api.upd('ac_aula_usos', u.id, { aula_id: a.id, dia: d, hora_inicio: aHora(m), hora_fin: aHora(m + dur) }); toast('Movido'); recargar(); } catch (ex) { toast('No se ha movido: ' + ex.message, 'error'); }
          });
        }
        g.append(c);
      });
    }
    // bloques que se pisan en la misma aula: uno al lado del otro y en rojo
    const choca = (u) => usos.some((v) => v !== u && v.dia === u.dia && aMin(v.hora_inicio) < aMin(u.hora_fin) && aMin(u.hora_inicio) < aMin(v.hora_fin));
    for (const u of usos) {
      const i = dias.indexOf(u.dia); if (i < 0) continue;
      const el = h('div', { class: 'ac-cal-ses ac-uso' + (choca(u) ? ' choque' : '') + (editor ? ' ed' : ''), draggable: editor ? 'true' : null, title: `${u.etiqueta} · ${hhmm(u.hora_inicio)}-${hhmm(u.hora_fin)}${u.nota && u.nota !== 'Excel Uso clases 2026' ? ` · ${u.nota}` : ''}`,
        style: `grid-column:${i + 2}; grid-row:${fila(aMin(u.hora_inicio), min)} / ${fila(aMin(u.hora_fin), min)}; background:${u.color || '#ffffff'}`, onclick: editor ? (e) => { e.stopPropagation(); abrirUso(u); } : null },
      h('strong', {}, u.etiqueta), h('span', {}, `${hhmm(u.hora_inicio)}-${hhmm(u.hora_fin)}`));
      if (editor) { el.addEventListener('dragstart', (e) => { usoArrastrado = u; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', ''); } catch { /* */ } }); el.addEventListener('dragend', () => { setTimeout(() => { usoArrastrado = null; }, 0); }); }
      g.append(el);
    }
    const horas = usos.reduce((t, u) => t + aMin(u.hora_fin) - aMin(u.hora_inicio), 0);
    return h('div', { class: 'card ac-cal-card excel' }, h('h3', { class: 'sub-titulo' }, a.nombre, h('span', { class: 'ac-horas small' }, horasTxt(horas))), g);
  }
  const COLORES_USO = [['#FFFF93', 'Kids (amarillo)'], ['#C6E0B4', 'Teens (verde)'], ['#F4CCCC', 'Adults (rosa)'], ['#D9D9D9', 'Gris'], ['', 'Sin color']];
  function abrirUso(u, { aula, dia, ini } = {}) {
    const d = drawer({ titulo: u ? `Uso del aula · ${u.etiqueta}` : 'Nuevo uso del aula', ancho: 420 });
    const i0 = u ? hhmm(u.hora_inicio) : aHora(ini ?? 17 * 60); const f0 = u ? hhmm(u.hora_fin) : aHora((ini ?? 17 * 60) + 60);
    const F = { aula: sel(aulas.filter((x) => x.activa).map((x) => [x.id, x.nombre]), u ? u.aula_id : aula), dia: sel(DIAS.slice(1, 6).map((n, k) => [String(k + 1), n]), String(u ? u.dia : dia ?? 1)),
      ini: h('input', { type: 'time', value: i0, step: 300 }), fin: h('input', { type: 'time', value: f0, step: 300 }),
      etiqueta: h('input', { type: 'text', value: u?.etiqueta || '', placeholder: 'KIDS, Teens A2 #3, ADULTS B1…' }), color: sel(COLORES_USO, (u?.color || '').toUpperCase()) };
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Texto', F.etiqueta, { full: true }), campo('Aula', F.aula), campo('Día', F.dia), campo('Desde', F.ini), campo('Hasta', F.fin), campo('Color', F.color)));
    const guardar = guardarBoton('Guardar', async () => {
      if (!F.etiqueta.value.trim()) { toast('Escribe el texto del bloque.', 'error'); return; }
      if (!F.ini.value || !F.fin.value || F.fin.value <= F.ini.value) { toast('El fin debe ser posterior al inicio.', 'error'); return; }
      const fila_ = { curso_id: curso.id, aula_id: F.aula.value, dia: Number(F.dia.value), hora_inicio: F.ini.value, hora_fin: F.fin.value, etiqueta: F.etiqueta.value.trim(), color: F.color.value || null };
      try { u ? await api.upd('ac_aula_usos', u.id, fila_) : await api.ins('ac_aula_usos', fila_); toast('Guardado'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    const borrar = u ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await confirmar({ titulo: 'Quitar del aula', texto: `${u.etiqueta} · ${DIAS[u.dia]} ${hhmm(u.hora_inicio)}`, ok: 'Quitar', peligro: true }))) return; try { await api.del('ac_aula_usos', u.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : h('span');
    d.pie.append(borrar, guardar);
  }

  // ---------- horas no disponibles de una profesora ----------
  function abrirBloqueo(p, b, { dia, ini, tipo } = {}) {
    const tipo0 = b?.tipo || tipo || 'no_disponible';
    const d = drawer({ titulo: `${p.nombre} · ${tipo0 === 'no_disponible' ? 'no disponible' : tipo0 === 'uno_a_uno' ? '1to1' : 'horas de trabajo'}`, ancho: 420 });
    const i0 = b ? hhmm(b.hora_inicio) : aHora(ini ?? 15 * 60); const f0 = b ? hhmm(b.hora_fin) : aHora((ini ?? 15 * 60) + 60);
    const F = { dia: sel(DIAS.slice(1, 7).map((n, k) => [String(k + 1), n]), String(b ? b.dia : dia ?? 1)), ini: h('input', { type: 'time', value: i0, step: 300 }), fin: h('input', { type: 'time', value: f0, step: 300 }),
      tipo: sel(Object.entries(TIPOS_BLOQ), tipo0), nota: h('input', { type: 'text', value: b?.nota || '', placeholder: tipo0 === 'uno_a_uno' ? '1to1 Nombre del alumno (o de los dos)' : 'Motivo o detalle (opcional)' }), siempre: h('input', { type: 'checkbox', checked: b ? !b.curso_id : false }) };
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Tipo', F.tipo, { full: true }), campo('Día', F.dia), campo('Desde', F.ini), campo('Hasta', F.fin), campo(tipo0 === 'uno_a_uno' ? 'Alumno(s)' : 'Motivo', F.nota, { full: true }),
      h('label', { class: 'check small' }, F.siempre, ' Todos los cursos (si no, solo este curso)')));
    const guardar = guardarBoton('Guardar', async () => {
      if (!F.ini.value || !F.fin.value || F.fin.value <= F.ini.value) { toast('El fin debe ser posterior al inicio.', 'error'); return; }
      const fila_ = { profesora_id: p.id, dia: Number(F.dia.value), hora_inicio: F.ini.value, hora_fin: F.fin.value, nota: F.nota.value.trim() || null, tipo: F.tipo.value, curso_id: F.siempre.checked ? null : curso.id };
      try { b ? await api.upd('ac_profesora_bloqueos', b.id, fila_) : await api.ins('ac_profesora_bloqueos', fila_); toast('Guardado'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    const borrar = b ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { try { await api.del('ac_profesora_bloqueos', b.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : h('span');
    d.pie.append(borrar, guardar);
  }

  // ---------- barra de filtros según la vista ----------
  function pintarBarra() {
    const selProf = sel([['', 'Todas las profesoras'], ...profes.filter((p) => p.activa).map((p) => [p.id, p.nombre])], profSel, { onchange: (e) => { profSel = e.target.value; pintar(); } });
    const nivs = [...new Set(grupos.map(ordenNivel))].filter((n) => n !== 99).sort((a, b) => a - b);
    const selNivel = sel([['', 'Todos los niveles'], ...nivs.map((n) => [String(n), etiquetaNivel(n)])], nivelSel, { onchange: (e) => { nivelSel = e.target.value; pintar(); } });
    selNivel.setAttribute('aria-label', 'Nivel');
    const selColor = sel([['nivel', 'Color: nivel'], ['modalidad', 'Color: modalidad'], ['profesora', 'Color: profesora']], color, { onchange: (e) => { color = e.target.value; pintar(); } });
    const leyenda = color === 'nivel'
      ? h('div', { class: 'ac-leyenda small muted' }, [['L1', colorNivel(1)], ['L2', colorNivel(2)], ['L3', colorNivel(3)], ['L4', colorNivel(4)], ['L5', colorNivel(5)], ...Object.entries(COLOR_MCER)].map(([n, c]) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${c}` }), n)))
      : h('div', { class: 'ac-leyenda small muted' }, [['Babies', '#5aa469'], ['Kids', '#d9b72e'], ['Teens', '#e08a3c'], ['Adults', '#d76f9a'], ['Extraescolar', '#8c6bc8']].map(([n, c]) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${c}` }), n)));
    if (vista === 'franjas') {
      const hojas = h('div', { class: 'segmented' }, [['kids', 'Kids'], ['ta', 'Teens & Adults'], ['extra', 'Extraescolares'], ['todos', 'Todo']].map(([k, l]) => h('button', { class: 'seg-btn', type: 'button', 'aria-pressed': String(hoja === k), 'aria-selected': String(hoja === k), onclick: () => { hoja = k; pintar(); } }, l)));
      const marcado = (d) => (d ? diasSel.includes(d) : !diasSel.length);
      const dias = h('div', { class: 'segmented', title: 'Puedes marcar varios días a la vez' }, [[0, 'Todos'], ...[1, 3, 2, 4, 5].map((d) => [d, DIAS_CORTO[d]])].map(([d, l]) => h('button', { class: 'seg-btn', type: 'button', title: d ? `${DIAS[d]} (clic para añadir o quitar)` : 'Todos los días', 'aria-pressed': String(marcado(d)), 'aria-selected': String(marcado(d)),
        onclick: () => { diasSel = !d ? [] : diasSel.includes(d) ? diasSel.filter((x) => x !== d) : [...diasSel, d]; pintar(); } }, l)));
      const buscador = h('input', { type: 'search', placeholder: 'Buscar grupo o alumno…', value: busca, 'aria-label': 'Buscar grupo o alumno', oninput: (e) => { busca = e.target.value; clearTimeout(buscador._t); buscador._t = setTimeout(() => { guardaH(); avisoH.actualizar(); clear(cont, franjas()); }, 150); } });
      const claves = [['no-matr', 'No matriculado (falta ficha o material)'], ['conflicto', 'En 3 grupos o 2 el mismo día'], ['fuera-edad', 'Fuera de edad'], ['ac-amarillo', 'Apuntado a mano'],
        ...(Object.keys(marcasB).length ? [['sube-nivel', 'Debería subir de nivel'], ['no-toca-edad', 'No va por su edad (se queda)']] : [])];
      // al pasar el ratón por un color, la lista de los alumnos marcados así (los que se ven con los filtros de ahora)
      const listaColor = (c) => { const vistos = new Map(); cont.querySelectorAll(`li.ac-fr-a.${c}`).forEach((li) => { const n = li.querySelector('span:not(.ac-num)')?.firstChild?.textContent?.trim() || li.textContent.trim(); const gr = li.closest('.ac-fr-bloque')?.querySelector('.ac-fr-nombre')?.textContent || ''; if (!vistos.has(n)) vistos.set(n, new Set()); vistos.get(n).add(gr); }); return vistos; };
      const codigo = h('div', { class: 'ac-leyenda small ac-codigo' }, claves.map(([c, t]) => { const el = h('span', { class: c, tabindex: '0' }, t);
        conInfo(el, () => { const l = [...listaColor(c).entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')); return [h('strong', {}, `${t}: ${l.length} alumno${l.length === 1 ? '' : 's'}`), l.length ? h('ol', { class: 'small ac-pop-lista' }, l.map(([n, gs]) => h('li', {}, n, h('span', { class: 'muted' }, ` · ${[...gs].filter(Boolean).join(', ')}`)))) : h('div', { class: 'muted small' }, 'Ninguno con los filtros de ahora.')]; });
        return el; }));
      clear(barra, hojas, dias, selProf, selNivel, selColor, buscador, leyenda, codigo);
    } else if (vista === 'parrilla') clear(barra, selProf, selColor, leyenda);
    else if (vista === 'profesora') clear(barra, selColor, editor ? h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: modoBloq, onchange: (e) => { modoBloq = e.target.checked; } }), ' Clic en un hueco = marcar «no disponible»') : null, h('span', { class: 'small muted' }, h('span', { class: 'ac-punto', style: 'background:#3d3d3d' }), ' no disponible ', h('span', { class: 'ac-punto', style: 'background:#7fa7d9' }), ' reunión / coordinación / marketing / otro'), leyenda);
    else clear(barra, selColor, leyenda);
  }

  function pintar() {
    ocultarPop(); cerrarEditorAl();
    clear(aviso);
    guardaH(); avisoH.actualizar();
    pintarBarra();
    if (vista === 'franjas') clear(cont, tarjetasProximo(), franjas());
    else if (vista === 'parrilla') clear(cont, parrilla());
    else if (vista === 'profesora') clear(cont, porProfesora());
    else if (vista === 'grupos' && borr) { clear(barra); clear(cont, h('div', { class: 'card empty' }, 'El listado de grupos muestra el horario real. Sal del borrador para verlo.')); }
    else if (vista === 'grupos') { clear(barra); const caja = h('div', { class: 'ac-grupos-en-horario' }); clear(cont, caja); renderGrupos(caja, ctx); }
    else clear(cont, usoAulas());
  }

  // ---------- ficha de una sesión ----------
  function abrirSesion(x, { dia, ini, recurso } = {}) {
    ocultarPop();
    if (!editor && !x) return;
    if (!grupos.length) { toast('Primero crea algún grupo en «Grupos».', 'error'); return; }
    const d = drawer({ titulo: x ? `Sesión · ${x.g.nombre}` : 'Nueva sesión', ancho: 500 });
    const rec = recurso === TODOS ? null : recurso;
    const prof0 = x ? x.prof : modo() === 'profesora' ? rec : null; const aula0 = x ? x.aula : modo() === 'aula' ? rec : null;
    const F = {
      grupo: sel(grupos.filter((g) => g.activo || g.id === x?.g.id).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })).map((g) => [g.id, g.nombre]), x?.g.id, { vacio: x ? undefined : 'Elige grupo…', disabled: !!x }),
      dia: sel(DIAS.slice(1, 7).map((n, k) => [String(k + 1), n]), String(x ? x.s.dia : dia ?? 1)), ini: h('input', { type: 'time', step: 300, value: x ? hhmm(x.s.hora_inicio) : aHora(ini ?? 17 * 60) }), fin: h('input', { type: 'time', step: 300, value: x ? hhmm(x.s.hora_fin) : aHora((ini ?? 17 * 60) + 60) }),
      prof: sel(profes.filter((p) => p.activa || p.id === prof0).map((p) => [p.id, p.nombre]), prof0, { vacio: 'Sin asignar' }), aula: sel(aulas.filter((a) => a.activa || a.id === aula0).map((a) => [a.id, a.nombre]), aula0, { vacio: 'Sin asignar' }),
    };
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Grupo', F.grupo, { full: true, req: true }), campo('Día', F.dia), campo('Inicio', F.ini), campo('Fin', F.fin), campo('Profesora', F.prof), campo('Aula', F.aula)),
      h('div', { class: 'small muted' }, 'Si eliges la profesora o el aula del grupo, la sesión las hereda; si eliges otra, solo esta sesión cambia. También puedes arrastrar la sesión a otra hora, día o franja.'));
    const guardar = guardarBoton('Guardar', async () => {
      const g = grupos.find((q) => q.id === (x ? x.g.id : F.grupo.value));
      if (!g) { toast('Elige un grupo.', 'error'); return; }
      if (!F.ini.value || !F.fin.value || F.fin.value <= F.ini.value) { toast('El fin debe ser posterior al inicio.', 'error'); return; }
      const fila_ = { dia: Number(F.dia.value), hora_inicio: F.ini.value, hora_fin: F.fin.value, profesora_id: (F.prof.value || null) === (g.profesora_id || null) ? null : F.prof.value || null, aula_id: (F.aula.value || null) === (g.aula_id || null) ? null : F.aula.value || null };
      try { x ? await api.upd('ac_sesiones', x.s.id, fila_) : await api.ins('ac_sesiones', { grupo_id: g.id, ...fila_ }); toast('Sesión guardada'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    guardar.disabled = !editor;
    const ficha_ = x ? h('button', { class: 'btn', type: 'button', onclick: () => { d.cerrar(); abrirFicha(x.g); } }, 'Ficha del grupo') : null;
    const borrar = x && editor ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Quitar sesión', texto: `${x.g.nombre} · ${DIAS[x.s.dia]} ${hhmm(x.s.hora_inicio)}`, ok: 'Quitar', peligro: true })) { try { await api.del('ac_sesiones', x.s.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Quitar sesión') : h('span');
    d.pie.append(borrar, h('div', { class: 'ac-fila' }, ficha_, guardar));
  }

  const sub = editor ? 'Arrastra los grupos para moverlos, clic para editarlos; pasa el ratón por encima para ver sus alumnos' : 'Pasa el ratón por encima de un grupo para ver sus alumnos';
  // ---- borradores ----
  const elegirB = (id) => { guardarV('horarios.borrador', id || ''); api = apiReal; refrescar(); };
  function pedirNombre(titulo, valor, alOk) {
    const d = drawer({ titulo, ancho: 420 });
    const i = h('input', { type: 'text', value: valor, 'aria-label': 'Nombre del borrador' });
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Nombre', i, { full: true })));
    d.pie.append(h('span'), guardarBoton('Guardar', async () => { const n = i.value.trim(); if (!n) { toast('Ponle un nombre.', 'error'); return; } try { await alOk(n); d.cerrar(); } catch (ex) { toast(ex.message, 'error'); } }));
    setTimeout(() => i.focus(), 30);
  }
  const cursoSig = (ctx.state?.cursos || []).filter((c) => c.fecha_inicio && cursoReal.fecha_inicio && c.fecha_inicio > cursoReal.fecha_inicio).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))[0];
  const accionesB = { drawer, lista: listaBorr, actual: borr, admin, cursos: ctx.state?.cursos || [],
    proximo: cursoSig ? { nombre: cursoSig.nombre, cursoActualId: cursoReal.id, alCrear: async () => {
      if (!await confirmar({ titulo: `Crear el horario ${cursoSig.nombre}`, texto: `Se crea un BORRADOR del curso ${cursoSig.nombre} a partir del horario de ${cursoReal.nombre}. No cambia nada del horario real. Puede tardar unos segundos.`, ok: 'Crear' })) return;
      try { toast('Creando el horario del próximo curso…'); const { b, res } = await B.crearProximoCurso(cursoReal, cursoSig, `Curso ${cursoSig.nombre}`);
        toast(res.faltan.length ? `Creado, pero faltan ${res.faltan.length} alumnos: revisa el resumen` : `Creado: ${res.alumnos} alumnos colocados, no falta nadie`, res.faltan.length ? 'error' : 'ok'); elegirB(b.id);
      } catch (ex) { toast('No se ha podido crear: ' + ex.message, 'error'); }
    } } : null,
    alElegir: elegirB,
    alCrear: () => pedirNombre(borr ? 'Duplicar borrador' : 'Nuevo borrador', borr ? `${borr.nombre} (copia)` : `Opción ${String.fromCharCode(65 + listaBorr.length)}`, async (n) => { const nb = await B.crear(curso, n, borr); toast('Borrador creado: los cambios que hagas no tocan el horario real'); elegirB(nb.id); }),
    alRenombrar: () => pedirNombre('Renombrar borrador', borr.nombre, async (n) => { await apiReal.upd('ac_horario_borradores', borr.id, { nombre: n }); elegirB(borr.id); }),
    alBorrar: async () => { if (!await confirmar({ titulo: 'Borrar borrador', texto: `Se borrará «${borr.nombre}». El horario real no cambia.`, ok: 'Borrar', peligro: true })) return; await apiReal.del('ac_horario_borradores', borr.id); elegirB(null); },
    alAplicar: async () => { try { if (await B.aplicar(borr, curso, ctx.state?.perfil?.id)) elegirB(null); } catch (ex) { toast('No se ha aplicado del todo: ' + ex.message, 'error'); } },
  };
  const abrirPanelB = () => B.panelBorradores(accionesB);
  const barraB = conBorradores ? B.avisoBorrador(borr, { salir: () => elegirB(null), abrir: abrirPanelB }) : null; // solo sale dentro de un borrador
  const botonB = conBorradores ? B.botonBorradores(borr, abrirPanelB) : null;
  clear(view, cabecera(`Horarios · ${curso.nombre}`, sub, seg, editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrirSesion(null, { dia: diasSel[0] || 1, ini: 17 * 60 }) }, '+ Nueva sesión') : null, botonB), barraB, barra, avisoH, aviso, cont);
  pintar();
}
