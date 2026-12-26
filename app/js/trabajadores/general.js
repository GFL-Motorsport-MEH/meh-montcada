// TEACHERS · Mi portal de dirección: vista general de todo el equipo (del centro elegido arriba, o de todos) y del cómputo global de la empresa.
// Solo para quien ve «todo» en Contrato y horario. Cada dato aparece solo si el rol tiene su permiso (contratos, bolsa de horas, documentos).
import { h, hoyISO, fmtFecha } from '../ui.js';
import * as api from './api.js';
import * as ac from '../academia/api.js';
import { tabla, cabecera, nombreCentro } from '../academia/kit.js';
import { NOM_CONTRATO, fmtHoras, claseSaldo, saldos, vigente, diasHasta, nombreUsuario, horasHorario, horasFichaje } from './util.js';

const finDeMes = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const nombreMes = (ym) => new Date(ym + '-15').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
const kpi = (t, v, sub, cls = '') => h('div', { class: 'card tr-card' }, h('h3', {}, t), h('div', { class: `tr-saldo ${cls}` }, v), sub ? h('div', { class: 'small muted' }, sub) : null);

export async function datosGeneral(ctx) {
  const hoy = hoyISO(); const mes = hoy.slice(0, 7);
  const verC = ctx.ve('tr_contrato'); const verH = ctx.ve('tr_horas'); const verD = ctx.ve('ac_portal');
  const eq = await api.usuarios().catch(() => []);
  const personas = eq.filter((u) => u.activo !== false).sort((a, b) => nombreUsuario(a).localeCompare(nombreUsuario(b), 'es'));
  const ids = new Set(personas.map((u) => u.id));
  const [contratos, movs, docs, fich, avisos, horarios] = await Promise.all([
    verC ? api.contratos() : [], verH ? api.horas() : [], verD ? api.portalDocs().catch(() => []) : [],
    api.fichajes(`${mes}-01`, finDeMes(mes)).catch(() => []), api.avisosHorario().catch(() => []),
    Promise.all(personas.map((u) => api.horarioDe(u.id).catch(() => []))),
  ]);
  const por = (l) => l.filter((x) => ids.has(x.profile_id));
  const sal = saldos(por(movs));
  const filas = personas.map((u, i) => {
    const cs = contratos.filter((c) => c.profile_id === u.id);
    const vig = vigente(cs, hoy);
    const hh = horasHorario(horarios[i]);
    const fi = fich.filter((f) => f.profile_id === u.id);
    const extra = fi.filter((f) => f.tipo !== 'horario').reduce((s, f) => s + horasFichaje(f), 0);
    const borradores = cs.filter((c) => c.pendiente_validar).length;
    const alertas = [];
    if (verC && !vig && !borradores) alertas.push('Sin contrato');
    if (borradores) alertas.push('Contrato por validar');
    if (vig?.fecha_fin && diasHasta(vig.fecha_fin, hoy) <= 60) alertas.push(`Contrato termina ${fmtFecha(vig.fecha_fin)}`);
    if (vig?.horas_semana != null && hh.contrato > 0 && Math.abs(hh.contrato - Number(vig.horas_semana)) > 0.01) alertas.push('Horas ≠ horario');
    const av = avisos.filter((a) => a.profile_id === u.id && !a.resuelto).length;
    if (av) alertas.push(`${av} aviso${av > 1 ? 's' : ''} de horario`);
    return { u, vig, hHorario: hh.contrato, tieneHorario: horarios[i].length > 0, extra, saldo: sal.get(u.id) || 0, ndocs: docs.filter((d) => d.profile_id === u.id).length, alertas };
  });
  return { hoy, mes, filas, verC, verH, verD, avisosAbiertos: por(avisos).filter((a) => !a.resuelto).length };
}

