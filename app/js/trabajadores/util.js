// Funciones sencillas del módulo Trabajadores (fechas, horas, contrato vigente…).
import { h } from '../ui.js';
import { DIAS } from '../academia/kit.js';

export const TIPOS_CONTRATO = [['indefinido', 'Indefinido'], ['temporal', 'Temporal'], ['fijo_discontinuo', 'Fijo discontinuo'], ['practicas', 'Prácticas'], ['obra', 'Obra o servicio'], ['autonomo', 'Autónomo/a'], ['otro', 'Otro']];
export const NOM_CONTRATO = Object.fromEntries(TIPOS_CONTRATO);
export const TIPOS_HORAS = [['extra', 'Horas de más (a favor)'], ['compensacion', 'Horas devueltas / disfrutadas'], ['ajuste', 'Ajuste'], ['saldo_inicial', 'Saldo inicial']];
export const NOM_HORAS = Object.fromEntries(TIPOS_HORAS);
export const JORNADAS = [['completa', 'Completa'], ['parcial', 'Parcial']];
export const hhmm = (t) => (t || '').slice(0, 5);
export const nombreDia = (d) => DIAS[d] || '';

// «+3,5 h», «−2 h», «0 h»
export function fmtHoras(n, conSigno = false) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  const t = Math.abs(v).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  return `${v < 0 ? '−' : conSigno && v > 0 ? '+' : ''}${t} h`;
}
export const claseSaldo = (n) => (n > 0.004 ? 'tr-pos' : n < -0.004 ? 'tr-neg' : '');

const minutos = (t) => { const [a, b] = hhmm(t).split(':').map(Number); return a * 60 + (b || 0); };
export const horasFranja = (f) => (minutos(f.hora_fin) - minutos(f.hora_inicio)) / 60;
export const sumaHoras = (franjas) => franjas.reduce((s, f) => s + horasFranja(f), 0);

// contrato en vigor en una fecha (el de inicio más reciente que ya haya empezado y no haya terminado)
export function vigente(lista, fecha) {
  return lista.filter((c) => !c.pendiente_validar && c.fecha_inicio <= fecha && (!c.fecha_fin || c.fecha_fin >= fecha)).sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))[0] || null;
}
export const diasHasta = (iso, hoy) => Math.round((new Date(iso) - new Date(hoy)) / 86400000);

// saldo de la bolsa de horas por trabajador
export function saldos(movs) {
  const m = new Map();
  for (const x of movs) m.set(x.profile_id, Math.round(((m.get(x.profile_id) || 0) + Number(x.horas)) * 100) / 100);
  return m;
}

// horario semanal en una tabla de 7 columnas (lunes a domingo); solo pinta los días que tienen franjas (siempre L–V)
export function semana(franjas) {
  const dias = [1, 2, 3, 4, 5, ...[6, 7].filter((d) => franjas.some((f) => f.dia === d))];
  return h('div', { class: 'tr-semana', style: `grid-template-columns:repeat(${dias.length},minmax(0,1fr))` }, dias.map((d) => h('div', { class: 'tr-dia' },
    h('div', { class: 'tr-dia-t' }, nombreDia(d)),
    franjas.filter((f) => f.dia === d).sort((a, b) => hhmm(a.hora_inicio).localeCompare(hhmm(b.hora_inicio))).map((f) => h('div', { class: 'tr-franja', title: f.concepto || '' },
      h('strong', {}, `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}`), f.concepto ? h('span', { class: 'muted' }, ' ' + f.concepto) : null)),
    franjas.some((f) => f.dia === d) ? null : h('div', { class: 'muted tr-libre' }, '—'))));
}

// trabajadores que puede ver este usuario: todos los activos si tiene alcance «todo» en algún permiso de Trabajadores, si no solo él mismo
export async function personasVisibles(ctx, api, claves) {
  const yo = ctx.state.perfil;
  if (!claves.some((k) => ctx.ve(k))) return [yo];
  const eq = await api.usuarios().catch(() => []);
  const l = eq.filter((u) => u.activo !== false);
  if (!l.some((u) => u.id === yo.id)) l.push(yo);
  return l.sort((a, b) => (a.nombre || a.email || '').localeCompare(b.nombre || b.email || '', 'es'));
}
export const nombreUsuario = (u) => u?.nombre || u?.email || '—';

