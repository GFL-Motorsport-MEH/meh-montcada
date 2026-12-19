// Bajas: registro de bajas con motivo, permanencia en la academia y resumen por motivo.
import { leerV, guardarV, crearAviso } from '../vista.js';
import { ofrecerQuitarDelHorario } from './avisos.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, fecha, sel, drawer, cabecera, tabla, selColor, PALETA_LISTAS, nombreAlumno, guardarBoton, buscadorAlumno, refrescar } from './kit.js';
import { abrirFicha } from './alumnos.js';

const meses = (a, b) => { if (!a || !b) return null; const x = new Date(a), y = new Date(b); return Math.max(0, (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth()); };
export const permanencia = (a, b) => {
  const m = meses(a, b); if (m === null) return '';
  if (m >= 12) { const y = Math.floor(m / 12), r = m % 12; return r ? `${y} a ${r} m` : `${y} a`; }
  if (m === 0) { const d = Math.max(0, Math.round((new Date(b) - new Date(a)) / 864e5)); return d === 1 ? '1 día' : `${d} días`; }
  return m === 1 ? '1 mes' : `${m} meses`;
};


// Un color por motivo (se reutiliza en la ficha del alumno). Los motivos nuevos reciben uno estable según su texto.
const COLORES = {
  'cambio residencia': '#2563eb', 'cambio de residencia': '#2563eb', 'incompatibilidad horaria': '#7c3aed', 'falta de aprendizaje': '#d97706',
  'problema con profesora': '#dc2626', 'problema con otros alumnos': '#be185d', 'problema con gestion': '#0891b2', 'no le gusta el metodo': '#ea580c',
  'precio': '#16a34a', 'problemas economicos': '#65a30d', 'motivos economicos': '#65a30d', 'problemas personales': '#0d9488', 'enfermedad': '#e11d48',
  'baja pero volvera': '#0ea5e9', 'cambio de actividad': '#a21caf', 'otros': '#78716c', 'sin motivos': '#6b7280', 'sin motivo': '#6b7280',
};
const EXTRA = ['#b45309', '#4338ca', '#047857', '#9d174d', '#0369a1', '#a16207'];
const DE_LISTA = new Map(); // color elegido en la lista de motivos (tiene prioridad)
export const usarColoresLista = (items) => { DE_LISTA.clear(); for (const x of items || []) if (x.color) DE_LISTA.set(x.valor, x.color); };
export const colorMotivo = (m) => { if (DE_LISTA.has(m)) return DE_LISTA.get(m); const k = normalizar(m || 'sin motivo'); if (COLORES[k]) return COLORES[k]; let x = 0; for (const c of k) x = (x * 31 + c.charCodeAt(0)) >>> 0; return EXTRA[x % EXTRA.length]; };
// desplegable de motivo que guarda al momento; se usa en la tabla y en la ficha
export const selMotivo = (items, baja, { onGuardado } = {}) => selColor(items, baja.motivo || '', { vacio: 'Sin motivo', label: 'Motivo de la baja', onchange: async (e) => {
  const v = e.target.value || null; const antes = baja.motivo || null;
  try { const { supabase } = await import('../db.js'); const { error } = await supabase.from('ac_bajas').update({ motivo: v }).eq('id', baja.id); if (error) throw error; baja.motivo = v; api.invalidar(); toast('Motivo guardado'); onGuardado?.(); }
  catch (ex) { e.target.value = antes || ''; e.target.dispatchEvent(new Event('repintar')); toast('No se ha guardado: ' + ex.message, 'error'); }
} });
// comentarios de la baja: se editan en el sitio y se guardan al salir del cuadro
export const editarComentario = (baja, { filas = 2 } = {}) => h('textarea', { class: 'ac-comentario-baja', rows: filas, placeholder: 'Comentarios de la baja…', 'aria-label': 'Comentarios de la baja', onclick: (e) => e.stopPropagation(),
  onchange: async (e) => {
    const v = e.target.value.trim() || null; const antes = baja.comentarios || null;
    try { const { supabase } = await import('../db.js'); const { error } = await supabase.from('ac_bajas').update({ comentarios: v }).eq('id', baja.id); if (error) throw error; baja.comentarios = v; api.invalidar(); toast('Comentario guardado'); }
    catch (ex) { e.target.value = antes || ''; toast('No se ha guardado: ' + ex.message, 'error'); }
  } }, baja.comentarios || '');
export const pillMotivo = (m) => h('span', { class: 'ac-motivo', style: `--c:${colorMotivo(m)}` }, m || 'Sin motivo');

export async function renderBajas(view, ctx) {
  clear(view, cargando());
  const [bajas, alumnos, ls, lc] = await Promise.all([api.bajas(), api.alumnos(), api.listas(), api.listasColor()]);
  const itemsMotivo = lc.motivo_baja || []; usarColoresLista(itemsMotivo);
  const editor = ctx.edita('ac_bajas');
  const puedeListas = ctx.esAdmin() || ctx.edita('ac_alumnos'); // crear/renombrar motivos escribe en la lista compartida
  const recargar = () => { api.invalidar(); refrescar(); };
  const porMotivo = new Map();
  for (const b of bajas) { const m = b.motivo || 'Sin motivo'; porMotivo.set(m, (porMotivo.get(m) || 0) + 1); }
  const resumen = [...porMotivo.entries()].sort((a, b) => b[1] - a[1]);
  const sinEnlazar = bajas.filter((b) => !b.alumno).length;
  let filtro = leerV('bajas.motivo', '');
  if (filtro && !porMotivo.has(filtro)) filtro = '';
  const barra = h('div', { class: 'ac-barra-motivos' }, resumen.map(([m, n]) => h('span', { style: `flex:${n};--c:${colorMotivo(m)}`, title: `${m}: ${n}` })));
  const chips = h('div', { class: 'ac-motivos' });
  const zona = h('div');
  const aviso = crearAviso({ obtener: () => [['Motivo de la baja', filtro]], limpiar: () => { filtro = ''; guardarV('bajas.motivo', ''); pintaChips(); pintaTabla(); } });
  const pintaChips = () => clear(chips, resumen.map(([m, n]) => h('button', { type: 'button', class: 'ac-motivo ac-motivo-btn' + (filtro === m ? ' activo' : ''), style: `--c:${colorMotivo(m)}`, title: filtro === m ? 'Quitar filtro' : 'Ver solo este motivo',
    onclick: () => { filtro = filtro === m ? '' : m; guardarV('bajas.motivo', filtro); pintaChips(); pintaTabla(); } }, `${m} `, h('strong', {}, String(n)))));
  const pintaTabla = () => {
    aviso.actualizar();
    const filas = bajas.filter((b) => !filtro || (b.motivo || 'Sin motivo') === filtro).sort((a, b) => (b.fecha_baja || '').localeCompare(a.fecha_baja || ''));
    clear(zona, tabla([
      { t: 'ID', v: (b) => (b.alumno?.num ? String(Math.round(b.alumno.num)) : h('span', { class: 'muted' }, '—')) },
      { t: 'Alumno', v: (b) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${colorMotivo(b.motivo)}` }), b.alumno ? h('strong', {}, nombreAlumno(b.alumno)) : h('span', { class: 'muted' }, 'Sin alumno enlazado')) },
      { t: 'Nivel', v: (b) => b.alumno?.nivel || '' }, { t: 'Alta', v: (b) => fmtFecha(b.fecha_alta) }, { t: 'Baja', v: (b) => fmtFecha(b.fecha_baja) },
      { t: 'Permanencia', v: (b) => permanencia(b.fecha_alta, b.fecha_baja) }, { t: 'Motivo', s: (b) => b.motivo || '', v: (b) => (editor ? h('span', { onclick: (e) => e.stopPropagation() }, selMotivo(itemsMotivo, b, { onGuardado: recargar })) : pillMotivo(b.motivo)) }, { t: 'Comentarios', s: (b) => b.comentarios || '', v: (b) => (editor ? editarComentario(b) : b.comentarios || '') },
    ], filas, { vacio: 'No hay bajas registradas.', clase: 'ac-tabla-bajas', onClick: (b) => { const a = alumnos.find((x) => x.id === b.alumno_id); if (a) abrirFicha(a, ctx, recargar); } }));
  };
  pintaChips(); pintaTabla();
  clear(view,
    cabecera('Bajas', `${bajas.length} bajas registradas`, editor ? h('span', { class: 'ac-fila' }, puedeListas ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirMotivos({ recargar }) }, '⚙ Motivos') : null, h('button', { class: 'btn primary small', type: 'button', onclick: () => abrir({ alumnos, ls, itemsMotivo, puedeListas, recargar }) }, '+ Registrar baja')) : null),
    sinEnlazar ? h('div', { class: 'banner warn' }, `${sinEnlazar} baja${sinEnlazar === 1 ? '' : 's'} sin alumno enlazado: no aparecen en la ficha de ningún alumno.`) : null,
    resumen.length ? h('div', { class: 'card ac-motivos-card' }, barra, chips) : null, aviso, zona);
  // llegada desde la ficha de un alumno («Dar de baja…»)
  let pre = null; try { pre = sessionStorage.getItem('ac.baja.alumno'); sessionStorage.removeItem('ac.baja.alumno'); } catch { /* */ }
  if (pre && editor) abrir({ alumnos, ls, itemsMotivo, puedeListas, recargar, alumnoId: pre });
}

function abrir({ alumnos, ls, itemsMotivo, puedeListas, recargar, alumnoId }) {
  const d = drawer({ titulo: 'Registrar baja', ancho: 540 });
  const b = buscadorAlumno(alumnos, { valorId: alumnoId, soloActivos: true }); const f = fecha(hoyISO()); const NUEVO = '＋ Crear motivo nuevo…'; const items = itemsMotivo.slice();
  const lista = puedeListas ? [...items, { valor: NUEVO, color: null }] : items.slice();
  const m = selColor(lista, '', { vacio: 'Elige un motivo…', label: 'Motivo' });
  const nuevoNom = h('input', { type: 'text', placeholder: 'Nombre del motivo nuevo' }); const nuevoCol = h('input', { type: 'color', value: PALETA_LISTAS[items.length % PALETA_LISTAS.length], 'aria-label': 'Color del motivo' });
  const crear = h('div', { class: 'ac-fila ac-nuevo-motivo', hidden: true }, nuevoCol, nuevoNom, h('button', { class: 'btn small', type: 'button', onclick: async () => {
    const v = nuevoNom.value.trim(); if (!v) return;
    if (items.some((x) => normalizar(x.valor) === normalizar(v))) { toast('Ya existe ese motivo.', 'error'); return; }
    try {
      const fila = await api.ins('ac_listas', { lista: 'motivo_baja', valor: v, color: nuevoCol.value, orden: items.length + 1 });
      const it = { id: fila.id, valor: v, color: nuevoCol.value }; items.push(it); lista.splice(puedeListas ? lista.length - 1 : lista.length, 0, it); usarColoresLista(items);
      const o = h('option', { value: v }, v); m.insertBefore(o, puedeListas ? m.lastChild : null); m.value = v; m.dispatchEvent(new Event('repintar'));
      nuevoNom.value = ''; crear.hidden = true; toast('Motivo creado');
    } catch (ex) { toast(ex.message, 'error'); }
  } }, 'Crear'));
  m.addEventListener('change', () => { if (m.value === NUEVO) { m.value = ''; m.dispatchEvent(new Event('repintar')); crear.hidden = false; nuevoNom.focus(); } }); const c = area('', { rows: 3 });
  d.cuerpo.append(h('div', { class: 'form-section' }, campo('Alumno', b, { full: true, req: true }), campo('Fecha de baja', f), campo('Motivo', h('div', {}, m, crear)), campo('Comentarios', c, { full: true })),
    h('div', { class: 'small muted' }, 'Pasa al alumno a estado «baja», pregunta si se le quita del horario (sus grupos) y desactiva su inscripción del curso.'));
  d.pie.append(h('span'), guardarBoton('Registrar baja', async () => {
    const a = b.getAlumno(); if (!a) { toast('Elige un alumno de la lista.', 'error'); return; }
    if (!await confirmar({ titulo: 'Confirmar baja', texto: `${nombreAlumno(a)} dejará de figurar como inscrito.`, ok: 'Dar de baja', peligro: true })) return;
    try {
      await api.ins('ac_bajas', { alumno_id: a.id, fecha_alta: a.fecha_entrada, fecha_baja: f.value || hoyISO(), motivo: m.value || null, comentarios: c.value.trim() || null });
      await api.upd('ac_alumnos', a.id, { estado: 'baja', fecha_baja: f.value || hoyISO() });
      const { supabase } = await import('../db.js');
      await supabase.from('ac_inscripciones').update({ activa: false }).eq('alumno_id', a.id).eq('activa', true);
      api.invalidar(); toast('Baja registrada'); d.cerrar();
      await ofrecerQuitarDelHorario(a, f.value || hoyISO()); // pregunta si se quita también del horario
      recargar();
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  }));
}

// ⚙ Motivos: crear, renombrar (se actualiza en las bajas que lo usan), cambiar color, ordenar y quitar
function abrirMotivos({ recargar }) {
  let hecho = false;
  const d = drawer({ titulo: 'Motivos de baja', ancho: 560, onCerrar: () => { if (hecho) recargar(); } });
  const cont = h('div');
  d.cuerpo.append(h('p', { class: 'muted small' }, 'Estos motivos salen en los desplegables de Bajas y de la ficha del alumno. Cambia el color, el nombre o el orden; si renombras un motivo, se actualiza en todas las bajas que lo usan.'), cont);
  d.pie.append(h('span'), h('button', { class: 'btn primary', type: 'button', onclick: d.cerrar }, 'Listo'));
  const err = (ex) => toast(ex.message, 'error');
  async function pintar() {
    const [lc, bajas] = await Promise.all([api.listasColor(), api.bajas()]);
    const items = lc.motivo_baja || []; usarColoresLista(items);
    const usos = new Map(); for (const x of bajas) usos.set(x.motivo, (usos.get(x.motivo) || 0) + 1);
    const filas = items.map((it, i) => {
      const n = usos.get(it.valor) || 0;
      const color = h('input', { type: 'color', value: it.color || '#6b7280', 'aria-label': `Color de ${it.valor}`, onchange: async (e) => { try { await api.upd('ac_listas', it.id, { color: e.target.value }); hecho = true; } catch (ex) { err(ex); } } });
      const nombre = h('input', { type: 'text', value: it.valor, 'aria-label': `Nombre: ${it.valor}`, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = it.valor; e.target.blur(); } },
        onblur: async (e) => {
          const nuevo = e.target.value.trim();
          if (!nuevo || nuevo === it.valor) { e.target.value = it.valor; return; }
          if (items.some((x) => x !== it && normalizar(x.valor) === normalizar(nuevo))) { toast('Ya existe ese motivo.', 'error'); e.target.value = it.valor; return; }
          try { await api.upd('ac_listas', it.id, { valor: nuevo }); const { supabase } = await import('../db.js'); await supabase.from('ac_bajas').update({ motivo: nuevo }).eq('motivo', it.valor); api.invalidar(); hecho = true; toast('Renombrado'); pintar(); } catch (ex) { err(ex); e.target.value = it.valor; }
        } });
      const mover = (dir) => async () => {
        try { const ids = items.map((x) => x.id); [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]]; for (let k = 0; k < ids.length; k++) if (items.find((x) => x.id === ids[k]).orden !== k + 1) await api.upd('ac_listas', ids[k], { orden: k + 1 }); hecho = true; pintar(); } catch (ex) { err(ex); }
      };
      const borrar = async () => {
        if (!await confirmar({ titulo: 'Quitar motivo', texto: n ? `«${it.valor}» lo usan ${n} baja(s). Seguirán mostrándolo, pero ya no saldrá en el desplegable.` : `«${it.valor}»`, ok: 'Quitar', peligro: true })) return;
        try { await api.del('ac_listas', it.id); hecho = true; pintar(); } catch (ex) { err(ex); }
      };
      return h('div', { class: 'lista-ed-fila' }, color, nombre, h('span', { class: 'usos' }, n ? `${n} baja${n === 1 ? '' : 's'}` : 'sin uso'),
        h('span', {}, h('button', { class: 'btn ghost small', type: 'button', disabled: i === 0, 'aria-label': 'Subir', onclick: mover(-1) }, '↑'), h('button', { class: 'btn ghost small', type: 'button', disabled: i === items.length - 1, 'aria-label': 'Bajar', onclick: mover(1) }, '↓')),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Quitar ${it.valor}`, onclick: borrar }, '🗑'));
    });
    const nuevoColor = h('input', { type: 'color', value: PALETA_LISTAS[items.length % PALETA_LISTAS.length], 'aria-label': 'Color del nuevo motivo' });
    const nuevoNombre = h('input', { type: 'text', placeholder: 'Nuevo motivo de baja' });
    const anadir = async () => {
      const v = nuevoNombre.value.trim(); if (!v) return;
      if (items.some((x) => normalizar(x.valor) === normalizar(v))) { toast('Ya existe ese motivo.', 'error'); return; }
      try { await api.ins('ac_listas', { lista: 'motivo_baja', valor: v, color: nuevoColor.value, orden: items.length + 1 }); hecho = true; pintar(); } catch (ex) { err(ex); }
    };
    nuevoNombre.setAttribute('enterkeyhint', 'done'); nuevoNombre.addEventListener('keydown', (e) => { if (e.key === 'Enter') anadir(); });
    clear(cont, h('div', { class: 'lista-ed' }, filas, h('div', { class: 'lista-ed-nueva' }, nuevoColor, nuevoNombre, h('button', { class: 'btn small', type: 'button', onclick: anadir }, 'Añadir'))));
  }
  pintar();
}
