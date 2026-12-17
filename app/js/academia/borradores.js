// Borradores de horario: copia de todo lo de Horarios para probar cambios sin tocar el horario real (solo administradores).
// Un borrador guarda las filas de las tablas del horario en `datos` y cómo estaba el horario real al crearlo en `base`.
// Mientras se trabaja en un borrador, Horarios lee y escribe en él (apiBorrador) en lugar de en la base de datos.
// «Aplicar» lleva al horario real solo lo que se cambió en el borrador (lo que otros cambiaron en el real mientras tanto se respeta).
import { h, toast, confirmar } from '../ui.js';
import * as api from './api.js';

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

export const listar = (curso) => api.filas('ac_horario_borradores', 'id,curso_id,nombre,aplicado_at,created_at,updated_at', (q) => q.eq('curso_id', curso.id)).then((l) => l.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')));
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

// barra de borradores (arriba de Horarios). estado = { id } del borrador abierto (o null = horario real)
export function barraBorradores({ lista, actual, alElegir, alCrear, alAplicar, alBorrar, alRenombrar }) {
  const s = h('select', { 'aria-label': 'Horario o borrador', onchange: (e) => alElegir(e.target.value || null) },
    h('option', { value: '' }, 'Horario real'),
    lista.map((x) => h('option', { value: x.id, selected: actual?.id === x.id }, `Borrador: ${x.nombre}${x.aplicado_at ? ' (aplicado)' : ''}`)));
  return h('div', { class: 'ac-borr-barra' + (actual ? ' activo' : '') },
    h('span', { class: 'small' }, actual ? h('strong', {}, '✎ Borrador · los cambios no afectan al horario real') : 'Borradores:'), s,
    h('button', { class: 'btn small', type: 'button', title: actual ? 'Copia de este borrador' : 'Copia del horario real para probar cambios', onclick: alCrear }, actual ? 'Duplicar' : '+ Nuevo borrador'),
    actual ? [
      h('button', { class: 'btn small primary', type: 'button', onclick: alAplicar }, 'Aplicar al horario real'),
      h('button', { class: 'btn small ghost', type: 'button', onclick: alRenombrar }, 'Renombrar'),
      h('button', { class: 'btn small ghost', type: 'button', onclick: alBorrar }, 'Borrar borrador'),
    ] : null);
}
