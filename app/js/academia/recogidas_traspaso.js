// Recogidas y salidas de menores: crear la carpeta del alumno en OneDrive al darlo de alta, y traspasar autorizaciones a otro curso
// (se copian la fila, los días, la hora y los documentos ya enlazados; las personas autorizadas son del alumno y no dependen del curso).
import { h, clear, toast, confirmar } from '../ui.js';
import * as api from './api.js';
import { drawer, sel, nombreAlumno, guardarBoton } from './kit.js';
import { esRecogida } from './recogidas_util.js';

// crea (o encuentra) la carpeta del alumno; nunca bloquea el guardado
export async function crearCarpetaAlumno(tabla, fila, { aviso = true } = {}) {
  if (!fila?.id || !fila.activa) return null;
  if (tabla === 'ac_recogidas' && !esRecogida(fila)) return null; // extraescolares de colegios donde no recogemos: sin carpeta
  try {
    const od = await import('../onedrive.js');
    const r = await od.carpetaAlumno(tabla, fila.id);
    if (aviso && r?.nombre) toast(r.nueva ? `Carpeta creada en OneDrive: ${r.nombre}` : `Carpeta en OneDrive: ${r.nombre}`);
    return r;
  } catch (ex) { if (aviso) toast('No se ha podido crear la carpeta en OneDrive: ' + ex.message, 'error'); return null; }
}

const TABLAS = {
  ac_recogidas: { nombre: 'recogidas', lista: (c) => api.recogidas(c), clave: (r) => `${r.alumno_id}|${r.servicio}`, quita: ['id', 'curso_id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'alumno'] },
  ac_autorizaciones_salida: { nombre: 'autorizaciones de salida', lista: (c) => api.autorizacionesSalida(c), clave: (r) => r.alumno_id, quita: ['id', 'curso_id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'alumno'] },
};

// cursos ordenados y el siguiente al actual (destino por defecto)
function cursosDestino(ctx, origen) {
  const cursos = (ctx.state?.cursos || []).slice().sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)));
  const i = cursos.findIndex((c) => c.id === origen.id);
  return { otros: cursos.filter((c) => c.id !== origen.id), siguiente: cursos[i + 1] || cursos.find((c) => c.id !== origen.id) };
}

// filas: las que se ofrecen (todas marcadas). Para una sola ficha, pasar [r].
export function abrirTraspaso({ tabla, filas, curso, ctx, recargar }) {
  const T = TABLAS[tabla];
  const { otros, siguiente } = cursosDestino(ctx, curso);
  if (!otros.length) { toast('No hay otro curso al que traspasar.', 'error'); return; }
  const d = drawer({ titulo: `Traspasar ${T.nombre} a otro curso`, ancho: 560 });
  const destino = sel(otros.map((c) => [c.id, c.nombre]), siguiente?.id);
  const carpetas = h('input', { type: 'checkbox', checked: true });
  const lista = h('div', { class: 'ac-traspaso' });
  const marcas = new Map();
  const resumen = h('div', { class: 'small muted' });
  const ordenadas = filas.slice().sort((a, b) => nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno), 'es'));
  async function pintar() {
    const ya = new Set((await T.lista(destino.value)).filter((x) => x.activa).map(T.clave));
    marcas.clear();
    clear(lista, ordenadas.map((r) => {
      const esta = ya.has(T.clave(r));
      const cb = h('input', { type: 'checkbox', checked: !esta, disabled: esta });
      if (!esta) marcas.set(r.id, cb);
      const extra = tabla === 'ac_recogidas' ? `${r.servicio === 'extraescolar' ? 'Extraescolar' : 'Tarde'}${r.centro ? ' · ' + r.centro : ''}` : (r.tipo === 'sola' ? 'Sale solo' : r.persona || '');
      return h('label', { class: 'check', style: 'display:flex;gap:6px;padding:3px 0' }, cb, h('span', {}, nombreAlumno(r.alumno)), h('span', { class: 'muted small' }, extra), esta ? h('span', { class: 'pill' }, 'Ya está en ese curso') : null);
    }));
    resumen.textContent = `${marcas.size} de ${ordenadas.length} se pueden traspasar.`;
  }
  destino.addEventListener('change', pintar);
  const todos = (v) => marcas.forEach((cb) => { cb.checked = v; });
  d.cuerpo.append(h('div', { class: 'form-section' },
    h('p', { class: 'small muted full' }, 'Se copia cada autorización al curso elegido con los mismos días, hora y documentos ya enlazados (la de este curso no se toca). Las personas autorizadas a recoger son del alumno y valen para todos los cursos. Revisa después si alguna hay que volver a firmar.'),
    h('label', { class: 'full' }, 'Curso de destino ', destino),
    h('label', { class: 'check full' }, carpetas, ' Crear la carpeta de cada alumno en OneDrive del nuevo curso'),
    h('div', { class: 'ac-fila full' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => todos(true) }, 'Marcar todos'), h('button', { class: 'btn small ghost', type: 'button', onclick: () => todos(false) }, 'Ninguno'), resumen),
    h('div', { class: 'full' }, lista)));
  const ok = guardarBoton('Traspasar', async () => {
    const elegidas = ordenadas.filter((r) => marcas.get(r.id)?.checked);
    if (!elegidas.length) { toast('No hay ninguna marcada.', 'error'); return; }
    const dest = otros.find((c) => c.id === destino.value);
    if (!(await confirmar({ titulo: 'Traspasar autorizaciones', texto: `Se copiarán ${elegidas.length} ${T.nombre} de ${curso.nombre} a ${dest.nombre}.`, ok: 'Traspasar' }))) return;
    let hechas = 0; const nuevas = []; const errores = [];
    for (const r of elegidas) {
      const fila = { ...r }; T.quita.forEach((k) => delete fila[k]);
      fila.curso_id = dest.id; fila.activa = true;
      fila.observaciones = [r.observaciones, `Traspasada desde ${curso.nombre}`].filter(Boolean).join(' · ');
      try { nuevas.push(await api.ins(tabla, fila)); hechas++; } catch (ex) { errores.push(`${nombreAlumno(r.alumno)}: ${ex.message}`); }
    }
    if (carpetas.checked) { ok.textContent = 'Creando carpetas…'; for (const n of nuevas) await crearCarpetaAlumno(tabla, n, { aviso: false }); }
    toast(`${hechas} traspasadas a ${dest.nombre}${errores.length ? ` · ${errores.length} con error` : ''}`, errores.length ? 'error' : 'ok');
    if (errores.length) console.warn(errores);
    d.cerrar(); recargar?.();
  });
  d.pie.append(ok);
  pintar();
}

export const botonTraspaso = (opts) => h('button', { class: 'btn', type: 'button', title: 'Copiar autorizaciones a otro curso (por ejemplo, al curso que viene)', onclick: () => abrirTraspaso(opts()) }, '⇄ Traspasar a otro curso');
