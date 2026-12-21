// Cálculos de ALUMNOS · Business (sin DOM; probado en test/test_business.mjs).
import { corrige, tieneCorrecta } from '../academia/formrender.js';
export const AREAS = [['uoe', 'Gramática y vocabulario', 20], ['read', 'Comprensión lectora', 8], ['listen', 'Comprensión auditiva', 8], ['writing', 'Expresión escrita', 20], ['speaking', 'Expresión oral', 20]];
export const MOMENTOS = [['inicial', 'Inicial'], ['t1', '1.er trimestre'], ['t2', '2.º trimestre'], ['final', 'Final de curso']];
// El curso va de «inicio» a «fin». Anual: inicial, trimestres (seguidos si dura varios cursos) y final (= último trimestre).
// Periodo concreto: solo inicial y final.
export const finDe = (b) => b.fin || `${cursoDe(b.inicio) + 1}-06-20`;
export const aniosDe = (b) => (b.tipo === 'periodo' ? 1 : Math.max(1, cursoDe(finDe(b)) - cursoDe(b.inicio) + 1));
const NUM = { t1: 1, t2: 2, final: 3 };
export const momentosDe = (anios, tipo = 'anual') => {
  if (tipo === 'periodo') return [{ anio: 1, momento: 'inicial', titulo: 'Inicial', corto: 'Inicial' }, { anio: 1, momento: 'final', titulo: 'Final', corto: 'Final' }];
  return Array.from({ length: anios }, (_, i) => MOMENTOS.filter(([m]) => i === 0 || m !== 'inicial').map(([m]) => {
    const n = i * 3 + NUM[m], ultimo = m === 'final' && i === anios - 1;
    return { anio: i + 1, momento: m, titulo: m === 'inicial' ? 'Inicial' : ultimo ? `Trimestre ${n} · Final` : `Trimestre ${n}`, corto: m === 'inicial' ? 'Inicial' : ultimo ? 'Final' : `T${n}` };
  })).flat();
};
// hasta qué día cuenta la asistencia en el informe de un momento: 31-dic, 31-mar o el fin del curso
export function corteDe(b, m) {
  if (m.momento === 'inicial') return b.inicio;
  const y = cursoDe(b.inicio) + m.anio - 1;
  const d = m.momento === 't1' ? `${y}-12-31` : m.momento === 't2' ? `${y + 1}-03-31` : finDe(b);
  return d < finDe(b) ? d : finDe(b);
}

const hay = (v) => v !== null && v !== undefined && v !== '';
export const media = (v) => (v.length && v.every(hay) ? v.reduce((s, x) => s + Number(x), 0) / v.length : null);
export function porcentajes(intento) {
  const r = {};
  for (const [k, , max] of AREAS) r[k] = hay(intento?.puntos?.[k]) ? Math.round((100 * Number(intento.puntos[k])) / max) : null;
  r.global = media(AREAS.map(([k]) => r[k]));
  if (r.global !== null) r.global = Math.round(r.global);
  return r;
}
export const banda = (x) => (!hay(x) ? '' : x < 40 ? 'B1' : x < 60 ? 'B1+' : x < 75 ? 'B2 en desarrollo' : 'B2 consolidado');
// Objetivo al final de los 2 años: 75 % (B2 consolidado) o, si ya se parte de ahí, inicial + 10 (máx. 95). Hito del año 1: la mitad del camino.
export function objetivos(inicial) {
  const r = {};
  for (const [k] of AREAS) {
    const x = inicial?.[k];
    const meta = hay(x) ? Math.min(95, Math.max(75, x + 10)) : 75;
    r[k] = { meta, hito: hay(x) ? Math.round(x + (meta - x) / 2) : null };
  }
  const m = media(AREAS.map(([k]) => r[k].meta)); const h = media(AREAS.map(([k]) => r[k].hito));
  r.global = { meta: Math.round(m), hito: h === null ? null : Math.round(h) };
  return r;
}
// último resultado disponible de cada área, siguiendo el orden de los momentos
export function actual(intentos, momentos) {
  const r = {};
  const orden = momentos.map((m) => intentos.find((i) => i.anio === m.anio && i.momento === m.momento)).filter(Boolean).map(porcentajes);
  for (const k of [...AREAS.map((a) => a[0]), 'global']) r[k] = orden.map((p) => p[k]).filter(hay).pop() ?? null;
  return r;
}

