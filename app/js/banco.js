// Extractos bancarios y conciliación con los gastos (Mod_Conciliacion_Bancaria del Excel), sin DOM.
import { num, normalizar } from './ui.js';
import { aFechaISO, aNumero } from './facturacion.js';

const COLS = {
  fecha: /^(f\.?\s*contable|f\.?\s*operativa|fecha( (de )?operaci[oó]n| contable)?|date)$/,
  fecha_valor: /valor/,
  concepto: /^(concepto|descripci[oó]n|description|movimiento)/,
  concepto2: /beneficiario|ordenante|observaci|m[aá]s datos|detalle|referencia/,
  importe: /^(importe|cantidad|amount)/,
  debe: /^(debe|cargo|cargos)$/,
  haber: /^(haber|abono|abonos)$/,
  saldo: /saldo|balance/,
};

// filas: array de arrays (la hoja tal cual). Devuelve { banco, movimientos, cabecera (texto de las filas de arriba), errores }
export function parsearExtracto(filas) {
  let fc = -1, map = null;
  for (let i = 0; i < Math.min(filas.length, 40); i++) {
    const cab = (filas[i] || []).map((c) => normalizar(String(c ?? '')).trim().replace(/\s+/g, ' '));
    const idx = (re, excl) => cab.findIndex((c, j) => c && re.test(c) && !(excl || []).includes(j));
    const f = idx(COLS.fecha);
    const imp = idx(COLS.importe), debe = idx(COLS.debe), haber = idx(COLS.haber);
    if (f >= 0 && (imp >= 0 || (debe >= 0 && haber >= 0))) {
      fc = i;
      map = { fecha: f, fecha_valor: idx(COLS.fecha_valor, [f]), concepto: idx(COLS.concepto), concepto2: idx(COLS.concepto2), importe: imp, debe, haber, saldo: idx(COLS.saldo) };
      break;
    }
  }
  if (fc < 0) return { banco: null, movimientos: [], cabecera: '', errores: ['No encuentro la fila de cabeceras (fecha e importe).'] };
  const cabTxt = normalizar(String((filas[fc] || []).join(' ')));
  const banco = /f\.? ?contable/.test(cabTxt) ? 'BBVA' : /f\.? ?operativa/.test(cabTxt) ? 'SABADELL' : null;
  const cabecera = filas.slice(0, fc).map((f) => (f || []).filter((v) => v !== null && v !== '').join(' ')).join(' \n ');
  const movimientos = [], errores = [];
  for (let i = fc + 1; i < filas.length; i++) {
    const f = filas[i] || [];
    if (f.every((v) => v === null || v === undefined || String(v).trim() === '')) continue;
    const fecha = aFechaISO(f[map.fecha]);
    let importe = map.importe >= 0 ? aNumero(f[map.importe]) : (aNumero(f[map.haber]) || 0) - (aNumero(f[map.debe]) || 0);
    if (!fecha || importe === null || Number.isNaN(importe)) {
      if (fecha || importe) errores.push(`Fila ${i + 1}: ${!fecha ? 'fecha' : 'importe'} no reconocido`);
      continue;
    }
    const concepto = [map.concepto >= 0 ? f[map.concepto] : null, map.concepto2 >= 0 ? f[map.concepto2] : null]
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '').map((v) => String(v).trim()).join(' - ');
    movimientos.push({ fecha, fecha_valor: map.fecha_valor >= 0 ? aFechaISO(f[map.fecha_valor]) : null, concepto: concepto || null,
      importe: Math.round(importe * 100) / 100, saldo: map.saldo >= 0 ? aNumero(f[map.saldo]) : null });
  }
  return { banco, movimientos, cabecera, errores };
}

// Clave para no duplicar al reimportar: fecha|importe|concepto|nº de repetición dentro del archivo
export function ponerClaves(movs) {
  const vistos = new Map();
  return movs.map((m) => {
    const base = `${m.fecha}|${m.importe.toFixed(2)}|${normalizar(m.concepto || '').replace(/\s+/g, ' ').trim()}`;
    const n = (vistos.get(base) || 0) + 1; vistos.set(base, n);
    return { ...m, clave: `${base}|${n}` };
  });
}

