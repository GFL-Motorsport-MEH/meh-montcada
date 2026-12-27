// Relacionar los archivos de una carpeta de OneDrive con alumnos por el NOMBRE del archivo («Martina Diaz.pdf», «IAN LUQUE MARTOS.pdf»,
// «Martí Bueno 2.pdf»). Lo usa el botón «🔄 Refrescar carpeta» de los sitios con carpeta enlazada.
import { leerNombreFicha, claveCurso } from './fichas_match.js';

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const partes = (s) => norm(s).split(/[^a-z0-9ñ]+/).filter(Boolean);
// palabras del alumno (también los apellidos compuestos juntos: «El Mezouary» → «elmezouary»)
function palabrasAlumno(a) {
  const ap = partes(a.apellidos);
  const out = new Set([...partes(a.nombre), ...ap]);
  for (let i = 0; i + 1 < ap.length; i++) out.add(ap[i] + ap[i + 1]);
  return out;
}

// alumno al que corresponde el archivo entre los candidatos, o null si no hay ninguno claro (o hay empate).
// Exige que el nombre de pila coincida y al menos dos palabras en común (o todas si el archivo solo tiene una).
export function casarPorNombre(nombreArchivo, candidatos) {
  const { palabras } = leerNombreFicha(nombreArchivo);
  if (!palabras.length) return null;
  let mejor = null; let empate = false;
  for (const a of candidatos) {
    const pila = new Set(partes(a.nombre));
    if (!palabras.some((p) => pila.has(p))) continue;
    const suyas = palabrasAlumno(a);
    const p = palabras.filter((x) => suyas.has(x)).length;
    if (p < Math.min(2, palabras.length)) continue;
    if (!mejor || p > mejor.p) { mejor = { a, p }; empate = false; } else if (p === mejor.p && mejor.a.id !== a.id) empate = true;
  }
  return mejor && !empate ? mejor.a : null;
}

// archivos de la subcarpeta del curso («2026-27») si la hay; si la carpeta no está separada por cursos, todos
export function archivosDelCurso(archivos, cursoNombre) {
  const k = claveCurso(cursoNombre);
  const porCurso = archivos.filter((a) => String(a.ruta || '').split('/').some((s) => claveCurso(s)));
  if (!porCurso.length) return { delCurso: archivos, otros: [] };
  const delCurso = archivos.filter((a) => String(a.ruta || '').split('/').some((s) => claveCurso(s) === k));
  return { delCurso, otros: archivos.filter((a) => !delCurso.includes(a)) };
}
// «Martí Bueno 2.pdf» va detrás de «Martí Bueno.pdf» (la versión sin número es la principal)
export const ordenArchivos = (a, b) => /\s\d+\.\w+$/.test(a.nombre) - /\s\d+\.\w+$/.test(b.nombre) || a.nombre.localeCompare(b.nombre, 'es');

// Lee la carpeta enlazada (clave de ac_enlaces_carpeta) y enlaza cada archivo con su fila (autorización, recogida…) si aún no tiene documento.
// filas: [{ fila, alumno }]; guardar(fila, 'od:<id>') la actualiza. Devuelve el resumen para enseñarlo.
export async function refrescarCarpeta({ clave, cursoNombre, filas, tieneDoc, guardar, alumnosTodos = [] }) {
  const od = await import('../onedrive.js');
  const { archivos } = await od.listarCarpetaEnlace((await import('./api.js')).claveCarpeta(clave));
  const { delCurso, otros } = archivosDelCurso(archivos.filter((a) => !/^~\$/.test(a.nombre)), cursoNombre);
  const ids = new Set(archivos.map((a) => 'od:' + a.id));
  const candidatos = filas.map((x) => x.alumno).filter(Boolean);
  const porAlumno = new Map(); const sinFila = []; const usados = new Set();
  for (const a of [...delCurso].sort(ordenArchivos)) {
    const al = casarPorNombre(a.nombre, candidatos);
    if (al) { (porAlumno.get(al.id) || porAlumno.set(al.id, []).get(al.id)).push(a); continue; }
    const otro = alumnosTodos.length ? casarPorNombre(a.nombre, alumnosTodos) : null;
    sinFila.push({ archivo: a, alumno: otro });
  }
  const enlazados = []; const yaTenian = []; const rotos = [];
  for (const x of filas) {
    const doc = tieneDoc(x.fila);
    if (doc && String(doc).startsWith('od:') && !ids.has(doc)) rotos.push(x); // el archivo enlazado ya no está en la carpeta
    if (doc) { if (porAlumno.has(x.alumno?.id)) yaTenian.push(x); continue; }
    const fs = porAlumno.get(x.alumno?.id);
    if (!fs?.length || usados.has(x.alumno.id)) continue;
    await guardar(x.fila, 'od:' + fs[0].id, fs[0]);
    usados.add(x.alumno.id);
    enlazados.push({ ...x, archivo: fs[0], extra: fs.length - 1 });
  }
  const sinArchivo = filas.filter((x) => !tieneDoc(x.fila) && !usados.has(x.alumno?.id));
  return { total: archivos.length, delCurso: delCurso.length, otros: otros.length, enlazados, yaTenian, sinArchivo, sinFila, rotos };
}

// resumen del refresco en un aviso (qué se ha enlazado, qué falta y qué archivos no se han podido relacionar)
export async function avisoRefresco(r, { titulo, queFila = 'ficha', nombre }) {
  const { h, confirmar } = await import('../ui.js');
  const lista = (t, items, fmt) => (items.length ? h('div', {}, h('p', { class: 'small', style: 'margin:8px 0 2px' }, h('strong', {}, `${t} (${items.length})`)), h('ul', { class: 'small lista-viejos' }, items.slice(0, 60).map((x) => h('li', {}, fmt(x))))) : null);
  await confirmar({ titulo, ok: 'Cerrar', texto: h('div', {},
    h('p', {}, `Carpeta leída: ${r.total} archivos${r.otros ? ` (${r.delCurso} de este curso; los ${r.otros} de otros cursos no se usan)` : ''}.`),
    r.enlazados.length ? null : h('p', { class: 'muted small' }, 'No había archivos nuevos que enlazar.'),
    lista('Enlazados ahora', r.enlazados, (x) => `${nombre(x)} ← ${x.archivo.nombre}${x.extra ? ` (hay ${x.extra} archivo${x.extra > 1 ? 's' : ''} más suyo${x.extra > 1 ? 's' : ''}: se ha enlazado el principal)` : ''}`),
    lista(`Archivos que no casan con ninguna ${queFila}`, r.sinFila, (x) => `${x.archivo.nombre}${x.alumno ? ` → parece de ${x.alumno.nombre} ${x.alumno.apellidos}, que no tiene ${queFila} creada` : ' (no se reconoce el alumno por el nombre)'}`),
    lista(`Sin archivo en la carpeta`, r.sinArchivo, (x) => nombre(x)),
    lista('El archivo enlazado ya no está en la carpeta', r.rotos, (x) => nombre(x)),
    h('p', { class: 'muted small' }, 'Se relaciona por el nombre del archivo («Nombre Apellido.pdf»). No se toca nada en OneDrive; lo que ya tenía documento no se cambia.')) });
}