export const cursoDe = (iso) => { const [a, m] = iso.split('-').map(Number); return m >= 9 ? a : a - 1; };
export function resumenAsistencia(sesiones, b, hasta, hoy) {
  const tope = hasta || finDe(b);
  const lista = sesiones.filter((s) => s.fecha >= b.inicio && s.fecha <= tope).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const cuenta = (campo) => {
    const reg = lista.filter((s) => s[campo] === true || s[campo] === false);
    const si = reg.filter((s) => s[campo]).length;
    return { registradas: reg.length, asistidas: si, faltas: reg.length - si, pct: reg.length ? (100 * si) / reg.length : null };
  };
  const max = (min) => b.sesiones_anio - Math.ceil((b.sesiones_anio * min) / 100);
  return { lista, crm: cuenta('crm'), firmas: cuenta('firmada'),
    sinRegistro: lista.filter((s) => s.fecha < hoy && s.crm === null).length,
    descuadres: lista.filter((s) => s.crm !== null && s.firmada !== null && s.crm !== s.firmada).length,
    maxFaltasFundae: max(b.min_fundae), maxFaltasEmpresa: max(b.min_empresa) };
}
// fechas de clase entre dos días según los días de la semana del grupo (1 = lunes), sin festivos ni camps del calendario
export function fechasDeClase(desde, hasta, dias, marcas) {
  const fuera = new Set(marcas.filter((m) => ['festivo', 'camp'].includes(String(m.tipo).toLowerCase())).map((m) => m.fecha));
  const r = [];
  for (let d = new Date(desde + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (dias.includes(d.getUTCDay()) && !fuera.has(iso)) r.push(iso);
  }
  return r;
}
// reporte de asistencia del CRM (filas de Excel): solo las del alumno (numero_referencia)
export function leerCRM(filas, numero) {
  const cab = (filas[0] || []).map((x) => String(x || '').trim().toLowerCase());
  const [iN, iF, iA] = ['numero_referencia', 'fecha_asistencia', 'asistencia'].map((c) => cab.indexOf(c));
  if (iN < 0 || iF < 0 || iA < 0) throw new Error('No parece el reporte de asistencia del CRM (faltan columnas).');
  const r = new Map();
  for (const f of filas.slice(1)) {
    if (Number(f[iN]) !== Number(numero)) continue;
    let fecha = null;
    if (f[iF] instanceof Date) fecha = new Date(f[iF].getTime() + 43200000).toISOString().slice(0, 10);
    else { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(f[iF] || '').trim()); if (m) fecha = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    const t = String(f[iA] || '').trim().toLowerCase();
    if (fecha && t) r.set(fecha, !t.startsWith('no'));
  }
  return [...r].map(([fecha, asiste]) => ({ fecha, asiste }));
}

// --- respuestas de los formularios «Business Reports» ---
export const redaccionDe = (datos) => datos?.writing || '';
export const enunciadoWriting = (campos) => (campos || []).find((c) => c.id === 'writing')?.ayuda || '';
// Use of English y Reading se corrigen solos; si se añaden o quitan preguntas, la nota se ajusta al máximo del área.
export function notasDeRespuesta(campos, datos) {
  const t = { uoe: [0, 0], read: [0, 0] };
  let seccion = 'uoe';
  for (const c of campos || []) {
    if (c.tipo === 'seccion') { seccion = /read/i.test(c.etiqueta || '') ? 'read' : 'uoe'; continue; }
    if (!tieneCorrecta(c)) continue;
    const a = t[c.area || seccion];
    if (!a) continue;
    a[0] += corrige(c, datos?.[c.id]); a[1] += typeof c.puntos === 'number' ? c.puntos : 1;
  }
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v[1]).map(([k, [ok, max]]) => [k, Math.round((ok / max) * AREAS.find((x) => x[0] === k)[2])]));
}