const soloDigitos = (s) => String(s || '').replace(/[^0-9A-Z]/gi, '').toUpperCase();
// Busca a qué cuenta pertenece el archivo: IBAN o referencia de la cuenta que aparezca en las filas de arriba (o en el nombre)
export function cuentaDeArchivo(texto, cuentas) {
  const t = soloDigitos(texto);
  return cuentas.find((c) => {
    const iban = soloDigitos(c.iban);
    const ref = soloDigitos(c.referencia);
    return (iban && (t.includes(iban) || t.includes(iban.slice(4)) || (iban.length > 10 && t.includes(iban.slice(-10))))) || (ref && ref.length >= 4 && t.includes(ref));
  }) || null;
}

const dias = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000);
const fechaGasto = (g) => g.fecha_pago || g.fecha_factura;
// Distancia en días entre el movimiento y el gasto: la menor entre su fecha de pago y su fecha de factura (a veces la de pago es la del periodo contable)
const distFecha = (g, fecha) => Math.min(...[g.fecha_pago, g.fecha_factura].filter(Boolean).map((f) => dias(f, fecha)), Infinity);

// ---------- enlaces movimiento <-> gasto (tabla movimiento_gastos) ----------
// Un gasto puede estar pagado con varios movimientos y un movimiento puede pagar varios gastos: cada enlace guarda el importe
// (siempre positivo) que ese movimiento cubre de ese gasto. Los abonos son gastos con importe negativo y se enlazan con el
// movimiento positivo de la devolución.
const r2 = (n) => Math.round(n * 100) / 100;
export const asignadoGasto = (g, enlaces) => r2(enlaces.filter((e) => e.gasto_id === g.id).reduce((s, e) => s + num(e.importe), 0));
export const asignadoMov = (m, enlaces) => r2(enlaces.filter((e) => e.movimiento_id === m.id).reduce((s, e) => s + num(e.importe), 0));
export const restanteGasto = (g, enlaces) => r2(Math.abs(num(g.cantidad)) - asignadoGasto(g, enlaces) - num(g.efectivo_parcial));
export const restanteMov = (m, enlaces) => r2(Math.abs(num(m.importe)) - asignadoMov(m, enlaces));
export const esAbono = (g) => num(g.cantidad) < 0;
export const esDevolucion = (m) => /devoluc/.test(normalizar(m.concepto || ''));
// Clave del concepto de un movimiento sin números ni palabras genéricas («COMPRA TARJ. 5540… AMAZON…» -> «amazon luxembourg»)
const GENERICAS = new Set(['compra', 'tarj', 'tarjeta', 'transferencia', 'transf', 'adeudo', 'recibo', 'factura', 'cuota', 'pago', 'servicio', 'servicios', 'cliente', 'clientes']);
const LUGARES = new Set(['murcia', 'montcada', 'alcantarilla', 'barcelona', 'madrid', 'espana', 'catalunya', 'cataluna', 'valencia', 'palmar', 'reixac', 'sabadell']);
export function claveConcepto(concepto) {
  const t = normalizar(concepto || '').split(/[^a-z0-9ñ]+/).filter((x) => x.length >= 3 && !/\d/.test(x) && !GENERICAS.has(x));
  return t.slice(0, 3).join(' ');
}
// Aprende, de lo ya enlazado a mano o automáticamente, qué empresa corresponde a cada tipo de concepto del banco
// (p. ej. «AGUA VEOLIA…» = «Hidrogea Agua Murcia»). Devuelve Map(claveConcepto -> Set(empresa normalizada)).
export function aprenderAlias(enlaces, movimientos, gastos) {
  const mp = new Map(movimientos.map((m) => [m.id, m])), gp = new Map(gastos.map((g) => [g.id, g])), out = new Map();
  for (const e of enlaces || []) {
    const m = mp.get(e.movimiento_id), g = gp.get(e.gasto_id);
    if (!m || !g || !g.empresa) continue;
    const k = claveConcepto(m.concepto); if (!k) continue;
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(normalizar(g.empresa).trim());
  }
  return out;
}
export const nombreEnConcepto = (g, m, alias = null) => {
  const w = normalizar(g.empresa || '').split(/\s+/).find((x) => x.length >= 4 && !LUGARES.has(x)); // un lugar («Murcia») no identifica a una empresa
  if (w && normalizar(m.concepto || '').includes(w)) return true;
  const a = alias && alias.get(claveConcepto(m.concepto));
  return !!(a && a.has(normalizar(g.empresa || '').trim()));
};
// Un pago de la cuenta de un centro solo se concilia con gastos de ese centro (sin centro = el principal)
export const mismoCentro = (g, m, principal = null) => (g.centro_id || principal || null) === (m.centro_id || principal || null);

