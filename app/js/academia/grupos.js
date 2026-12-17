// Grupos: listado de grupos del curso con su profesora, aula, horario y alumnos (nombres completos); ficha del grupo; profesoras y aulas.
// Los horarios (por franjas, parrilla semanal, por profesora/aula) están en horarios.js y el calendario anual en calendario.js.
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, normalizar } from '../ui.js';
import * as api from './api.js';
import { avisosAlumnoGrupo, confirmarAvisos } from './avisos.js';
import { campo, txt, area, numero, sel, drawer, cabecera, tabla, pill, nombreAlumno, pillNivel, hhmm, DIAS, DIAS_CORTO, guardarBoton, buscadorAlumno, refrescar } from './kit.js';

let vistaActual = 'lista';
let verAlumnos = true;
// código LX-Y de cada sesión (K/T/A/E/B + nivel + número), uno por día; solo los grupos activos lo tienen
const codigosDe = (g) => (g.sesiones || []).filter((x) => x.codigo).sort((a, b) => a.dia - b.dia || a.hora_inicio.localeCompare(b.hora_inicio));
const ordenCodigo = (c) => { if (!c) return 9e6; const [l, n] = c.split('-'); return 'KTAEB'.indexOf(l[0]) * 1e5 + Number(n || 0); };
const codigosOrden = (g) => { const c = codigosDe(g)[0]?.codigo; if (!c) return 'zzz'; const [l, n] = c.split('-'); return `${'KTAEB'.indexOf(l[0])}${String(n).padStart(4, '0')}`; };
export const sesionesTexto = (g) => (g.sesiones || []).slice().sort((a, b) => a.dia - b.dia || a.hora_inicio.localeCompare(b.hora_inicio)).map((s) => `${DIAS_CORTO[s.dia]} ${hhmm(s.hora_inicio)}-${hhmm(s.hora_fin)}`).join(' · ');
const activos = (g) => g.miembros.filter((m) => !m.fecha_baja);