export async function renderGeneral(ctx) {
  const d = await datosGeneral(ctx);
  const cs = ac.centrosLista(); const centroDe = (u) => cs.find((c) => c.id === u.centro_id);
  const f = d.filas; const conHorario = f.filter((x) => x.tieneHorario);
  const horasHorario_ = f.reduce((s, x) => s + x.hHorario, 0);
  const horasContrato = f.reduce((s, x) => s + Number(x.vig?.horas_semana || 0), 0);
  const extra = f.reduce((s, x) => s + x.extra, 0);
  const bolsa = f.reduce((s, x) => s + x.saldo, 0);
  const nAlertas = f.reduce((s, x) => s + x.alertas.length, 0);
  const porCentro = new Map(); const porTipo = new Map();
  for (const x of f) {
    const c = centroDe(x.u); const k = c ? nombreCentro(c) : 'Todos los centros'; porCentro.set(k, (porCentro.get(k) || 0) + 1);
    if (x.vig) porTipo.set(NOM_CONTRATO[x.vig.tipo] || x.vig.tipo, (porTipo.get(NOM_CONTRATO[x.vig.tipo] || x.vig.tipo) || 0) + 1);
  }
  const lista = (m) => [...m].map(([k, n]) => `${k}: ${n}`).join(' · ') || '—';
  const donde = ac.centroActual() ? nombreCentro(cs.find((c) => c.id === ac.centroActual())) : 'Todos los centros';

  const kpis = h('div', { class: 'tr-grid', 'data-t': 'kpis' },
    kpi('Equipo', String(f.length), `${donde} · ${lista(porCentro)}`),
    ...(d.verC ? [kpi('Horas de contrato / semana', fmtHoras(horasContrato), `Horario de Academia: ${fmtHoras(horasHorario_)} · ${lista(porTipo)}`)] : []),
    kpi(`Horas extra · ${nombreMes(d.mes)}`, fmtHoras(extra), '1to1 y sustituciones fichadas este mes'),
    ...(d.verH ? [kpi('Bolsa de horas global', fmtHoras(bolsa, true), 'Suma del saldo de todo el equipo', claseSaldo(bolsa))] : []),
    kpi('Alertas', String(nAlertas), nAlertas ? 'Revisa la tabla de abajo' : 'Todo en orden', nAlertas ? 'tr-neg' : ''));

  const cols = [
    { t: 'Persona', s: (x) => nombreUsuario(x.u), v: (x) => h('strong', {}, nombreUsuario(x.u)) },
    { t: 'Centro', s: (x) => nombreCentro(centroDe(x.u)), v: (x) => (centroDe(x.u) ? nombreCentro(centroDe(x.u)) : 'Todos') },
    ...(d.verC ? [
      { t: 'Contrato en vigor', s: (x) => (x.vig ? NOM_CONTRATO[x.vig.tipo] : ''), v: (x) => (x.vig ? `${NOM_CONTRATO[x.vig.tipo]} · ${x.vig.jornada === 'completa' ? 'completa' : 'parcial'}` : '') },
      { t: 'Horas contrato', num: true, s: (x) => Number(x.vig?.horas_semana || 0), v: (x) => (x.vig?.horas_semana == null ? '' : fmtHoras(x.vig.horas_semana)) },
      { t: 'Horario Academia', num: true, s: (x) => x.hHorario, v: (x) => (x.tieneHorario ? fmtHoras(x.hHorario) : '') },
    ] : []),
    { t: `Extras ${nombreMes(d.mes).split(' ')[0]}`, num: true, s: (x) => x.extra, v: (x) => fmtHoras(x.extra) },
    ...(d.verH ? [{ t: 'Bolsa de horas', num: true, s: (x) => x.saldo, v: (x) => h('strong', { class: claseSaldo(x.saldo) }, fmtHoras(x.saldo, true)) }] : []),
    ...(d.verD ? [{ t: 'Documentos', num: true, s: (x) => x.ndocs, v: (x) => String(x.ndocs) }] : []),
    { t: 'Alertas', s: (x) => x.alertas.length, v: (x) => (x.alertas.length ? h('span', {}, x.alertas.map((a) => h('span', { class: 'pill warn', style: 'margin-right:4px' }, a))) : h('span', { class: 'pill ok' }, 'OK')) },
  ];
  return h('div', { style: 'display:flex; flex-direction:column; gap:12px', 'data-t': 'general' },
    cabecera('Equipo de la empresa', `${donde}. Cambia de centro arriba para ver solo uno. Los datos se editan en Contrato y horario, Fichar, Bolsa de horas y Documentos.`),
    kpis, h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Todo el equipo'), tabla(cols, f, { vacio: 'No hay trabajadores.' })));
}