// Concilia gastos pendientes (importe > 0) con movimientos pendientes negativos, teniendo en cuenta lo que ya está enlazado.
// Solo parejas 1 a 1 con el importe EXACTO y la empresa reconocida en el concepto del banco (por su nombre o por un alias aprendido),
// del mismo centro y con fecha cercana (±ventana días; con importes repetidos, cada gasto con el movimiento más cercano en fecha).
// Los pagos múltiples (una factura en varios pagos, un pago de varias facturas) y cualquier coincidencia «solo por importe» se enlazan a mano.
// Los pagos de un centro con la cuenta del otro también se enlazan a mano («Incluir otros centros» en Vincular).
// Devuelve [{ gasto, gastos, movs, asignaciones: [{ mov, gasto, importe }], otroCentro? }]
export function conciliar(gastos, movimientos, { ventana = 20, enlaces = [], principal = null, alias = null } = {}) {
  // Lo que ya tiene algún enlace (pagos múltiples hechos a mano) no se toca: el automático solo propone gastos y movimientos sin enlazar
  const libres = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && asignadoMov(m, enlaces) < 0.005 && restanteMov(m, enlaces) > 0.009)
    .map((m) => ({ m, abs: Math.round(restanteMov(m, enlaces) * 100), usado: false }));
  // Los gastos ya marcados «en banco» (p. ej. desde el Excel) pero sin enlace también se concilian: lo que cuenta es el enlace, no la marca
  const pend = gastos.filter((g) => num(g.cantidad) > 0 && fechaGasto(g) && asignadoGasto(g, enlaces) < 0.005 && restanteGasto(g, enlaces) > 0.009);
  const out = [], hechos = new Set();
  const pares = (mismo) => {
    const lista = [];
    for (const g of pend) {
      if (hechos.has(g.id)) continue;
      const obj = Math.round(restanteGasto(g, enlaces) * 100), fg = fechaGasto(g);
      for (const x of libres) if (!x.usado && x.abs === obj && distFecha(g, x.m.fecha) <= ventana && mismoCentro(g, x.m, principal) === mismo && nombreEnConcepto(g, x.m, alias)) lista.push({ g, x, d: distFecha(g, x.m.fecha) });
    }
    lista.sort((a, b) => a.d - b.d);
    for (const { g, x } of lista) {
      if (hechos.has(g.id) || x.usado) continue;
      hechos.add(g.id); x.usado = true;
      out.push({ gasto: g, gastos: [g], movs: [x.m], ...(mismo ? {} : { otroCentro: true }), asignaciones: [{ mov: x.m, gasto: g, importe: x.abs / 100 }] });
    }
  };
  pares(true);
  return out;
}

// Segunda pasada: pagos sin la empresa en el concepto del banco (transferencias, «ADEUDO RECIBO …» con otro nombre…).
// Solo importe EXACTO + fecha cercana (±ventana días) + mismo centro, y SOLO si la pareja es inequívoca por los dos lados:
// el gasto tiene un único movimiento posible y el movimiento un único gasto posible. Sin combinaciones. Se excluyen nóminas, IRPF/SS
// y comisiones (tienen su propio tratamiento). Quien lo usa debe dejar que se pueda desmarcar cada pareja antes de guardar.
export function conciliarPorImporte(gastos, movimientos, { ventana = 10, enlaces = [], principal = null } = {}) {
  const libres = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && asignadoMov(m, enlaces) < 0.005 && restanteMov(m, enlaces) > 0.009)
    .map((m) => ({ m, abs: Math.round(restanteMov(m, enlaces) * 100) }));
  const propio = (g) => g.tipo === 'Nomina' || g.tipo === 'Comisiones' || /^\s*(irpf|ss\b|seg\w* social)/i.test(g.concepto || '');
  const pend = gastos.filter((g) => num(g.cantidad) > 0 && fechaGasto(g) && !propio(g) && asignadoGasto(g, enlaces) < 0.005 && restanteGasto(g, enlaces) > 0.009);
  const posibles = (g) => libres.filter((x) => x.abs === Math.round(restanteGasto(g, enlaces) * 100) && distFecha(g, x.m.fecha) <= ventana && mismoCentro(g, x.m, principal));
  const out = [];
  for (const g of pend) {
    const c = posibles(g);
    if (c.length !== 1) continue;
    const x = c[0];
    const gs = pend.filter((h2) => Math.round(restanteGasto(h2, enlaces) * 100) === x.abs && distFecha(h2, x.m.fecha) <= ventana && mismoCentro(h2, x.m, principal));
    if (gs.length !== 1) continue;
    out.push({ gasto: g, gastos: [g], movs: [x.m], soloImporte: true, dias: Math.round(distFecha(g, x.m.fecha)), asignaciones: [{ mov: x.m, gasto: g, importe: x.abs / 100 }] });
  }
  return out;
}

