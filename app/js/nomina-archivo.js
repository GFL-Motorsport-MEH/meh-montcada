// Dónde se guarda cada nómina separada: carpeta de la profesora en OneDrive (…/1. Trabajadores/<persona>/Nominas/<curso>/) y su espacio en el software.
// Lógica sin pantalla (se prueba con node test/test_nomina_archivo.mjs).
import { mejorNombre, normalizar } from './escaner-parse.js';

const MES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// curso escolar de una fecha ISO: sep-ago → «2026-27»
export function cursoDeFecha(fecha) {
  const y = Number(String(fecha).slice(0, 4)), m = Number(String(fecha).slice(5, 7));
  if (!y || !m) return null;
  const ini = m >= 9 ? y : y - 1;
  return `${ini}-${String((ini + 1) % 100).padStart(2, '0')}`;
}
// «Mar Franco Morales - 04 Diciembre - 2026.pdf»: el número es el orden del mes en el curso (01 Septiembre … 12 Agosto), el año el de la fecha
export function nombreNomina(trabajador, fecha) {
  const y = String(fecha).slice(0, 4), m = Number(String(fecha).slice(5, 7));
  if (!trabajador || !y || !m) return null;
  const orden = String(((m - 9 + 12) % 12) + 1).padStart(2, '0');
  const limpio = trabajador.replace(/\s+/g, ' ').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return { titulo: `${limpio} - ${orden} ${MES_NOMBRE[m - 1]} - ${y}`, periodo: `${MES_NOMBRE[m - 1]} - ${y}`, archivo: `${limpio} - ${orden} ${MES_NOMBRE[m - 1]} - ${y}.pdf` };
}
// la carpeta o el perfil que mejor encaja con el nombre de la nómina (o null: se elige a mano)
export function elegirPersona(nombre, lista, campo = 'nombre') {
  if (!nombre || !lista?.length) return null;
  const r = mejorNombre(nombre, lista.map((x) => ({ nombre: x[campo] })));
  if (r) return lista.find((x) => normalizar(x[campo]) === normalizar(r.nombre)) || null;
  // nombres cortos (todas las palabras de menos de 5 letras, p. ej. «Aroa Egea»): vale si están TODAS en el nombre de la nómina (mínimo dos palabras)
  const pal = new Set(normalizar(nombre).replace(/[^a-z0-9ñ]+/g, ' ').split(' ').filter(Boolean));
  let mejor = null;
  for (const x of lista) {
    const tk = normalizar(x[campo]).replace(/[^a-z0-9ñ]+/g, ' ').split(' ').filter((t) => t.length >= 2);
    if (tk.length >= 2 && tk.every((t) => pal.has(t)) && (!mejor || tk.length > mejor.n)) mejor = { x, n: tk.length };
  }
  return mejor?.x || null;
}
