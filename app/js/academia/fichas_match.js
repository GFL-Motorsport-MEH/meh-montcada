// Relaciona los archivos de la carpeta «Fichas de Inscripcion» con los alumnos, sin abrirlos: por el número (ID) con el que empieza el nombre
// del archivo y, si no cuadra, por el nombre. Ejemplos de nombres: «1 - ALBA BUENO FOZ - 2017.pdf», «136_ERIC-MESA-PALMA_2019_2.pdf»,
// «284 - JORDI RAMOS … - 2013 _ 285 - ELSA RAMOS … - 2015.pdf» (un archivo para dos hermanos).
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const tokens = (s) => norm(s).split(/[^a-z0-9ñ]+/).filter((t) => t.length > 2 && !/^\d+$/.test(t) && !['parte', 'pdf', 'ficha', 'inscripcion'].includes(t));

// { ids: [números que empiezan el nombre], palabras: [palabras del nombre] }
export function leerNombreFicha(nombreArchivo) {
  const base = String(nombreArchivo || '').replace(/\.[A-Za-z0-9]{2,5}$/, '');
  const ids = [];
  const m = base.match(/^\s*(\d{1,4})\s*[-_]/);
  if (m) ids.push(Number(m[1]));
  for (const x of base.matchAll(/[_]\s*(\d{1,4})\s*[-_]\s*[A-Za-zÀ-ÿ]/g)) { const n = Number(x[1]); if (!ids.includes(n)) ids.push(n); } // segundo hermano en el mismo archivo
  return { ids, palabras: tokens(base) };
}

// ¿cuadra el nombre del archivo con el alumno? (por defecto dos palabras en común, o todas si el nombre es corto; con el número ya coincidente basta una, por si el nombre está escrito distinto)
export function puntuarNombre(palabras, alumno, minimo = 2) {
  const suyas = new Set(tokens(`${alumno.nombre || ''} ${alumno.apellidos || ''}`));
  if (!palabras.length || !suyas.size) return 0;
  const comunes = palabras.filter((p) => suyas.has(p)).length;
  return comunes >= Math.min(minimo, palabras.length) ? comunes : 0;
}

// alumnos: [{ id, num, nombre, apellidos }]. Devuelve [{ alumno_id, revisar, nota }] (una por alumno relacionado; vacío = sin relacionar).
export function relacionarFicha(nombreArchivo, alumnos) {
  const { ids, palabras } = leerNombreFicha(nombreArchivo);
  const porNum = new Map(alumnos.filter((a) => a.num != null).map((a) => [Number(a.num), a]));
  const out = [];
  for (const id of ids) {
    const a = porNum.get(id);
    if (!a) continue;
    // el número coincide: basta que el nombre comparta una palabra (los apellidos a veces se escriben distinto); con dos números en el archivo se exige para saber cuál es cuál
    if (puntuarNombre(palabras, a, 1)) out.push({ alumno_id: a.id, revisar: false, nota: null });
  }
  if (out.length) return out;
  // el número no existe o no cuadra con el nombre: se busca por nombre; si hay un único candidato claro, se relaciona pero se marca para revisar
  let mejor = null; let empate = false;
  for (const a of alumnos) {
    const p = puntuarNombre(palabras, a);
    if (!p) continue;
    if (!mejor || p > mejor.p) { mejor = { a, p }; empate = false; } else if (p === mejor.p) empate = true;
  }
  if (mejor && !empate) return [{ alumno_id: mejor.a.id, revisar: true, nota: ids.length ? `El número del archivo (${ids[0]}) no cuadra con el alumno: relacionada por el nombre.` : 'Relacionada por el nombre (el archivo no empieza por el número).' }];
  return [];
}

// «2026-27» o «2026.27» → «2026-27» (para casar la carpeta con el curso)
export const claveCurso = (n) => { const m = String(n || '').match(/(\d{4})\D+(\d{2})/); return m ? `${m[1]}-${m[2]}` : ''; };