// Devoluciones: movimientos positivos cuyo concepto dice DEVOLUCIÓN se enlazan solos con el abono / nota de crédito (gasto negativo)
// del mismo importe. Si hay varios posibles se prefiere el de la misma empresa y la fecha más cercana.
export function conciliarDevoluciones(gastos, movimientos, { ventana = 90, enlaces = [], principal = null, alias = null } = {}) {
  const cobros = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) > 0 && esDevolucion(m) && restanteMov(m, enlaces) > 0.009)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const abonos = gastos.filter((g) => esAbono(g) && !g.check_banca && fechaGasto(g) && restanteGasto(g, enlaces) > 0.009).map((g) => ({ g, usado: false }));
  const out = [];
  for (const m of cobros) {
    const imp = restanteMov(m, enlaces);
    const cand = abonos.filter((x) => !x.usado && Math.round(restanteGasto(x.g, enlaces) * 100) === Math.round(imp * 100) && distFecha(x.g, m.fecha) <= ventana && mismoCentro(x.g, m, principal))
      .sort((a, b) => Number(nombreEnConcepto(b.g, m, alias)) - Number(nombreEnConcepto(a.g, m, alias)) || distFecha(a.g, m.fecha) - distFecha(b.g, m.fecha));
    if (cand[0]) { cand[0].usado = true; out.push({ gasto: cand[0].g, gastos: [cand[0].g], movs: [m], asignaciones: [{ mov: m, gasto: cand[0].g, importe: imp }] }); }
  }
  return out;
}