// ---- horario de Academia (tr_horario_de): horas como en Horarios › Por profesora ----
// clases a la media hora (como el Excel); fuera del centro (extraescolares en colegios, empresas) ×1,5;
// contrato = todo menos los 1to1 (la reunión sí entra); los 1to1 se pagan aparte como horas extra
const media = (t) => Math.round(minutos(t) / 30) * 30;
export const NOM_TIPO_HORARIO = { clase: 'Clase', reunion: 'Reunión', coordinacion: 'Coordinación', marketing: 'Marketing', otro: 'Otro trabajo', uno_a_uno: '1to1' };
export function horasHorario(filas) {
  const r = { contrato: 0, uno: 0, fuera: 0, dias: {} };
  for (const f of filas) {
    const hh = f.tipo === 'clase' ? (media(f.hora_fin) - media(f.hora_inicio)) / 60 : horasFranja(f);
    if (f.tipo === 'uno_a_uno') { r.uno += hh; continue; }
    r.contrato += f.fuera ? hh * 1.5 : hh; if (f.fuera) r.fuera += hh;
    r.dias[f.dia] = (r.dias[f.dia] || 0) + hh;
  }
  return r;
}
// filas del horario de Academia con la forma de las franjas (para semana())
export const comoFranjas = (filas) => filas.map((f) => ({ dia: f.dia, hora_inicio: f.hora_inicio, hora_fin: f.hora_fin, concepto: `${f.tipo === 'clase' ? '' : (NOM_TIPO_HORARIO[f.tipo] || '') + ' · '}${f.concepto || ''}${f.fuera ? ' (fuera ×1,5)' : ''}`.replace(/ · $/, '') }));
export const NOM_FICHAJE = { horario: 'Horario', uno_a_uno: '1to1', sustitucion: 'Sustitución' };
export const horasFichaje = (f) => horasFranja(f);

// ---- fechas y horas (hora local del navegador; la academia está en España) ----
export const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const isoDia = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay() || 7; // 1 = lunes … 7 = domingo
export const lunesDe = (iso) => sumarDias(iso, 1 - isoDia(iso));
export const finDeMes = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
export const nombreMes = (ym) => new Date(ym + '-15').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
export const mesSuma = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 15)); return d.toISOString().slice(0, 7); };
export const horaDe = (ts) => (ts ? new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '');
export const horaSeg = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const durTxt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; };
export const esGestor = (ctx) => ['admin', 'direccion', 'coordinacion'].includes(ctx.rol());
export const eur = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }));

// Horas enteras que cuentan de un día (igual que tr_horas_enteras en la base de datos): tramos del horario sin 1to1,
// con las clases a la media hora, y solo las horas completas dentro de cada tramo.
export function horasEnterasDia(filas, dia) {
  const tr = filas.filter((f) => f.dia === dia && f.tipo !== 'uno_a_uno').map((f) => [Math.round(minutos(f.hora_inicio) / 30) * 30, Math.round(minutos(f.hora_fin) / 30) * 30]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const m = [];
  for (const [a, b] of tr) { const u = m[m.length - 1]; if (u && a <= u[1]) u[1] = Math.max(u[1], b); else m.push([a, b]); }
  const out = [];
  for (const [a, b] of m) for (let g = Math.ceil(a / 60); g <= Math.floor(b / 60) - 1; g++) out.push(g);
  return out;
}
// tramos de horas enteras seguidas: [15,16,17] -> «15:00–18:00»
export const tramosTxt = (horas) => { const o = []; for (const g of horas) { const u = o[o.length - 1]; if (u && u[1] === g) u[1] = g + 1; else o.push([g, g + 1]); } return o.map(([a, b]) => `${String(a).padStart(2, '0')}:00–${String(b).padStart(2, '0')}:00`).join(' · '); };
export const cuentaFichaje = (f) => f.tipo === 'horario';

// ---- sueldo estimado del mes (todo lo que entra se enseña al lado, nada oculto) ----
// persona con tarifa por hora: (horas de contrato a la semana × 52/12 + horas extra del mes) × tarifa · con sueldo fijo: el fijo (+ extras × tarifa general)
export function estimarSueldo({ pago, tarifas, semanal, extras }) {
  const modo = pago?.modo || 'hora';
  const bh = pago?.bruto_hora ?? tarifas?.bruto_hora ?? null; const nh = pago?.neto_hora ?? tarifas?.neto_hora ?? null;
  const mensuales = Math.round(semanal * 52 / 12 * 100) / 100;
  const horas = modo === 'hora' ? mensuales + extras : extras;
  const prod = (t) => (t == null ? null : Math.round(horas * Number(t) * 100) / 100);
  const bruto = modo === 'fijo' ? (pago?.fijo_bruto == null ? null : Number(pago.fijo_bruto) + (prod(tarifas?.bruto_hora) || 0)) : prod(bh);
  const neto = modo === 'fijo' ? (pago?.fijo_neto == null ? null : Number(pago.fijo_neto) + (prod(tarifas?.neto_hora) || 0)) : prod(nh);
  const formula = modo === 'fijo' ? `Sueldo fijo${extras ? ` + ${fmtHoras(extras)} extra × tarifa general` : ''}` : `(${fmtHoras(semanal)} a la semana × 52/12 = ${fmtHoras(mensuales)}) + ${fmtHoras(extras)} extra = ${fmtHoras(horas)} × tarifa por hora`;
  return { bruto, neto, horas, modo, formula, configurado: bruto != null || neto != null };
}

// Regla de Gustavo (28-dic): las horas de contrato son siempre las del horario (Academia › Horarios, o el horario fijo).
// Solo si la persona no tiene horario se usa lo apuntado en el contrato.
export const horasDeContrato = (vig, hh) => (hh && hh.contrato > 0 ? hh.contrato : Number(vig?.horas_semana || 0));
