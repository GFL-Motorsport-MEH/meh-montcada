// Control > FactCheck: cruza ingresos según control de alumnos (Ingresos), según facturas (Facturación del CRM Franquicia)
// y según el banco (cobros de la conciliación o valores puestos a mano), por mes o por trimestre.
import { h, clear, ajustarAncho, cargando, toast, fmtEUR2, num, MESES, capitalizar, descargarCSV } from '../ui.js';
import * as db from '../db.js';
import { registrarSeccion } from './control.js';
import { fechaEnMes } from '../gastos-ops.js';
import { ingresosMetodoDePagos } from './ingresos.js';
import { aNumero } from '../facturacion.js';

// método -> [valor en ingresos_metodo, valor en facturación, campo manual del banco]
const n2 = (v) => fmtEUR2(v).replace(/\s?€/, '');
const AUTO_BANCO = { Domiciliaciones: 'domiciliacion', 'TPV / tarjeta': 'tpv', Transferencias: 'transferencia' };   // el efectivo es caja: se escribe a mano
const METODOS = [
  ['Domiciliaciones', 'DOMICILIACION', 'Domiciliacion bancaria', 'banco_domiciliacion'],
  ['TPV / tarjeta', 'TPV / TARJETA', 'Tarjeta', 'banco_tpv'],
  ['Transferencias', 'TRANSFERENCIA', 'Transferencia', 'banco_transferencia'],
  ['Efectivo', 'EFECTIVO', 'Efectivo', 'banco_efectivo'],
];

// Datos del FactCheck del curso actual (también los usa Control > Gestoría para su hoja)
export async function cargarFactcheck(ctx) {
  const { state } = ctx;
  const curso = ctx.cursoActual();
  const periodos = MESES.map((m) => ({ mes: m, periodo: fechaEnMes(curso, m).slice(0, 7) }));
  const pers = periodos.map((p) => p.periodo).sort();
  const desde = `${pers[0]}-01`;
  const [ay, am] = pers.at(-1).split('-').map(Number);
  const hasta = `${pers.at(-1)}-${String(new Date(ay, am, 0).getDate()).padStart(2, '0')}`;
  // facturación y banco llegan ya sumados por mes (no se descargan las líneas)
  const [ingresos, metodosIng, manual, factTot, bancoTot, bancoMet] = await Promise.all([ctx.ingresosPagos(curso.id, curso.nombre), ingresosMetodoDePagos(curso.id).then((r) => r || db.getIngresosMetodo(curso.id)),   // lo cobrado en Pagos por método; si el curso no tiene Pagos, lo guardado
     db.getFactcheckManual(),
    db.getFactcheckFacturacion(desde, hasta), db.getFactcheckBanco(desde, hasta), db.getFactcheckBancoMetodo(desde, hasta)]);
  const ingCentro = ctx.ingresosDelCentro(ingresos);
  const valManual = (periodo, campo) => manual.find((x) => x.periodo === periodo && x.campo === campo)?.valor;

  // datos automáticos por mes natural (YYYY-MM)
  function calcular() {
    const d = new Map(periodos.map((p) => [p.periodo, { ing: 0, fact: 0, bancoAuto: 0, m: Object.fromEntries(METODOS.map(([k]) => [k, { ing: 0, fact: 0, banco: 0 }])) }]));
    for (const p of periodos) {
      const x = d.get(p.periodo);
      x.ing = ingCentro.filter((r) => (r.mes || '').toLowerCase() === p.mes && !/welcome/i.test(r.tipo || '')).reduce((s, r) => s + num(r.cantidad), 0);
      for (const [k, im] of METODOS) x.m[k].ing = ctx.ingresosDelCentro(metodosIng).filter((r) => (r.mes || '').toLowerCase() === p.mes && r.metodo === im).reduce((s, r) => s + num(r.importe), 0);
    }
    for (const l of ctx.ingresosDelCentro(factTot)) {   // la facturación del CRM Franquicia es solo de Montcada, igual que los ingresos
      const x = d.get(l.periodo); if (!x) continue;
      x.fact += num(l.total);
      const met = METODOS.find((m) => m[2] === l.metodo_pago); if (met) x.m[met[0]].fact += num(l.total);
    }
    for (const b of bancoTot) {
      const x = d.get(b.periodo); if (!x) continue;
      if (state.centroId && (b.centro_id || ctx.centroPrincipal()?.id) !== state.centroId) continue;
      x.bancoAuto += num(b.total);
    }
    for (const b of bancoMet) {
      const x = d.get(b.periodo); if (!x) continue;
      if (state.centroId && (b.centro_id || ctx.centroPrincipal()?.id) !== state.centroId) continue;
      const k = Object.keys(AUTO_BANCO).find((n) => AUTO_BANCO[n] === b.metodo); if (k) x.m[k].banco += num(b.total);
    }
    return d;
  }
  return { curso, periodos, manual, valManual, calcular };
}