// ---------- comisiones del banco ----------
// Cada mes se registra UN gasto por tipo de comisión (p. ej. «Comisiones Domiciliaciones» de Sabadell) que en el banco son muchos
// movimientos pequeños (comisión de cada remesa, impuesto sobre comisión, devoluciones de recibos, gastos de correo…).
// Se agrupan por familia de concepto y se propone enlazar el grupo SOLO si la suma coincide EXACTAMENTE (al céntimo) con el gasto.
const FAMILIAS_COMISION = [
  ['tpv-comision', /^comisiones\s+\d/],                                                      // Sabadell: COMISIONES 0360… (tarjetas TPV)
  ['tpv-servicio', /^servicio de tpv/],                                                       // Sabadell: servicio / inactividad de TPV (el algoritmo prueba todas las combinaciones, así que un solo gasto «Comisiones TPV» puede incluirlo)
  ['recibos', /^comisiones\s+\.|^impuesto sobre comision|gastos gest|gastos correo/],         // Sabadell: remesas, impuestos, devoluciones, correo
  ['bbva-recibos', /liquidacion remesa adeudos|liquidacion impagados adeudos/],              // BBVA: comisión de cada remesa / impagado de recibos
  ['bbva-tpv', /servicios telematicos|liquidacion remesas de tarjetas/],                      // BBVA: comisión del TPV
  ['tarjeta', /emision y mant|mantenimiento de una tarjeta/],                                 // BBVA: tarjeta de débito
  ['liquidacion', /^liquidacion de comisiones/],                                              // BBVA: liquidación de comisiones y gastos
];
// Cobros que llegan al banco en muchos movimientos pequeños (TPV, transferencias de alumnos): se concilian por el TOTAL del mes.
export const tipoCobro = (mov) => { if (mov.metodo_cobro) return mov.metodo_cobro; if (num(mov.importe) <= 0) return null; const t = normalizar(mov.concepto || ''); return /\btpv\b|liquidacion remesa de comercios/.test(t) ? 'tpv' : /transferencia/.test(t) ? 'transferencia' : null; };
export const familiaComision = (mov) => { const t = normalizar(mov.concepto || ''); return FAMILIAS_COMISION.find(([, re]) => re.test(t))?.[0] || null; };
const bancoDeGasto = (g) => { const t = normalizar(g.empresa || ''); return /bbva/.test(t) ? 'BBVA' : /sabadell/.test(t) ? 'SABADELL' : null; };
const sumaDias = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
// Una comisión mensual solo se concilia cuando el mes ya ha acabado (hasta entonces el banco sigue cargando movimientos)
export const hoyISO = () => new Date().toISOString().slice(0, 10);
export function comisionAbierta(g, hoy = hoyISO()) {
  if (g.tipo !== 'Comisiones' || !fechaGasto(g)) return false;
  const ini = fechaGasto(g).slice(0, 7) + '-01';
  return hoy <= sumaDias(sumaDias(ini, 32).slice(0, 7) + '-01', -1);
}
export function conciliarComisiones(gastos, movimientos, { enlaces = [], principal = null, banco = null, hoy = hoyISO() } = {}) {
  const usados = new Set(), pares = [], sin = [];
  const pend = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && restanteMov(m, enlaces) > 0.009 && familiaComision(m));
  const cand = gastos.filter((g) => g.tipo === 'Comisiones' && num(g.cantidad) > 0 && fechaGasto(g) && asignadoGasto(g, enlaces) < 0.005 && !comisionAbierta(g, hoy) && (!banco || bancoDeGasto(g) === banco))
    .sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)));
  for (const g of cand) {
    const objetivo = Math.round(num(g.cantidad) * 100), f = fechaGasto(g), ini = f.slice(0, 7) + '-01';
    const fin = sumaDias(sumaDias(ini, 32).slice(0, 7) + '-01', -1), sig5 = sumaDias(fin, 5);
    // el banco a veces cobra el día 1 del mes siguiente: se prueban el mes natural y el mes con los primeros días del siguiente
    const ventanas = [[ini, fin], [ini, sig5], [sumaDias(ini, 1), sig5]];
    const encontrados = new Map();   // clave del grupo de movimientos -> movimientos
    for (const [d, h] of ventanas) {
      const movs = pend.filter((m) => !usados.has(m.id) && m.fecha >= d && m.fecha <= h && mismoCentro(g, m, principal));
      const fams = [...new Set(movs.map(familiaComision))];
      for (let mask = 1; mask < (1 << fams.length); mask++) {
        const set = new Set(fams.filter((_, i) => mask & (1 << i)));
        const grupo = movs.filter((m) => set.has(familiaComision(m)));
        if (Math.round(grupo.reduce((s, m) => s + restanteMov(m, enlaces), 0) * 100) === objetivo) encontrados.set(grupo.map((m) => m.id).sort().join('|'), grupo);
      }
    }
    if (encontrados.size === 1) {
      const movs = [...encontrados.values()][0];
      movs.forEach((m) => usados.add(m.id));
      pares.push({ gasto: g, gastos: [g], movs, grupo: true, asignaciones: movs.map((m) => ({ mov: m, gasto: g, importe: restanteMov(m, enlaces) })) });
    } else sin.push({ gasto: g, motivo: encontrados.size ? 'hay más de una combinación posible' : 'ningún grupo de movimientos suma exactamente ese importe' });
  }
  return { pares, sin };
}