export async function renderGrupos(view, ctx) {
  clear(view, cargando());
  vistaActual = leerV('grupos.vista', 'lista'); verAlumnos = leerV('grupos.verAlumnos', true); // se recuerdan al refrescar
  const curso = ctx.cursoActual();
  const [todosGrupos, profes, aulas, alumnos, ls] = await Promise.all([api.grupos(curso.id), api.profesoras(), api.aulas(), api.alumnos(), api.listas()]);
  // con el permiso «lo suyo» solo se enseñan los grupos de esta profesora (la base de datos ya limita los alumnos)
  const propio = !ctx.ve('ac_grupos');
  const yo = propio ? ctx.miProfesora(profes) : null;
  const grupos = propio ? todosGrupos.filter((g) => yo && (g.profesora_id === yo.id || g.sesiones.some((s) => s.profesora_id === yo.id))) : todosGrupos;
  const pPor = new Map(profes.map((p) => [p.id, p])); const aPor = new Map(aulas.map((a) => [a.id, a]));
  const editor = ctx.edita('ac_grupos');
  const recargar = () => { api.invalidar(); refrescar(); };
  const aluPor = new Map(alumnos.map((a) => [a.id, a]));
  const nombresAlumnos = (g) => activos(g).map((m) => aluPor.get(m.alumno_id)).filter(Boolean).map(nombreAlumno).sort((a, b) => a.localeCompare(b, 'es'));
  const cont = h('div');
  if (!['lista', 'codigos', 'recursos'].includes(vistaActual) || (propio && vistaActual === 'recursos')) vistaActual = 'lista';
  if (vistaActual === 'recursos') vistaActual = 'lista'; // profesoras → Usuarios (ficha de profesora); aulas → Horarios › Uso de aulas
  const seg = h('div', { class: 'segmented', role: 'tablist' }, [['lista', 'Grupos'], ['codigos', 'Por código']].map(([k, l]) =>
    h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(vistaActual === k), onclick: () => { vistaActual = k; guardarV('grupos.vista', k); seg.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === l))); pintar(); } }, l)));

  // solo los grupos confirmados (activos); los no abiertos no salen en el listado
  const confirmados = grupos.filter((g) => g.activo);
  const alumnosDia = (g, dia) => activos(g).filter((m) => !m.dias?.length || m.dias.includes(dia));
  const nombresDia = (g, dia) => alumnosDia(g, dia).map((m) => aluPor.get(m.alumno_id)).filter(Boolean).map(nombreAlumno).sort((a, b) => a.localeCompare(b, 'es'));
  function pintar() {
    if (vistaActual === 'codigos') {
      // cada código (un día de un grupo) en su propia fila, sin juntarlos por grupo
      const filas = confirmados.flatMap((g) => (g.sesiones || []).map((s2) => ({ g, s: s2 }))).sort((a, b) => ordenCodigo(a.s.codigo) - ordenCodigo(b.s.codigo) || a.s.dia - b.s.dia || a.s.hora_inicio.localeCompare(b.s.hora_inicio));
      const profDe = (x) => pPor.get(x.s.profesora_id || x.g.profesora_id); const aulaDe = (x) => aPor.get(x.s.aula_id || x.g.aula_id);
      clear(cont, tabla([
        { t: 'Código', s: (x) => String(ordenCodigo(x.s.codigo)).padStart(6, '0'), v: (x) => (x.s.codigo ? h('span', { class: 'ac-codigo-g' }, x.s.codigo) : '') },
        { t: 'Grupo', s: (x) => x.g.nombre, v: (x) => h('span', {}, h('strong', {}, x.g.nombre), x.g.colegio ? h('span', { class: 'ac-cole-g small' }, x.g.colegio) : null) },
        { t: 'Día', s: (x) => x.s.dia, v: (x) => DIAS[x.s.dia] },
        { t: 'Hora', v: (x) => `${hhmm(x.s.hora_inicio)}-${hhmm(x.s.hora_fin)}` },
        { t: 'Nivel', s: (x) => x.g.nivel || '', v: (x) => pillNivel(x.g.nivel) },
        { t: 'Profesora', s: (x) => profDe(x)?.nombre || '', v: (x) => (profDe(x) ? h('span', {}, h('span', { class: 'ac-punto', style: `background:${profDe(x).color}` }), profDe(x).nombre) : '') },
        { t: 'Aula', s: (x) => aulaDe(x)?.nombre || '', v: (x) => aulaDe(x)?.nombre || '' },
        { t: 'Plazas', num: true, s: (x) => alumnosDia(x.g, x.s.dia).length, v: (x) => { const n = alumnosDia(x.g, x.s.dia).length; return pill(`${n}/${x.g.capacidad}`, n > x.g.capacidad ? 'warn' : n === x.g.capacidad ? 'ok' : 'off'); } },
        ...(verAlumnos ? [{ t: 'Alumnos', s: (x) => nombresDia(x.g, x.s.dia).join(' '), v: (x) => h('div', { class: 'ac-alu-lista' }, nombresDia(x.g, x.s.dia).map((n) => h('span', {}, n))) }] : []),
      ], filas, { onClick: (x) => abrirGrupo(x.g, { ctx, curso, profes, aulas, alumnos, ls, recargar }), vacio: 'No hay grupos confirmados.' }));
    } else if (vistaActual === 'lista') {
      clear(cont, tabla([
        { t: 'Código', s: (g) => codigosOrden(g), v: (g) => h('span', { class: 'ac-codigos' }, codigosDe(g).map((c) => h('span', { class: 'ac-codigo-g', title: `${DIAS_CORTO[c.dia]} ${hhmm(c.hora_inicio)}` }, c.codigo))) },
        { t: 'Grupo', s: (g) => `${g.nombre} ${g.colegio || ''}`, v: (g) => h('span', {}, h('strong', {}, g.nombre), g.colegio ? h('span', { class: 'ac-cole-g small' }, g.colegio) : null) },
        { t: 'Modalidad · nivel', s: (g) => [g.modalidad, g.nivel].filter(Boolean).join(' · '), v: (g) => h('span', {}, g.modalidad || '', g.modalidad && g.nivel ? ' · ' : '', pillNivel(g.nivel)) },
        { t: 'Profesora', v: (g) => (pPor.get(g.profesora_id) ? h('span', {}, h('span', { class: 'ac-punto', style: `background:${pPor.get(g.profesora_id).color}` }), pPor.get(g.profesora_id).nombre) : '') },
        { t: 'Aula', v: (g) => aPor.get(g.aula_id)?.nombre || '' },
        { t: 'Horario', v: sesionesTexto },
        // plazas reales de cada día (cada código): cuenta los alumnos que vienen ese día (los de un solo día solo suman en el suyo)
        { t: 'Plazas', num: true, s: (g) => activos(g).length, v: (g) => { const cs = codigosDe(g);
          if (cs.length < 2) { const n = activos(g).length; return pill(`${n}/${g.capacidad}`, n > g.capacidad ? 'warn' : n === g.capacidad ? 'ok' : 'off'); }
          return h('span', { class: 'ac-codigos' }, cs.map((c) => { const n = activos(g).filter((m) => !m.dias?.length || m.dias.includes(c.dia)).length;
            return h('span', { title: `${c.codigo} · ${DIAS[c.dia]}` }, pill(`${DIAS_CORTO[c.dia]} ${n}/${g.capacidad}`, n > g.capacidad ? 'warn' : n === g.capacidad ? 'ok' : 'off')); })); } },
        ...(verAlumnos ? [{ t: 'Alumnos', s: (g) => nombresAlumnos(g).join(' '), v: (g) => h('div', { class: 'ac-alu-lista' }, nombresAlumnos(g).map((n) => h('span', {}, n))) }] : []),
      ], confirmados.slice().sort((a, b) => codigosOrden(a).localeCompare(codigosOrden(b)) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true })), { onClick: (g) => abrirGrupo(g, { ctx, curso, profes, aulas, alumnos, ls, recargar }), vacio: 'Aún no hay grupos en este curso. Crea el primero con «+ Nuevo grupo».' }));
    } else clear(cont, recursos(profes, aulas, editor, recargar));
  }
  const chkAl = h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: verAlumnos, onchange: (e) => { verAlumnos = e.target.checked; guardarV('grupos.verAlumnos', verAlumnos); pintar(); } }), ' Ver alumnos');
  clear(view, cabecera(`Grupos · ${curso.nombre}`, propio ? `${grupos.filter((g) => g.activo).length} grupos tuyos` : `${grupos.filter((g) => g.activo).length} grupos`, seg, chkAl, editor && !propio ? h('a', { class: 'btn small', href: '#/ac_horarios_importar' }, 'Importar del Excel') : null, editor && !propio ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrirGrupo(null, { ctx, curso, profes, aulas, alumnos, ls, recargar }) }, '+ Nuevo grupo') : null),
    propio && !yo ? h('div', { class: 'banner warn' }, 'Tu usuario todavía no está enlazado a una ficha de profesora, así que no se te asigna ningún grupo. Pide a un administrador que lo enlace en Usuarios.') : null, cont);
  pintar();
}