// Filas para el Excel de la gestoría: una por mes ('mes') o una por trimestre ('trimestre', suma de sus meses del curso).
// Devuelve null si ninguno de los meses pedidos está en el curso actual.
export function filasFactcheck(F, pers, modo) {
  const d = F.calcular();
  const dentro = pers.filter((p) => d.has(p));
  if (!dentro.length) return null;
  const bancoTotal = (per) => F.valManual(per, 'banco_total') ?? d.get(per).bancoAuto;
  const grupos = modo === 'mes' ? dentro.map((p) => [`${capitalizar(F.periodos.find((x) => x.periodo === p).mes)} ${p.slice(0, 4)}`, [p]])
    : [...dentro.reduce((m, p) => { const t = `${Math.ceil(Number(p.slice(5)) / 3)}T ${p.slice(0, 4)}`; m.set(t, [...(m.get(t) || []), p]); return m; }, new Map())];
  const suma = (ps, fn) => r2(ps.reduce((s, p) => s + num(fn(p)), 0));
  const cab = [modo === 'mes' ? 'Mes' : 'Trimestre', 'Ingresos - Control alumnos', 'Ingresos - Facturación', 'Ingresos - Banco', 'Fact. − alumnos', 'Banco − fact.',
    ...METODOS.flatMap(([nom]) => [`${nom} - Alumnos`, `${nom} - Facturación`, `${nom} - ${nom === 'Efectivo' ? 'Caja' : 'Banco'}`])];
  const filas = grupos.map(([label, ps]) => {
    const ing = suma(ps, (p) => d.get(p).ing), fact = suma(ps, (p) => d.get(p).fact), banco = suma(ps, bancoTotal);
    return [label, ing, fact, banco, r2(fact - ing), r2(banco - fact),
      ...METODOS.flatMap(([k, , , campo]) => [suma(ps, (p) => d.get(p).m[k].ing), suma(ps, (p) => d.get(p).m[k].fact), suma(ps, (p) => F.valManual(p, campo) ?? d.get(p).m[k].banco)])];
  });
  return { cab, filas, fuera: pers.filter((p) => !d.has(p)) };
}
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