// Comisiones acumulativas: el gasto mensual de comisiones (por banco y tipo) es una «cuenta» a la que se suma cada movimiento del banco, sin esperar a fin de mes.
// Tipos: domiciliaciones (comisión + impuesto + gastos de recibos), TPV (comisiones de tarjetas + servicio de TPV) y tarjeta. Cada movimiento va al gasto de SU mes y tipo.
const TIPO_COM = { recibos: 'dom', 'bbva-recibos': 'dom', 'tpv-comision': 'tpv', 'tpv-servicio': 'tpv', 'bbva-tpv': 'tpv', tarjeta: 'tarjeta' };
const tipoGastoCom = (g) => { const t = normalizar(g.concepto || ''); return /tpv/.test(t) ? 'tpv' : /domicili|recibo|remesa/.test(t) ? 'dom' : /tarjeta/.test(t) ? 'tarjeta' : null; };
export const esGastoComision = (g) => g.tipo === 'Comisiones' || /comision/.test(normalizar(g.concepto || ''));
export function acumularComisiones(gastos, movimientos, { enlaces = [], principal = null, banco = null } = {}) {
  const pend = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && restanteMov(m, enlaces) > 0.009 && TIPO_COM[familiaComision(m)]);
  const cand = gastos.filter((g) => esGastoComision(g) && num(g.cantidad) >= 0 && fechaGasto(g) && (!banco || bancoDeGasto(g) === banco));
  const porGasto = new Map(), sin = [];
  for (const m of pend) {
    const t = TIPO_COM[familiaComision(m)], mes = m.fecha.slice(0, 7);
    const gs = cand.filter((g) => tipoGastoCom(g) === t && fechaGasto(g).slice(0, 7) === mes && mismoCentro(g, m, principal));
    if (gs.length !== 1) { sin.push({ mov: m, motivo: gs.length ? 'hay más de un gasto posible' : 'no existe el gasto de comisiones de ese mes y tipo' }); continue; }
    if (!porGasto.has(gs[0].id)) porGasto.set(gs[0].id, { gasto: gs[0], gastos: [gs[0]], movs: [], grupo: true, asignaciones: [] });
    const p = porGasto.get(gs[0].id); p.movs.push(m); p.asignaciones.push({ mov: m, gasto: gs[0], importe: restanteMov(m, enlaces) });
  }
  return { pares: [...porGasto.values()], sin };
}

// Por qué un gasto se propone para un movimiento (para mostrarlo en la ventana de enlazar)
export function motivoGasto(g, mov, enlaces = [], alias = null) {
  const imp = Math.abs(num(mov.importe)), rest = restanteGasto(g, enlaces), f = fechaGasto(g);
  const m = [];
  if (Math.abs(rest - imp) <= 0.01) m.push('mismo importe'); else if (rest < imp - 0.01) m.push('importe menor (puede ser parte)');
  if (nombreEnConcepto(g, mov, alias)) m.push('empresa en el concepto');
  if (f) { const d = Math.round(distFecha(g, mov.fecha)); m.push(d === 0 ? 'mismo día' : `${d} día${d === 1 ? '' : 's'}`); }
  return m.join(' · ');
}
// Búsqueda manual: gastos que puede pagar este movimiento (pago -> facturas; cobro/devolución -> abonos).
// Sin texto solo salen los candidatos claros: mismo importe o empresa reconocida en el concepto, del mismo centro y de fechas cercanas.
// Los importes tienen que coincidir exactamente. otrosCentros: incluye gastos de otros centros. Con texto busca en todos los gastos del centro.
export function gastosParaMov(mov, gastos, enlaces, q = '', { limite = 40, principal = null, alias = null, otrosCentros = false, ventana = 90 } = {}) {
  const signo = num(mov.importe) < 0 ? 1 : -1, imp = Math.abs(num(mov.importe)), nq = normalizar(String(q).trim());
  const puntos = (g) => {
    const rest = restanteGasto(g, enlaces), f = fechaGasto(g);
    return (Math.abs(rest - imp) <= 0.01 ? 4 : 0) + (nombreEnConcepto(g, mov, alias) ? 3 : 0) - (f ? Math.min(distFecha(g, mov.fecha), 365) / 400 : 0.9);
  };
  const claro = (g) => {
    const rest = restanteGasto(g, enlaces), f = fechaGasto(g);
    if (f && distFecha(g, mov.fecha) > ventana) return false;
    if (Math.abs(rest - imp) <= 0.01 || nombreEnConcepto(g, mov, alias)) return true;
    return false;
  };
  return gastos.filter((g) => Math.sign(num(g.cantidad)) === signo && restanteGasto(g, enlaces) > 0.009
    && (otrosCentros || mismoCentro(g, mov, principal))
    && (nq ? normalizar(`${g.empresa} ${g.concepto} ${g.factura_nr} ${num(g.cantidad).toFixed(2).replace('.', ',')} ${g.cantidad}`).includes(nq) : claro(g)))
    .sort((a, b) => puntos(b) - puntos(a))
    .slice(0, limite);
}
// Búsqueda manual desde un gasto (p. ej. un abono): movimientos del banco que lo pueden cubrir (abono -> ingresos del banco)
export function movsParaGasto(gasto, movimientos, enlaces, q = '', { limite = 40 } = {}) {
  const signo = num(gasto.cantidad) > 0 ? -1 : 1, imp = Math.abs(num(gasto.cantidad)), nq = normalizar(String(q).trim());
  const fg = fechaGasto(gasto);
  return movimientos.filter((m) => m.estado !== 'ignorado' && Math.sign(num(m.importe)) === signo && restanteMov(m, enlaces) > 0.009
    && (!nq || normalizar(`${m.concepto} ${fmtImp(m.importe)} ${m.importe} ${m.fecha}`).includes(nq)))
    .sort((a, b) => Number(esDevolucion(b)) - Number(esDevolucion(a)) || Number(nombreEnConcepto(gasto, b)) - Number(nombreEnConcepto(gasto, a))
      || Math.abs(restanteMov(a, enlaces) - imp) - Math.abs(restanteMov(b, enlaces) - imp) || (fg ? dias(a.fecha, fg) - dias(b.fecha, fg) : 0))
    .slice(0, limite);
}
const fmtImp = (n) => Math.abs(num(n)).toFixed(2).replace('.', ',');