// ---------- profesoras y aulas ----------
function recursos(profes, aulas, editor, recargar) {
  const lista = (titulo, filas, tabla_, extra, nuevo) => h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, titulo),
    h('div', {}, filas.map((f) => extra(f))), editor ? nuevo : null);
  const guardarCampo = async (tabla_, id, parche) => { try { await api.upd(tabla_, id, parche); toast('Guardado'); } catch (ex) { toast(ex.message, 'error'); } };
  const nuevoP = (() => { const i = txt('', { placeholder: 'Nombre de la profesora' }); return h('div', { class: 'fila-anadir' }, i, h('button', { class: 'btn small', type: 'button', onclick: async () => { if (!i.value.trim()) return; try { await api.ins('ac_profesoras', { nombre: i.value.trim(), orden: profes.length }); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Añadir')); })();
  const nuevoA = (() => { const i = txt('', { placeholder: 'Nombre del aula (L1, L2, EXT…)' }); return h('div', { class: 'fila-anadir' }, i, h('button', { class: 'btn small', type: 'button', onclick: async () => { if (!i.value.trim()) return; try { await api.ins('ac_aulas', { nombre: i.value.trim(), orden: aulas.length }); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Añadir')); })();
  return h('div', { class: 'ac-dos-col' },
    lista('Profesoras', profes, null, (p) => h('div', { class: 'ac-fila' },
      h('input', { type: 'color', value: p.color, disabled: !editor, onchange: (e) => guardarCampo('ac_profesoras', p.id, { color: e.target.value }), 'aria-label': `Color de ${p.nombre}` }),
      h('input', { type: 'text', class: 'cell cell-text', value: p.nombre, disabled: !editor, onchange: (e) => guardarCampo('ac_profesoras', p.id, { nombre: e.target.value.trim() || p.nombre }) }),
      h('input', { type: 'number', step: '0.5', class: 'cell ac-imp', value: p.horas_semana ?? '', placeholder: 'h/sem', title: 'Horas semanales de contrato', disabled: !editor, onchange: (e) => guardarCampo('ac_profesoras', p.id, { horas_semana: e.target.value ? Number(e.target.value) : null }) }),
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: p.activa, disabled: !editor, onchange: (e) => guardarCampo('ac_profesoras', p.id, { activa: e.target.checked }) }), ' activa')), nuevoP),
    lista('Aulas', aulas, null, (a) => h('div', { class: 'ac-fila' },
      h('input', { type: 'text', class: 'cell cell-text', value: a.nombre, disabled: !editor, onchange: (e) => guardarCampo('ac_aulas', a.id, { nombre: e.target.value.trim() || a.nombre }) }),
      h('input', { type: 'number', class: 'cell ac-imp', value: a.capacidad ?? '', placeholder: 'aforo', disabled: !editor, onchange: (e) => guardarCampo('ac_aulas', a.id, { capacidad: e.target.value ? Number(e.target.value) : null }) }),
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: a.activa, disabled: !editor, onchange: (e) => guardarCampo('ac_aulas', a.id, { activa: e.target.checked }) }), ' activa')), nuevoA));
}

// ---------- ficha del grupo ----------
export function abrirGrupo(g, { ctx, curso, profes, aulas, alumnos, ls, recargar }) {
  const editor = ctx.edita('ac_grupos');
  const d = drawer({ titulo: g ? `Grupo ${g.nombre}` : 'Nuevo grupo', ancho: 720 });
  const F = {
    nombre: txt(g?.nombre, { placeholder: 'KIDS 1, TEENS 5, ADULTS 6…' }), modalidad: sel(ls.modalidad || [], g?.modalidad, { vacio: '—' }), nivel: txt(g?.nivel, { placeholder: 'L1, A2, B1…' }),
    prof: sel(profes.filter((p) => p.activa || p.id === g?.profesora_id).map((p) => [p.id, p.nombre]), g?.profesora_id, { vacio: 'Sin asignar' }),
    aula: sel(aulas.filter((a) => a.activa || a.id === g?.aula_id).map((a) => [a.id, a.nombre]), g?.aula_id, { vacio: 'Sin asignar' }),
    cap: numero(g?.capacidad ?? 10, { step: '1' }) /* Kids 10, Teens y Adults 8 */, anios: txt(g?.anios_nacimiento, { placeholder: '2015-2016' }), colegio: txt(g?.colegio, { placeholder: 'Solo extraescolares: Mas Rampinyo, Elvira Cuyàs, FEDAC…' }), notas: area(g?.notas),
    activo: h('input', { type: 'checkbox', checked: g ? g.activo : true }),
  };
  let sesiones = (g?.sesiones || []).map((s) => ({ ...s })).sort((a, b) => a.dia - b.dia);
  const quitadas = [];
  const filasSes = h('div');
  const pintarSes = () => clear(filasSes, sesiones.map((s, i) => h('div', { class: 'ac-fila' },
    sel(DIAS.slice(1, 7).map((n, k) => [String(k + 1), n]), String(s.dia), { onchange: (e) => { s.dia = Number(e.target.value); }, disabled: !editor }),
    h('input', { type: 'time', value: hhmm(s.hora_inicio), disabled: !editor, onchange: (e) => { s.hora_inicio = e.target.value; } }), '–',
    h('input', { type: 'time', value: hhmm(s.hora_fin), disabled: !editor, onchange: (e) => { s.hora_fin = e.target.value; } }),
    editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => { if (s.id) quitadas.push(s.id); sesiones.splice(i, 1); pintarSes(); } }, 'Quitar') : null)));
  pintarSes();
  d.cuerpo.append(
    h('div', { class: 'form-section' }, h('h3', {}, 'Grupo'), campo('Nombre', F.nombre, { req: true }), campo('Modalidad', F.modalidad), campo('Nivel', F.nivel), campo('Capacidad', F.cap),
      campo('Profesora', F.prof), campo('Aula', F.aula), campo('Años de nacimiento', F.anios), campo('Colegio (fuera del centro)', F.colegio), h('label', { class: 'check' }, F.activo, ' Grupo activo'), campo('Notas', F.notas, { full: true })),
    h('div', { class: 'form-section' }, h('h3', {}, 'Sesiones semanales'), h('div', { class: 'full' }, filasSes, editor ? h('button', { class: 'btn small', type: 'button', onclick: () => { sesiones.push({ dia: 1, hora_inicio: '17:00', hora_fin: '18:00' }); pintarSes(); } }, '+ Añadir sesión') : null)));

  if (g) {
    const cajaAl = h('div');
    const buscador = buscadorAlumno(alumnos, { soloActivos: true, placeholder: 'Añadir alumno al grupo…' });
    const pintarAl = () => clear(cajaAl, activos(g).map((m) => { const a = alumnos.find((x) => x.id === m.alumno_id); return h('div', { class: 'ac-fila' }, h('span', {}, nombreAlumno(a)), editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { try { await api.upd('ac_alumno_grupo', m.id, { fecha_baja: new Date().toISOString().slice(0, 10) }); m.fecha_baja = 'x'; pintarAl(); recargarFondo(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : null); }), activos(g).length ? null : h('div', { class: 'muted small' }, 'Sin alumnos en el grupo.'));
    const recargarFondo = () => api.invalidar();
    pintarAl();
    const add = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      const a = buscador.getAlumno(); if (!a) { toast('Elige un alumno de la lista.', 'error'); return; }
      if (activos(g).some((m) => m.alumno_id === a.id)) { toast('Ya está en el grupo.', 'error'); return; }
      if (!await confirmarAvisos(avisosAlumnoGrupo(a, { ...g, sesiones }, await api.grupos(curso.id)))) return;
      try { const m = await api.insMany('ac_alumno_grupo', [{ alumno_id: a.id, grupo_id: g.id, fecha_baja: null }], { onConflict: 'alumno_id,grupo_id' }); g.miembros.push(m[0]); buscador.input.value = ''; pintarAl(); } catch (ex) { toast(ex.message, 'error'); }
    } }, 'Añadir');
    d.cuerpo.append(h('div', { class: 'form-section' }, h('h3', {}, 'Alumnos del grupo'), h('div', { class: 'full' }, cajaAl, editor ? h('div', { class: 'ac-fila' }, buscador, add) : null)));
  }

  const guardar = guardarBoton(g ? 'Guardar cambios' : 'Crear grupo', async () => {
    if (!F.nombre.value.trim()) { toast('Falta el nombre del grupo.', 'error'); return; }
    if (sesiones.some((s) => !s.hora_inicio || !s.hora_fin || s.hora_fin <= s.hora_inicio)) { toast('Revisa las horas de las sesiones (el fin debe ser posterior al inicio).', 'error'); return; }
    try {
      const fila = { nombre: F.nombre.value.trim(), modalidad: F.modalidad.value || null, nivel: F.nivel.value.trim() || null, profesora_id: F.prof.value || null, aula_id: F.aula.value || null,
        capacidad: Number(F.cap.value || 8), anios_nacimiento: F.anios.value.trim() || null, colegio: F.colegio.value.trim() || null, notas: F.notas.value.trim() || null, activo: F.activo.checked };
      const gr = g ? await api.upd('ac_grupos', g.id, fila) : await api.ins('ac_grupos', { curso_id: curso.id, ...fila });
      for (const id of quitadas) await api.del('ac_sesiones', id);
      for (const s of sesiones) {
        const datos = { dia: s.dia, hora_inicio: s.hora_inicio, hora_fin: s.hora_fin };
        if (s.id) await api.upd('ac_sesiones', s.id, datos); else await api.ins('ac_sesiones', { grupo_id: gr.id, ...datos });
      }
      toast('Grupo guardado'); d.cerrar(); recargar();
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  });
  guardar.disabled = !editor;
  const borrar = g && ctx.esAdmin() ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (!await confirmar({ titulo: `Eliminar el grupo ${g.nombre}`, texto: 'Se borran sus sesiones y la pertenencia de los alumnos. Los alumnos no se borran.', ok: 'Eliminar', peligro: true })) return;
    try { await api.del('ac_grupos', g.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Eliminar') : h('span');
  d.pie.append(borrar, h('div', { class: 'ac-fila' }, h('button', { class: 'btn', type: 'button', onclick: () => { d.cerrar(); recargar(); } }, 'Cerrar'), editor ? guardar : null));
}