async function renderFactcheck(cont, ctx) {
  clear(cont, cargando());
  const F = await cargarFactcheck(ctx);
  const { curso, periodos, manual, valManual, calcular } = F;

  let modo = 'mes';
  const tabla = h('div');
  const nota = h('p', { class: 'muted small' });

  function celdaManual(periodo, campo, auto) {
    const v = valManual(periodo, campo);
    const input = h('input', { type: 'text', class: 'cell', inputmode: 'decimal', placeholder: auto ? fmtEUR2(auto).replace(/\s?€/, '') : '', value: v == null ? '' : String(v).replace('.', ','), 'aria-label': `${campo} ${periodo}` });
    input.setAttribute('enterkeyhint', 'done'); input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    input.addEventListener('blur', async () => {
      const t = input.value.trim();
      const nuevo = t === '' ? null : aNumero(t);
      if (t !== '' && (nuevo === null || Number.isNaN(nuevo))) { input.classList.add('invalid'); toast('Importe no válido', 'error'); return; }
      input.classList.remove('invalid');
      if ((nuevo ?? null) === (v ?? null)) return;
      try {
        const r = await db.guardarFactcheckManual(periodo, campo, nuevo);
        const i = manual.findIndex((x) => x.periodo === periodo && x.campo === campo);
        if (i >= 0) manual[i] = r; else manual.push(r);
        pintar();
      } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    return h('td', { class: 'cell-td manual' }, input);
  }

  function pintar() {
    const d = calcular();
    // filas: por mes (editable) o por trimestre (sumas)
    let filas;
    const bancoTotal = (per, x) => valManual(per, 'banco_total') ?? x.bancoAuto;
    if (modo === 'mes') {
      filas = periodos.map((p) => ({ label: `${capitalizar(p.mes)} ${p.periodo.slice(0, 4)}`, pers: [p.periodo] }));
    } else {
      const grupos = new Map();
      for (const p of periodos) {
        const t = `${Math.ceil(Number(p.periodo.slice(5)) / 3)}T ${p.periodo.slice(0, 4)}`;
        if (!grupos.has(t)) grupos.set(t, []);
        grupos.get(t).push(p.periodo);
      }
      filas = [...grupos.entries()].map(([t, pers]) => ({ label: t, pers }));
    }
    const sumar = (pers, fn) => pers.reduce((s, per) => s + num(fn(per, d.get(per))), 0);
    // diferencia a − b; si falta uno de los dos datos (0) no se compara
    const dif = (a, b) => (Math.abs(a) < 0.005 || Math.abs(b) < 0.005 ? h('td', { class: 'num muted' }, '—')
      : h('td', { class: `num dif ${Math.abs(a - b) >= 0.01 ? 'neg' : 'okdif'}` }, Math.abs(a - b) < 0.005 ? '✓' : n2(a - b)));
    // sin el símbolo € (va en la nota) para que las 18 columnas quepan en pantalla
    const eurTd = (v, cls = '') => h('td', { class: `num ${cls}` }, Math.abs(v) < 0.005 ? '—' : n2(v));
    const cuerpo = filas.map((f) => {
      const ing = sumar(f.pers, (p, x) => x.ing), fact = sumar(f.pers, (p, x) => x.fact), banco = sumar(f.pers, (p, x) => bancoTotal(p, x));
      const editable = modo === 'mes';
      const per = f.pers[0];
      return h('tr', {}, h('th', { scope: 'row', class: 'sticky-col' }, f.label),
        eurTd(ing), eurTd(fact),
        editable ? celdaManual(per, 'banco_total', d.get(per).bancoAuto) : eurTd(banco),
        dif(fact, ing), dif(banco, fact),
        METODOS.flatMap(([k, , , campo]) => [eurTd(sumar(f.pers, (p, x) => x.m[k].ing), 'grupo-ini'), eurTd(sumar(f.pers, (p, x) => x.m[k].fact)),
          editable ? celdaManual(per, campo, d.get(per).m[k].banco) : eurTd(sumar(f.pers, (p, x) => valManual(p, campo) ?? x.m[k].banco))]));
    });
    const tot = (fn) => periodos.reduce((s, p) => s + num(fn(p.periodo, d.get(p.periodo))), 0);
    const tIng = tot((p, x) => x.ing), tFact = tot((p, x) => x.fact), tBanco = tot((p, x) => bancoTotal(p, x));
    clear(tabla, h('div', { class: 'table-wrap' }, ajustarAncho(h('table', { class: 'data balance tabla-factcheck' },
      h('thead', {},
        h('tr', {}, h('th', { class: 'sticky-col', rowspan: 2 }, modo === 'mes' ? 'Mes' : 'Trimestre'), h('th', { colspan: 5, class: 'grupo' }, 'Ingresos totales (€)'),
          METODOS.map(([k]) => h('th', { colspan: 3, class: 'grupo grupo-ini' }, k))),
        h('tr', {}, ['Control alumnos', 'Facturación', 'Banco', 'Fact. − alumnos', 'Banco − fact.'].map((t) => h('th', { class: 'num' }, t)),
          METODOS.flatMap(([nom]) => [h('th', { class: 'num grupo-ini' }, 'Alumnos'), h('th', { class: 'num' }, 'Facturación'), h('th', { class: 'num' }, nom === 'Efectivo' ? 'Caja' : 'Banco')]))),
      h('tbody', {}, cuerpo),
      h('tfoot', {}, h('tr', { class: 'total' }, h('th', { scope: 'row', class: 'sticky-col' }, 'Total curso'), eurTd(tIng), eurTd(tFact), eurTd(tBanco), dif(tFact, tIng), dif(tBanco, tFact),
        METODOS.flatMap(([k, , , campo]) => [eurTd(tot((p, x) => x.m[k].ing), 'grupo-ini'), eurTd(tot((p, x) => x.m[k].fact)), eurTd(tot((p, x) => valManual(p, campo) ?? x.m[k].banco))])))))));
    nota.textContent = 'Control alumnos = cuadrícula de Ingresos (sin Welcome pack) y cobros por modalidad. Facturación = líneas del CRM Franquicia por fecha de pago (columna Cantidad). '
      + 'Banco = cobros importados en Conciliación bancaria; en vista mensual puedes escribir el importe a mano (sustituye al automático, que se ve en gris) y el desglose por método.';
    return { tIng, tFact, tBanco };
  }

  const seg = h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Agrupar FactCheck' });
  const pintarSeg = () => clear(seg, [['mes', 'Por mes'], ['trimestre', 'Por trimestre']].map(([id, t]) => h('button', { class: 'seg-btn', role: 'tab', 'aria-selected': String(modo === id), onclick: () => { modo = id; pintarSeg(); pintar(); } }, t)));
  pintarSeg();
  function exportar() {
    const filas = [...tabla.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => (c.querySelector('input') ? c.querySelector('input').value : c.textContent)));
    descargarCSV(`factcheck_${curso.nombre}.csv`, filas);
  }
  clear(cont,
    h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, `FactCheck · ${curso.nombre}`), h('div', { class: 'count' }, 'Comprueba que cuadran ingresos, facturación y banco.')),
      h('div', { class: 'section-actions' }, seg, h('button', { class: 'btn', onclick: exportar }, 'Exportar CSV'))),
    tabla, nota);
  pintar();
}

registrarSeccion('factcheck', renderFactcheck);