// Resumen de la conciliación para la gestoría: una fila por enlace con el tipo de situación, y listas aparte de los casos especiales.
export function resumenConciliacion({ gastos, movimientos, enlaces }) {
  const gPorId = new Map(gastos.map((g) => [g.id, g])), mPorId = new Map(movimientos.map((m) => [m.id, m]));
  const nPorGasto = new Map(), nPorMov = new Map();
  for (const e of enlaces) { nPorGasto.set(e.gasto_id, (nPorGasto.get(e.gasto_id) || 0) + 1); nPorMov.set(e.movimiento_id, (nPorMov.get(e.movimiento_id) || 0) + 1); }
  const filas = [];
  for (const e of enlaces) {
    const g = gPorId.get(e.gasto_id), m = mPorId.get(e.movimiento_id);
    if (!g || !m) continue;
    const multiPagos = nPorGasto.get(g.id) > 1, multiFacturas = nPorMov.get(m.id) > 1;
    const situacion = esAbono(g) ? 'Abono ↔ devolución' : multiPagos && multiFacturas ? 'Varios pagos ↔ varias facturas' : multiPagos ? '1 factura pagada en varios pagos' : multiFacturas ? '1 pago de varias facturas' : '1 pago ↔ 1 factura';
    filas.push({ situacion, g, m, importe: num(e.importe), pendienteGasto: restanteGasto(g, enlaces), pendienteMov: restanteMov(m, enlaces) });
  }
  const abonos = gastos.filter(esAbono).map((g) => ({ g, cobrado: asignadoGasto(g, enlaces), pendiente: restanteGasto(g, enlaces) }));
  const parciales = gastos.filter((g) => asignadoGasto(g, enlaces) > 0.009 && restanteGasto(g, enlaces) > 0.009);
  return { filas, abonos, parciales,
    variosPagos: filas.filter((f) => /varios pagos|en varios pagos/.test(f.situacion)), variosFacturas: filas.filter((f) => /varias facturas/.test(f.situacion)) };
}

// Candidatos para vincular a mano un movimiento: gastos pendientes con importe parecido y fecha cercana
export function candidatosGasto(mov, gastos, { ventana = 45 } = {}) {
  const imp = Math.abs(num(mov.importe));
  return gastos.filter((g) => !g.check_banca && fechaGasto(g) && dias(fechaGasto(g), mov.fecha) <= ventana && Math.abs(num(g.cantidad) - imp) <= Math.max(0.01, imp * 0.02))
    .sort((a, b) => Math.abs(num(a.cantidad) - imp) - Math.abs(num(b.cantidad) - imp) || dias(fechaGasto(a), mov.fecha) - dias(fechaGasto(b), mov.fecha))
    .slice(0, 8);
}

