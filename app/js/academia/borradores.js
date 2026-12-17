// Borradores de horario: copia de todo lo de Horarios para probar cambios sin tocar el horario real (solo administradores).
// Un borrador guarda las filas de las tablas del horario en `datos` y cómo estaba el horario real al crearlo en `base`.
// Mientras se trabaja en un borrador, Horarios lee y escribe en él (apiBorrador) en lugar de en la base de datos.
// «Aplicar» lleva al horario real solo lo que se cambió en el borrador (lo que otros cambiaron en el real mientras tanto se respeta).
import { h, toast, confirmar } from '../ui.js';
import * as api from './api.js';
import { DIAS_CORTO } from './kit.js';

// tablas que se copian, en orden de alta (los grupos antes que sus sesiones y alumnos)
export const TABLAS = ['ac_grupos', 'ac_sesiones', 'ac_alumno_grupo', 'ac_grupo_pendientes', 'ac_profesora_bloqueos', 'ac_aula_usos'];
const NOMBRE_TABLA = { ac_grupos: 'grupos', ac_sesiones: 'sesiones', ac_alumno_grupo: 'alumnos en grupos', ac_grupo_pendientes: 'apuntados a mano / espera', ac_profesora_bloqueos: 'horas de profesoras', ac_aula_usos: 'usos de aulas' };
const AUDIT = new Set(['created_at', 'created_by', 'updated_at', 'updated_by', 'sesiones', 'miembros', 'pendientes']);
const limpia = (f) => Object.fromEntries(Object.entries(f).filter(([k]) => !AUDIT.has(k)));
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`);
const clon = (x) => JSON.parse(JSON.stringify(x));

// foto del horario real de un curso: filas planas de cada tabla
export async function fotoReal(curso) {
  api.invalidar();
  const [grupos, bloqueos, usos] = await Promise.all([api.grupos(curso.id), api.bloqueos(), api.aulaUsos(curso.id)]);
  const out = { ac_grupos: [], ac_sesiones: [], ac_alumno_grupo: [], ac_grupo_pendientes: [], ac_profesora_bloqueos: [], ac_aula_usos: [] };
  for (const g of grupos) {
    out.ac_grupos.push(limpia(g));
    for (const s of g.sesiones || []) out.ac_sesiones.push(limpia({ ...s, grupo_id: g.id }));
    for (const m of g.miembros || []) out.ac_alumno_grupo.push(limpia({ ...m, grupo_id: g.id }));
    for (const p of g.pendientes || []) out.ac_grupo_pendientes.push(limpia({ ...p, grupo_id: g.id }));
  }
  out.ac_profesora_bloqueos = bloqueos.filter((b) => !b.curso_id || b.curso_id === curso.id).map(limpia);
  out.ac_aula_usos = usos.map(limpia);
  return out;
}

// borradores del curso actual y de los siguientes (p. ej. el horario del próximo curso)
export const listar = (curso, cursos = []) => {
  const ids = [curso.id, ...cursos.filter((c) => c.fecha_inicio && curso.fecha_inicio && c.fecha_inicio > curso.fecha_inicio).map((c) => c.id)];
  return api.filas('ac_horario_borradores', 'id,curso_id,nombre,aplicado_at,created_at,updated_at', (q) => q.in('curso_id', ids)).then((l) => l.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')));
};
export const leer = async (id) => (await api.filas('ac_horario_borradores', '*', (q) => q.eq('id', id)))[0] || null;
export async function crear(curso, nombre, desde = null) {
  const real = await fotoReal(curso);
  return api.ins('ac_horario_borradores', { curso_id: curso.id, nombre, datos: clon(desde ? desde.datos : real), base: clon(desde ? desde.base : real) });
}

// «api» para Horarios mientras se trabaja en un borrador: lee y escribe en el borrador; lo demás (alumnos, profesoras…) sale de la base real
export function apiBorrador(b) {
  const D = clon(b.datos || {}); b.datos = D; for (const t of TABLAS) D[t] ||= [];
  let guardando = Promise.resolve(); let pendiente = false;
  const guardar = () => { // se guarda el borrador entero tras cada cambio (en cola, sin pisarse)
    if (pendiente) return guardando; pendiente = true;
    guardando = guardando.then(async () => { pendiente = false; await api.upd('ac_horario_borradores', b.id, { datos: clon(D) }); }).catch((ex) => toast('No se ha guardado el borrador: ' + ex.message, 'error'));
    return guardando;
  };
  const prohibido = (t) => { throw new Error(`En un borrador solo se cambia el horario (no ${t === 'ac_alumnos' || t === 'ac_responsables' ? 'alumnos nuevos' : t === 'ac_aulas' ? 'las aulas' : 'esto'}). Hazlo fuera del borrador.`); };
  const grupos = () => {
    const por = new Map(D.ac_grupos.map((g) => [g.id, { ...clon(g), sesiones: [], miembros: [], pendientes: [] }]));
    for (const s of D.ac_sesiones) por.get(s.grupo_id)?.sesiones.push(clon(s));
    for (const m of D.ac_alumno_grupo) por.get(m.grupo_id)?.miembros.push(clon(m));
    for (const p of D.ac_grupo_pendientes) por.get(p.grupo_id)?.pendientes.push(clon(p));
    return [...por.values()];
  };
  const proxy = {
    ...api,
    enBorrador: b,
    invalidar: () => {},
    grupos: async () => grupos(),
    bloqueos: async () => clon(D.ac_profesora_bloqueos),
    aulaUsos: async () => clon(D.ac_aula_usos),
    async ins(t, fila) { if (!TABLAS.includes(t)) prohibido(t); const r = { ...clon(fila), id: fila.id || nuevoId() }; D[t].push(r); await guardar(); return clon(r); },
    async upd(t, id, parche) { if (!TABLAS.includes(t)) prohibido(t); const r = D[t].find((x) => x.id === id); if (!r) throw new Error('No está en el borrador'); Object.assign(r, clon(parche)); await guardar(); return clon(r); },
    async del(t, id) { if (!TABLAS.includes(t)) prohibido(t); D[t] = D[t].filter((x) => x.id !== id); await guardar(); },
    async delMany(t, ids) { if (!TABLAS.includes(t)) prohibido(t); const s = new Set(ids); D[t] = D[t].filter((x) => !s.has(x.id)); await guardar(); },
  };
  return proxy;
}

// qué cambiaría en el horario real al aplicar: solo lo que se cambió en el borrador respecto a cómo estaba al crearlo
const igual = (a, b) => JSON.stringify(Object.entries(limpia(a)).sort()) === JSON.stringify(Object.entries(limpia(b)).sort());
export function cambios(b, real) {
  const out = {};
  for (const t of TABLAS) {
    const base = new Map((b.base?.[t] || []).map((r) => [r.id, r])); const dat = new Map((b.datos?.[t] || []).map((r) => [r.id, r])); const rea = new Map((real[t] || []).map((r) => [r.id, r]));
    const altas = [...dat.values()].filter((r) => !base.has(r.id) && !rea.has(r.id));
    const mods = [...dat.values()].filter((r) => base.has(r.id) && !igual(r, base.get(r.id)) && rea.has(r.id)).map((r) => {
      const p = {}; const b0 = base.get(r.id); for (const [k, v] of Object.entries(limpia(r))) if (JSON.stringify(v) !== JSON.stringify(b0[k])) p[k] = v;
      return { id: r.id, parche: p, choca: !igual(rea.get(r.id), b0) };
    });
    const bajas = [...base.values()].filter((r) => !dat.has(r.id) && rea.has(r.id));
    out[t] = { altas, mods, bajas };
  }
  return out;
}
export const resumenCambios = (c) => TABLAS.map((t) => { const x = c[t]; const n = x.altas.length + x.mods.length + x.bajas.length; return n ? `${NOMBRE_TABLA[t]}: ${[x.altas.length ? `${x.altas.length} nuevos` : '', x.mods.length ? `${x.mods.length} cambiados` : '', x.bajas.length ? `${x.bajas.length} quitados` : ''].filter(Boolean).join(', ')}` : null; }).filter(Boolean);

export async function aplicar(b, curso, perfilId) {
  const real = await fotoReal(curso);
  const c = cambios(b, real); const lineas = resumenCambios(c);
  if (!lineas.length) { toast('El borrador no tiene cambios respecto al horario real.'); return false; }
  const choques = TABLAS.reduce((n, t) => n + c[t].mods.filter((m) => m.choca).length, 0);
  if (!await confirmar({ titulo: `Aplicar «${b.nombre}» al horario real`, texto: `Se cambiará el horario real: ${lineas.join(' · ')}.${choques ? ` Ojo: ${choques} de esas filas también se cambiaron en el horario real desde que se creó el borrador; se quedará lo del borrador.` : ''}`, ok: 'Aplicar' })) return false;
  if (!await confirmar({ titulo: '¿Seguro?', texto: 'Confirma otra vez: el horario real quedará como en el borrador (solo lo que cambiaste en él). Lo que otros cambiaron en el horario real mientras tanto se mantiene.', ok: 'Sí, aplicar', peligro: true })) return false;
  for (const t of TABLAS) {
    for (const r of c[t].altas) await api.ins(t, limpia(r));
    for (const m of c[t].mods) if (Object.keys(m.parche).length) await api.upd(t, m.id, m.parche);
  }
  for (const t of [...TABLAS].reverse()) for (const r of c[t].bajas) await api.del(t, r.id);
  await api.upd('ac_horario_borradores', b.id, { aplicado_at: new Date().toISOString(), aplicado_por: perfilId || null });
  api.invalidar();
  toast('Borrador aplicado al horario real');
  return true;
}

// quién puede usar borradores: los administradores y las personas a las que se dé acceso (ac_borradores_acceso)
export async function puedeUsar(ctx) {
  if (ctx.esAdmin?.()) return true;
  const yo = ctx.state?.perfil?.id; if (!yo) return false;
  return (await api.filas('ac_borradores_acceso', 'profile_id', (q) => q.eq('profile_id', yo)).catch(() => [])).length > 0;
}

// botón discreto en la cabecera de Horarios; abre el panel de borradores
export const botonBorradores = (actual, abrir) => h('button', { class: 'btn small ghost ac-borr-btn' + (actual ? ' activo' : ''), type: 'button', title: 'Borradores de horario: copias para probar cambios sin tocar el horario real', onclick: abrir }, actual ? '✎ Borrador' : 'Borradores');
// aviso fijo mientras se trabaja en un borrador (para no confundirlo con el real)
export const avisoBorrador = (actual, { salir, abrir }) => (actual ? h('div', { class: 'ac-borr-barra activo' },
  h('strong', {}, `✎ Estás en el borrador «${actual.nombre}»`), h('span', { class: 'small' }, ' · lo que cambies aquí no afecta al horario real'),
  h('span', { class: 'ac-fila', style: 'margin-left:auto' }, h('button', { class: 'btn small ghost', type: 'button', onclick: abrir }, 'Borradores…'), h('button', { class: 'btn small', type: 'button', onclick: salir }, 'Volver al horario real'))) : null);

// panel (ventana lateral) con los borradores, las acciones y, para administradores, quién puede usarlos
export function panelBorradores({ drawer, lista, actual, admin, alElegir, alCrear, alAplicar, alBorrar, alRenombrar, proximo, cursos = [] }) {
  const d = drawer({ titulo: 'Borradores de horario', ancho: 520 });
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Un borrador es una copia de todo lo de Horarios (grupos, alumnos, sesiones, horas de profesoras y uso de aulas) para probar cambios. Nada llega al horario real hasta que pulses «Aplicar al horario real».'),
    h('div', { class: 'ac-borr-lista' },
      h('div', { class: 'ac-borr-f' + (!actual ? ' sel' : '') }, h('strong', {}, 'Horario real'), !actual ? h('span', { class: 'pill ok' }, 'abierto') : h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); alElegir(null); } }, 'Abrir')),
      lista.map((x) => h('div', { class: 'ac-borr-f' + (actual?.id === x.id ? ' sel' : '') }, h('span', {}, h('strong', {}, x.nombre), proximo && x.curso_id !== proximo.cursoActualId ? h('span', { class: 'pill', style: 'margin-left:6px' }, cursos.find((c) => c.id === x.curso_id)?.nombre || 'otro curso') : null, x.aplicado_at ? h('span', { class: 'muted small' }, ' · aplicado') : null),
        actual?.id === x.id ? h('span', { class: 'pill warn' }, 'abierto') : h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); alElegir(x.id); } }, 'Abrir')))),
    h('div', { class: 'ac-fila', style: 'margin-top:8px' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); alCrear(); } }, actual ? 'Duplicar este borrador' : '+ Nuevo borrador (copia del real)'),
      actual ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => { d.cerrar(); alRenombrar(); } }, 'Renombrar') : null,
      actual ? h('button', { class: 'btn small ghost danger', type: 'button', onclick: () => { d.cerrar(); alBorrar(); } }, 'Borrar este borrador') : null),
    proximo && !actual ? h('div', { class: 'card ac-borr-prox' }, h('strong', {}, `Horario del próximo curso (${proximo.nombre})`),
      h('p', { class: 'small muted' }, 'Crea un borrador del curso que viene con todos los alumnos: mantienen su día y su hora, suben de nivel según su año de nacimiento (2 años por nivel), los de L5 que acaban salen en una lista para pasarlos a Teens a mano, y se marcan los Teens que deberían subir y quien no va por su edad. Comprueba que no falte nadie.'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => { d.cerrar(); proximo.alCrear(); } }, `Crear horario ${proximo.nombre}`)) : null,
    actual ? h('div', { class: 'card ac-borr-aplicar' }, h('strong', {}, 'Aplicar al horario real'), h('p', { class: 'small muted' }, 'Lleva al horario real solo lo que cambiaste en este borrador. Pide doble confirmación.'),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => { d.cerrar(); alAplicar(); } }, `Aplicar «${actual.nombre}» al horario real`)) : null);
  if (admin) {
    const caja = h('div', { class: 'small muted' }, 'Cargando…');
    d.cuerpo.append(h('h3', { class: 'sub-titulo' }, 'Quién puede usar borradores'), h('p', { class: 'small muted' }, 'Los administradores siempre. Marca otras personas para darles acceso.'), caja);
    Promise.all([api.usuarios().catch(() => []), api.filas('ac_borradores_acceso', 'profile_id').catch(() => [])]).then(([us, acc]) => {
      const con = new Set(acc.map((a) => a.profile_id));
      caja.replaceChildren(...us.filter((u) => u.rol !== 'admin').map((u) => h('label', { class: 'check small', style: 'display:block' }, h('input', { type: 'checkbox', checked: con.has(u.id), 'aria-label': `Borradores: ${u.nombre || u.email}`, onchange: async (e) => {
        try { if (e.target.checked) await api.ins('ac_borradores_acceso', { profile_id: u.id }); else await api.delWhere('ac_borradores_acceso', 'profile_id', u.id); toast(e.target.checked ? `${u.nombre || u.email} puede usar borradores` : 'Acceso quitado'); } catch (ex) { e.target.checked = !e.target.checked; toast(ex.message, 'error'); }
      } }), ` ${u.nombre || u.email}`)));
      if (!caja.childElementCount) caja.append(h('span', { class: 'muted small' }, 'No hay más usuarios.'));
    });
  }
  d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: () => d.cerrar() }, 'Cerrar'));
  return d;
}

// ---------- horario del próximo curso ----------
// Regla 1: cada alumno mantiene su día y su hora. Los niveles van por año de nacimiento, 2 años por nivel:
// en el curso que empieza el año Y, Level n = nacidos en Y-2n-2 y Y-2n-1 (2027: L1 = 2023/2024 … L5 = 2015/2016); después, Teens.
// · Kids / extraescolares que siguen su edad: si les toca subir, pasan al grupo del nivel siguiente del mismo día y hora (se crea si no existe;
//   puede pasar de 10). Los de L5 que acaban van a la lista «Pasan a TEENS» (se colocan a mano).
// · Teens: se quedan donde están; se marcan los que por edad deberían subir de nivel (A2 → B1 → B2).
// · Quien no va por su edad (o no tiene fecha de nacimiento): se queda en su nivel y se marca.
// · Adults y Babies: igual que ahora.
const NIV_TEENS = ['A2', 'B1', 'B2', 'C1'];
export const nivelPorEdad = (anio, Y) => Math.floor((Y - 1 - anio) / 2); // 1..5 Kids; 6 = Teens A2, 7 = B1…
const anioDe = (a) => (a?.fecha_nacimiento ? Number(String(a.fecha_nacimiento).slice(0, 4)) : null);
const numNivel = (g) => { const m = /(\d+)/.exec(g.nivel || ''); return m ? Number(m[1]) : null; };
const esKids = (g) => /kids|extra/i.test(g.modalidad || '');
const esTeens = (g) => /teens/i.test(g.modalidad || '');
const rangoNivel = (n, Y) => `${Y - 2 * n - 2}/${Y - 2 * n - 1}`;
const nombreG = (g, dias, hora) => {
  const mod = /extra/i.test(g.modalidad || '') ? `EXTRA${g.colegio ? ' ' + String(g.colegio).toUpperCase() : ''}` : String(g.modalidad || 'Grupo').toUpperCase();
  return [mod, [...new Set(dias)].sort((a, b) => a - b).map((k) => DIAS_CORTO[k]).join('-'), hora, /level\s*(\d)/i.test(g.nivel || '') ? 'L' + /(\d)/.exec(g.nivel)[1] : g.nivel].filter(Boolean).join(' · ');
};

export async function crearProximoCurso(cursoAct, cursoSig, nombre) {
  const Y = Number(String(cursoSig.fecha_inicio).slice(0, 4)); const Y0 = Y - 1;
  const alta = cursoSig.fecha_inicio;
  const [real, alumnos, baseSig] = await Promise.all([fotoReal(cursoAct), api.alumnos(), fotoReal(cursoSig)]);
  const aPor = new Map(alumnos.map((a) => [a.id, a]));
  const D = { ac_grupos: [], ac_sesiones: [], ac_alumno_grupo: [], ac_grupo_pendientes: [], ac_profesora_bloqueos: [], ac_aula_usos: [], marcas: {}, pasanTeens: [], resumen: {} };
  const nuevoG = new Map(); // id viejo → grupo nuevo
  for (const g of real.ac_grupos) {
    const n = numNivel(g); const r = { ...g, id: nuevoId(), curso_id: cursoSig.id };
    if (esKids(g) && n >= 1 && n <= 5 && g.anios_nacimiento === rangoNivel(n, Y0)) r.anios_nacimiento = rangoNivel(n, Y); // los años de cada nivel avanzan
    nuevoG.set(g.id, r); D.ac_grupos.push(r);
  }
  const sesDe = new Map();
  for (const s of real.ac_sesiones) { const g = nuevoG.get(s.grupo_id); if (!g) continue; const r = { ...s, id: nuevoId(), grupo_id: g.id }; D.ac_sesiones.push(r); (sesDe.get(g.id) || sesDe.set(g.id, []).get(g.id)).push(r); }
  for (const p of real.ac_grupo_pendientes) { const g = nuevoG.get(p.grupo_id); if (g) D.ac_grupo_pendientes.push({ ...p, id: nuevoId(), grupo_id: g.id }); }
  D.ac_profesora_bloqueos = [...baseSig.ac_profesora_bloqueos, ...real.ac_profesora_bloqueos.filter((b) => b.curso_id).map((b) => ({ ...b, id: nuevoId(), curso_id: cursoSig.id }))];
  D.ac_aula_usos = real.ac_aula_usos.map((u) => ({ ...u, id: nuevoId(), curso_id: cursoSig.id }));
  // grupo del nivel destino para un día y hora (mismo tipo y colegio); si no hay, se crea copiando el de origen
  const hhmm = (t) => String(t || '').slice(0, 5);
  const buscar = (g0, nivelN, dia, hora) => D.ac_grupos.find((g) => g.modalidad === g0.modalidad && (g.colegio || '') === (g0.colegio || '') && numNivel(g) === nivelN && (sesDe.get(g.id) || []).some((s) => s.dia === dia && hhmm(s.hora_inicio) === hora));
  const creados = [];
  const crearG = (g0, nivelN, dias, ses0) => {
    const g = { ...g0, id: nuevoId(), curso_id: cursoSig.id, nivel: `Level ${nivelN}`, anios_nacimiento: rangoNivel(nivelN, Y), activo: true, nombre_anterior: null, profesora_id: null, aula_id: null };
    g.nombre = nombreG(g, dias, hhmm(ses0[0].hora_inicio)); D.ac_grupos.push(g); creados.push(g.nombre);
    for (const s of ses0.filter((x) => dias.includes(x.dia))) { const r = { ...s, id: nuevoId(), grupo_id: g.id, codigo: null, profesora_id: null, aula_id: null }; D.ac_sesiones.push(r); (sesDe.get(g.id) || sesDe.set(g.id, []).get(g.id)).push(r); }
    return g;
  };
  const res = { total: 0, quedan: 0, suben: 0, teens: 0, marcadosSube: 0, marcadosEdad: 0, sinFecha: 0, gruposCreados: creados };
  const marcar = (id, tipo, motivo) => { if (!D.marcas[id]) D.marcas[id] = { tipo, motivo }; };
  const meter = (alumno_id, g, dias) => D.ac_alumno_grupo.push({ id: nuevoId(), alumno_id, grupo_id: g.id, fecha_alta: alta, fecha_baja: null, dias });
  const vistos = new Set(); // alumnos (y grupo de origen) ya colocados, para comprobar que no falta nadie
  const activos = real.ac_alumno_grupo.filter((m) => !m.fecha_baja);
  for (const m of activos) {
    const g0 = real.ac_grupos.find((g) => g.id === m.grupo_id); const gN = nuevoG.get(m.grupo_id); if (!g0 || !gN) continue;
    res.total++; vistos.add(m.id);
    const a = aPor.get(m.alumno_id); const anio = anioDe(a); const n = numNivel(g0);
    const ses0 = real.ac_sesiones.filter((s) => s.grupo_id === g0.id); const dias = m.dias?.length ? m.dias : [...new Set(ses0.map((s) => s.dia))];
    const quedar = () => { meter(m.alumno_id, gN, m.dias || null); res.quedan++; };
    if (esKids(g0) && n >= 1 && n <= 5) {
      if (!anio) { quedar(); marcar(m.alumno_id, 'no-toca-edad', 'Sin fecha de nacimiento: se queda en su nivel'); res.sinFecha++; continue; }
      if (nivelPorEdad(anio, Y0) !== n) { quedar(); marcar(m.alumno_id, 'no-toca-edad', `Nacido en ${anio}: no va por su edad (por edad le tocaría ${nivelPorEdad(anio, Y) > 5 ? 'Teens' : 'Level ' + Math.max(1, nivelPorEdad(anio, Y))}); se queda en Level ${n}`); res.marcadosEdad++; continue; }
      const nN = nivelPorEdad(anio, Y);
      if (nN <= n) { quedar(); continue; }
      if (n === 5) { // acaba Kids: a la lista para colocarlo a mano en Teens
        D.pasanTeens.push({ alumno_id: m.alumno_id, anio, desde: g0.nombre, dias, hora: hhmm(ses0[0]?.hora_inicio), colegio: g0.colegio || null }); res.teens++; continue;
      }
      // sube un nivel: mismo día y misma hora
      const porDia = new Map();
      for (const d of dias) { const s0 = ses0.find((s) => s.dia === d); if (!s0) continue; const hora = hhmm(s0.hora_inicio); let g = buscar(g0, n + 1, d, hora); if (!g) g = crearG(g0, n + 1, dias, ses0); (porDia.get(g.id) || porDia.set(g.id, { g, dias: [] }).get(g.id)).dias.push(d); }
      for (const { g, dias: dd } of porDia.values()) { const dG = [...new Set((sesDe.get(g.id) || []).map((s) => s.dia))]; meter(m.alumno_id, g, dG.every((k) => dd.includes(k)) ? null : dd); }
      res.suben++; continue;
    }
    quedar();
    if (esTeens(g0)) {
      const t = NIV_TEENS.indexOf(String(g0.nivel || '').toUpperCase());
      if (!anio || t < 0) { marcar(m.alumno_id, 'no-toca-edad', anio ? 'Nivel de Teens desconocido' : 'Sin fecha de nacimiento'); if (!anio) res.sinFecha++; else res.marcadosEdad++; continue; }
      const nAct = nivelPorEdad(anio, Y0) - 6; const nSig = nivelPorEdad(anio, Y) - 6;
      if (nAct !== t) { marcar(m.alumno_id, 'no-toca-edad', `Nacido en ${anio}: no va por su edad en ${g0.nivel}`); res.marcadosEdad++; }
      else if (nSig > t) { marcar(m.alumno_id, 'sube-nivel', `Nacido en ${anio}: por edad pasaría a ${NIV_TEENS[nSig] || 'siguiente nivel'}`); res.marcadosSube++; }
    }
  }
  // comprobación: todos los alumnos que hoy están en un grupo están en el borrador o en la lista de Teens
  const enBorr = new Set([...D.ac_alumno_grupo.map((x) => x.alumno_id), ...D.pasanTeens.map((x) => x.alumno_id)]);
  const faltan = [...new Set(activos.map((x) => x.alumno_id))].filter((id) => !enBorr.has(id));
  res.alumnos = new Set(activos.map((x) => x.alumno_id)).size; res.faltan = faltan.map((id) => { const a = aPor.get(id); return a ? `${a.nombre} ${a.apellidos || ''}`.trim() : id; });
  D.resumen = res;
  const b = await api.ins('ac_horario_borradores', { curso_id: cursoSig.id, nombre, datos: D, base: baseSig });
  return { b, res };
}