// ---------- ingresos de remesas (solo totales) ----------
// Banco de una cuenta: por el texto «banco»/nombre o por el código de entidad del IBAN (0182 BBVA, 0081 Sabadell)
export function bancoDeCuenta(c) {
  const iban = (c?.iban || '').replace(/\s/g, '').toUpperCase(); const t = normalizar(`${c?.banco || ''} ${c?.nombre || ''}`);
  if (/bbva/.test(t) || iban.slice(4, 8) === '0182') return 'BBVA';
  if (/sabadell/.test(t) || iban.slice(4, 8) === '0081') return 'SABADELL';
  return null;
}
export const esperadoRemesas = (env, banco, remesa = null) => r2((env?.resumen || []).filter((x) => x.banco === banco && (!remesa || x.remesa_nombre === remesa)).reduce((s, x) => s + num(x.total), 0));
export const ingresadoRemesas = (movRemesas, env, banco, remesa = null) => r2(movRemesas.filter((x) => x.curso_id === env.curso_id && x.mes === env.mes && x.banco === banco && (!remesa || x.remesa_nombre === remesa)).reduce((s, x) => s + num(x.importe), 0));
// importe asignado en valor absoluto (un enlace negativo es una devolución de recibos: el movimiento del banco también es negativo)
export const asignadoRemesasMov = (m, movRemesas) => r2(movRemesas.filter((x) => x.movimiento_id === m.id).reduce((s, x) => s + Math.abs(num(x.importe)), 0));
// Propone enlazar ingresos con el total esperado de un envío (solo grupos sin ingresos aún y movimientos sin ningún enlace):
// 1) un único ingreso con el mismo total (o el de una remesa de BBVA); 2) varios ingresos con «remesa/adeudos/recibos» en el concepto que suman el total.
export function sugerirRemesas(envios, movimientos, { movRemesas = [], enlaces = [], cuentas = [], ventana = 75 } = {}) {
  const cta = new Map(cuentas.map((c) => [c.id, c]));
  const libres = movimientos.filter((m) => m.estado === 'pendiente' && num(m.importe) > 0 && !esDevolucion(m)
    && !enlaces.some((e) => e.movimiento_id === m.id) && !movRemesas.some((x) => x.movimiento_id === m.id));
  const usados = new Set(); const out = [];
  const cands = (env, banco) => { const f0 = Date.parse((env.enviado_el || '').slice(0, 10));
    return libres.filter((m) => !usados.has(m.id) && (() => { const d = (Date.parse(m.fecha) - f0) / 86400000; return d >= -7 && d <= ventana; })()
      && [null, banco].includes(bancoDeCuenta(cta.get(m.cuenta_id)))); };
  const unico = (lista, esp) => { const e = lista.filter((m) => Math.abs(num(m.importe) - esp) <= 0.01); return e.length === 1 ? e[0] : null; };
  for (const env of [...envios].sort((a, b) => (a.enviado_el || '').localeCompare(b.enviado_el || ''))) {
    for (const banco of ['SABADELL', 'BBVA']) {
      const esp = esperadoRemesas(env, banco);
      if (esp <= 0 || ingresadoRemesas(movRemesas, env, banco) > 0) continue;
      const base = { curso_id: env.curso_id, mes: env.mes, banco };
      const lista = cands(env, banco);
      const uno = unico(lista, esp);
      if (uno) { usados.add(uno.id); out.push({ ...base, total: esp, movs: [uno], asignaciones: [{ mov: uno, importe: num(uno.importe), remesa_nombre: null }] }); continue; }
      const kw = lista.filter((m) => /remesa|adeudo|recibo|sepa|domicili/.test(normalizar(m.concepto || '')));
      if (kw.length > 1 && Math.abs(r2(kw.reduce((s, m) => s + num(m.importe), 0)) - esp) <= 0.01) {
        kw.forEach((m) => usados.add(m.id)); out.push({ ...base, total: esp, movs: kw, asignaciones: kw.map((m) => ({ mov: m, importe: num(m.importe), remesa_nombre: null })) }); continue;
      }
      if (banco === 'BBVA') { // BBVA ingresa cada remesa por separado
        const asig = [];
        for (const r of env.resumen.filter((x) => x.banco === 'BBVA' && num(x.total) > 0)) {
          const m = unico(cands(env, 'BBVA').filter((x) => bancoDeCuenta(cta.get(x.cuenta_id)) === 'BBVA'), num(r.total));
          if (m) { usados.add(m.id); asig.push({ mov: m, importe: num(m.importe), remesa_nombre: r.remesa_nombre }); }
        }
        if (asig.length) out.push({ ...base, total: r2(asig.reduce((s, x) => s + x.importe, 0)), movs: asig.map((x) => x.mov), asignaciones: asig });
      }
    }
  }
  return out;
}
