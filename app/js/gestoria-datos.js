// Gestoría: lógica pura (sin DOM) del envío mensual / de varios meses / trimestral.
// Periodos, qué gastos se incluyen (solo los no enviados antes), comprobaciones con su detalle, hojas de los Excel
// (gastos, ingresos, conciliación gasto-pago resaltada, balance y resumen para la gestoría) y texto del LEEME.
import { num, capitalizar, normalizar, fmtEUR2, fmtFecha, hoyISO } from './ui.js';
import { resumenConciliacion, asignadoGasto, restanteGasto, esAbono, tipoCobro, comisionAbierta, esGastoComision, familiaComision } from './banco.js';
import { generarN43, ordenarConSaldos } from './n43.js';
import { crearPdf } from './pdf.js';

// ---------- periodos ----------
export const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const rangoPeriodo = (p) => { const [y, m] = p.split('-').map(Number); const fin = new Date(Date.UTC(y, m, 0)).getUTCDate(); return [`${p}-01`, `${p}-${String(fin).padStart(2, '0')}`]; };
export const nombrePeriodo = (p) => { const [y, m] = p.split('-').map(Number); return `${capitalizar(NOMBRES_MES[m - 1])} ${y}`; };
export const trimestreDe = (p) => Math.ceil(Number(p.slice(5, 7)) / 3);
export const mesesTrimestre = (anio, t) => [1, 2, 3].map((i) => `${anio}-${String((t - 1) * 3 + i).padStart(2, '0')}`);
export const inicioTrimestre = (iso) => `${iso.slice(0, 4)}-${String(Math.floor((Number(iso.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
export const sumarDia = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ordenar = (ps) => [...new Set(ps)].sort();
// ¿Son exactamente los 3 meses de un trimestre natural? -> { anio, t }
export function esTrimestre(periodos) {
  const ps = ordenar(periodos);
  if (ps.length !== 3) return null;
  const t = trimestreDe(ps[0]), anio = ps[0].slice(0, 4);
  return mesesTrimestre(anio, t).join() === ps.join() ? { anio, t } : null;
}
export function nombreSeleccion(periodos) {
  const ps = ordenar(periodos);
  if (ps.length === 1) return nombrePeriodo(ps[0]);
  const q = esTrimestre(ps);
  if (q) return `T${q.t} ${q.anio} (${NOMBRES_MES[(q.t - 1) * 3]}–${NOMBRES_MES[q.t * 3 - 1]})`;
  const anios = new Set(ps.map((p) => p.slice(0, 4)));
  return anios.size === 1 ? `${capitalizar(ps.map((p) => NOMBRES_MES[Number(p.slice(5, 7)) - 1]).join(', '))} ${ps[0].slice(0, 4)}` : ps.map(nombrePeriodo).join(', ');
}
// Texto corto para nombres de archivo: 2026-10 · 2026-T4 · 2026-10_a_2026-12 (seguidos) · 2026-01+2026-03
export function etiquetaArchivo(periodos) {
  const ps = ordenar(periodos);
  if (ps.length === 1) return ps[0];
  const q = esTrimestre(ps);
  if (q) return `${q.anio}-T${q.t}`;
  const seguidos = ps.every((p, i) => i === 0 || sumarDia(rangoPeriodo(ps[i - 1])[1], 1).slice(0, 7) === p);
  return seguidos ? `${ps[0]}_a_${ps[ps.length - 1]}` : ps.join('+');
}

// ---------- gastos ----------
// Fecha de pago: la del pago conciliado en el banco (la última si hay varios); si no está conciliado, la que tenga el gasto
const FECHA_PAGO = new WeakMap(), FECHA_CONTABLE = new WeakMap();
export const fechaPagoGasto = (g) => FECHA_PAGO.get(g) ?? (g.fecha_pago || '');
const MESES_NOMBRE = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Fecha contable (mes al que se imputa): primero el mes elegido a mano en el gasto; si no, la fecha de pago; si no, la de la factura
function calcularFechaGasto(g, pago) {
  const ref = pago || g.fecha_factura || g.fecha_pago || '';
  const mi = MESES_NOMBRE.indexOf(String(g.mes || '').trim().toLowerCase());
  if (mi < 0 || !ref) return ref || g.fecha_factura || '';
  if (Number(ref.slice(5, 7)) - 1 === mi) return ref;
  // otro año: se elige el que deja el mes elegido más cerca de la fecha de referencia
  const y0 = Number(ref.slice(0, 4)), r = y0 * 12 + Number(ref.slice(5, 7)) - 1;
  const y = [y0 - 1, y0, y0 + 1].reduce((mejor, y1) => (Math.abs(y1 * 12 + mi - r) < Math.abs(mejor * 12 + mi - r) ? y1 : mejor), y0);
  return `${y}-${String(mi + 1).padStart(2, '0')}-${String(Math.min(Number(ref.slice(8, 10)) || 1, 28)).padStart(2, '0')}`;
}
export const fechaGasto = (g) => FECHA_CONTABLE.get(g) ?? calcularFechaGasto(g, g.fecha_pago || '');
export const enviado = (g) => String(g.fiscontal) === 'True';
// Gasto sin factura = sin enlace a la factura y sin marcar "sin factura" (como Mod_FaltaFacturas)
// Las comisiones del banco no necesitan factura: basta con que salgan en el extracto (la gestoría las pasa a su cuenta de comisiones)
export const esNomina = (g) => normalizar(g.tipo || '') === 'nomina';
export const faltaFactura = (g) => !String(g.link_factura || '').trim() && !g.sin_factura && num(g.cantidad) !== 0 && !esGastoComision(g) && !esNomina(g); // las nóminas no llevan factura al paquete
export const esComisionMov = (m) => num(m.importe) < 0 && (!!familiaComision(m) || /^(imp\.? comision|comisiones?\b)/.test(normalizar(m.concepto || '')));
const TOL = 0.10; // margen de céntimos, como en Conciliación
const esEfectivo = (g) => /efectivo|caja/i.test(g.metodo_pago || '');
// Gasto que debería tener un pago en el banco y no lo tiene (mismas reglas que el «Control mensual» de Conciliación)
// Vencimiento de los pagos de nóminas que no son el sueldo: la Seguridad Social se paga a mes vencido (día 30 del mes siguiente) y el IRPF
// cada trimestre (día 20 de enero, abril, julio y octubre, por los 3 meses anteriores). Hasta esa fecha no se avisa de «sin pago».
export function vencimientoNomina(g) {
  const sub = normalizar(g.subcategoria_texto || '');
  const f = fechaGasto(g);
  if (!f) return null;
  let y = Number(f.slice(0, 4)), m = Number(f.slice(5, 7)); // m = 1..12
  if (/seguridad social/.test(sub)) {
    m += 1; if (m > 12) { m = 1; y += 1; }
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(30, ultimo)).padStart(2, '0')}`;
  }
  if (/irpf/.test(sub)) {
    const q = Math.floor((m - 1) / 3); // 0..3
    const mv = (q + 1) * 3 + 1; // abril, julio, octubre, enero
    return mv > 12 ? `${y + 1}-01-20` : `${y}-${String(mv).padStart(2, '0')}-20`;
  }
  return null;
}
export function gastoSinPago(g, enlaces, hoy = hoyISO()) {
  const venc = vencimientoNomina(g);
  if (venc && hoy <= venc) return false; // SS / IRPF todavía no vencen
  const f = g.fecha_pago || g.fecha_factura || '';
  if (!(num(g.cantidad) > 0) || g.abono_cerrado || !f || f > hoy || esEfectivo(g) || (g.tipo === 'Comisiones' && comisionAbierta(g, hoy))) return false;
  const pagado = !!g.check_banca || (asignadoGasto(g, enlaces) > 0.009 && Math.abs(restanteGasto(g, enlaces)) <= TOL);
  return !pagado;
}
export const pagoSinGasto = (m) => m.estado === 'pendiente' && num(m.importe) < 0 && !esComisionMov(m);

// ---------- cubrimiento de extractos ----------
// ¿Cubren los intervalos [desde, hasta] todo el periodo? (pueden ser varios extractos seguidos)
export function cubre(intervalos, desde, hasta) {
  let hastaCubierto = sumarDia(desde, -1);
  for (const [d, h0] of [...intervalos].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (d > sumarDia(hastaCubierto, 1)) break;
    if (h0 > hastaCubierto) hastaCubierto = h0;
    if (hastaCubierto >= hasta) return true;
  }
  return hastaCubierto >= hasta;
}

// ---------- textos de detalle (los que salen en el pop-up del icono «!») ----------
const eur = (n) => fmtEUR2(num(n));
const f2 = (n) => num(n).toFixed(2).replace('.', ',');
const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
export const lineaGasto = (g) => `${fmtFecha(fechaGasto(g))} · ${g.empresa || '(sin empresa)'}${g.factura_nr ? ` ${g.factura_nr}` : ''} · ${eur(g.cantidad)}${g.concepto ? ` · ${g.concepto}` : ''}`;
const MAX_DETALLE = 25;
const recortar = (lineas, max = MAX_DETALLE) => (lineas.length > max ? [...lineas.slice(0, max), `… y ${lineas.length - max} más (están en los Excel del paquete)`] : lineas);

// ---------- datos de un envío ----------
// periodos: ['2026-10'] · ['2026-10','2026-11'] · ['2026-10','2026-11','2026-12'] (trimestre)
export function datosPeriodo({ periodos, periodo, gastos, facturacion, movimientos, extractos, cuentas, incluirAnteriores = true, incluirEnviados = false, viejosIncluidos = new Set(), enlaces = [], hoy = hoyISO() }) {
  const ps = ordenar(periodos?.length ? periodos : [periodo]);
  const desde = rangoPeriodo(ps[0])[0], hasta = rangoPeriodo(ps[ps.length - 1])[1];
  const sel = new Set(ps);
  // fechas de pago (de la conciliación) y fechas contables de todos los gastos
  const movPorId = new Map(movimientos.map((m) => [m.id, m]));
  for (const g of gastos) {
    const fechas = enlaces.filter((e) => e.gasto_id === g.id).map((e) => movPorId.get(e.movimiento_id)?.fecha).filter(Boolean).sort();
    const pago = fechas.length ? fechas[fechas.length - 1] : (g.fecha_pago || '');
    FECHA_PAGO.set(g, pago);
    FECHA_CONTABLE.set(g, calcularFechaGasto(g, pago));
  }
  const enSel = (f) => !!f && sel.has(f.slice(0, 7));
  // gastos del periodo: solo los que no se han enviado antes (salvo que se pidan todos)
  const gSel = gastos.filter((g) => enSel(fechaGasto(g)) && num(g.cantidad) !== 0);
  const gEnviados = gSel.filter(enviado);
  const gMes = incluirEnviados ? gSel : gSel.filter((g) => !enviado(g));
  // gastos de antes del periodo sin enviar: los del trimestre en curso (el del primer mes) entran; los anteriores al trimestre solo si se confirman uno a uno
  const iniTrim = inicioTrimestre(desde);
  const previos = gastos.filter((g) => fechaGasto(g) && fechaGasto(g) < desde && !enviado(g) && num(g.cantidad) !== 0 && fechaGasto(g) >= sumarDia(desde, -400));
  const gAntTrim = incluirAnteriores ? previos.filter((g) => fechaGasto(g) >= iniTrim) : [];
  const gViejos = previos.filter((g) => fechaGasto(g) < iniTrim).sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)));
  const gViejosIncl = gViejos.filter((g) => viejosIncluidos.has(g.id));
  const gAnt = [...gAntTrim, ...gViejosIncl];
  const lista = [...gMes, ...gAnt].sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)));
  const ingresos = facturacion.filter((f) => enSel(f.fecha_operacion || f.fecha_pago)).sort((a, b) => String(a.num_factura || '').localeCompare(String(b.num_factura || ''), 'es', { numeric: true }));
  const movs = movimientos.filter((m) => enSel(m.fecha)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const activas = cuentas.filter((c) => c.activo !== false);
  const porCuenta = activas.map((c) => {
    const ex = extractos.filter((e) => e.cuenta_id === c.id && e.fecha_hasta >= desde && e.fecha_desde <= hasta);
    const mesesCubiertos = (k) => ps.filter((p) => { const [d0, h0] = rangoPeriodo(p); return cubre(ex.filter((e) => e[k]).map((e) => [e.fecha_desde, e.fecha_hasta]), d0, h0); });
    const pdf = mesesCubiertos('archivo_pdf'), n43 = mesesCubiertos('archivo_n43');
    // N43 generado con los movimientos importados en Conciliación (de todo el rango, para que los saldos encajen)
    const movsC = movimientos.filter((m) => m.cuenta_id === c.id && m.fecha >= desde && m.fecha <= hasta);
    const conMovs = ps.filter((p) => movsC.some((m) => m.fecha.startsWith(p)));
    const exIni = ex.find((e) => e.fecha_desde === desde && e.saldo_inicial != null);
    let gen;
    try { gen = generarN43({ cuenta: c, movimientos: movsC, desde, hasta, saldoInicial: exIni ? exIni.saldo_inicial : null }); } catch (e) { gen = { error: e.message }; }
    const exFin = ex.find((e) => e.fecha_hasta === hasta && e.saldo_final != null);
    return { cuenta: c, extractos: ex, pdf: pdf.length === ps.length, n43: n43.length === ps.length,
      mesesSinPdf: ps.filter((p) => !pdf.includes(p)), mesesSinN43: ps.filter((p) => !n43.includes(p)), mesesSinMovs: ps.filter((p) => !conMovs.includes(p)),
      generable: !gen.error && conMovs.length === ps.length, usable: !gen.error && gen.movimientos > 0, n43gen: gen, saldoExtracto: exFin ? num(exFin.saldo_final) : null };
  });
  // Pendientes que NO se dan por cerrados al enviar: siguen saliendo en cada envío hasta que se resuelvan
  const ventana = sumarDia(desde, -400), idsLista0 = new Set(lista.map((g) => g.id));
  const arrastrados = gastos.filter((g) => enviado(g) && !idsLista0.has(g.id) && fechaGasto(g) && fechaGasto(g) >= ventana && fechaGasto(g) <= hasta && num(g.cantidad) !== 0);
  const sinFra = [...lista.filter(faltaFactura), ...arrastrados.filter(faltaFactura)];
  const soloEnlace = lista.filter((g) => /^https?:/i.test(String(g.link_factura || '').trim()));
  const enStorage = lista.filter((g) => !esNomina(g) && /^(storage|od):/.test(String(g.link_factura || '')));
  const porRevisar = lista.filter((g) => g.revisado === false);
  const pagosSin = movimientos.filter((m) => m.fecha >= ventana && m.fecha <= hasta && pagoSinGasto(m)).sort((a, b) => a.fecha.localeCompare(b.fecha)); // también los de meses anteriores que siguen sin factura
  const comisiones = movs.filter((m) => m.estado === 'pendiente' && esComisionMov(m)); // salen en el extracto y con eso vale: no piden factura
  const cobrosPend = movs.filter((m) => m.estado === 'pendiente' && num(m.importe) > 0);
  // movimientos sin factura que se explican con un comentario: ignorados, o dados por conciliados a mano (traspasos, pagos sin factura…)
  const conEnlace = new Set(enlaces.map((e) => e.movimiento_id));
  const ignorados = movs.filter((m) => m.estado === 'ignorado' || (m.estado === 'conciliado' && String(m.notas || '').trim() && !conEnlace.has(m.id)));
  const ignoradosSinComentario = ignorados.filter((m) => !String(m.notas || '').trim());
  // Conciliación: enlaces de los movimientos del periodo y de las facturas del envío (un pago puede cubrir varias facturas y viceversa)
  const idsLista = new Set(lista.map((g) => g.id)), idsMovs = new Set(movs.map((m) => m.id));
  const enlacesPeriodo = enlaces.filter((e) => idsLista.has(e.gasto_id) || idsMovs.has(e.movimiento_id));
  const gIds = new Set(enlacesPeriodo.map((x) => x.gasto_id)), mIds = new Set(enlacesPeriodo.map((x) => x.movimiento_id));
  const conc = resumenConciliacion({ gastos, movimientos, enlaces: enlaces.filter((e) => gIds.has(e.gasto_id) || mIds.has(e.movimiento_id)) });
  const movsPorId = new Map(movimientos.map((m) => [m.id, m]));
  const abonos = lista.filter(esAbono), abonosSinCobro = abonos.filter((g) => !g.abono_cerrado && restanteGasto(g, enlaces) > 0.009);
  const parciales = lista.filter((g) => !esAbono(g) && asignadoGasto(g, enlaces) > 0.009 && restanteGasto(g, enlaces) > 0.009);
  const sinPago = [...lista.filter((g) => gastoSinPago(g, enlaces, hoy)), ...arrastrados.filter((g) => gastoSinPago(g, enlaces, hoy))]; // incluye facturas ya enviadas que siguen sin pago
  const nomCuenta = (m) => activas.find((c) => c.id === m.cuenta_id)?.nombre || '';
  const lineaMov = (m) => `${fmtFecha(m.fecha)} · ${nomCuenta(m)} · ${eur(m.importe)} · ${m.concepto || ''}`;
  const mesesTxt = (ms) => ms.map(nombrePeriodo).join(', ');
  // que no se pierda nada: gastos sin fecha (no caen en ningún mes), muy antiguos sin enviar y movimientos de cuentas que no están activas
  const sinFecha = gastos.filter((g) => !fechaGasto(g) && !enviado(g) && num(g.cantidad) !== 0);
  const antiguos = gastos.filter((g) => fechaGasto(g) && fechaGasto(g) < sumarDia(desde, -400) && !enviado(g) && num(g.cantidad) !== 0);
  const idsActivas = new Set(activas.map((c) => c.id));
  const movsOtrasCuentas = movs.filter((m) => !idsActivas.has(m.cuenta_id));
  const checks = [
    ...(activas.length ? [] : [{ ok: false, critico: true, texto: 'No hay cuentas bancarias dadas de alta: créalas en Control > Conciliación bancaria (con su IBAN) para poder subir los extractos', detalle: [] }]),
    ...porCuenta.map((x) => x.pdf || x.usable ? { ok: true, critico: true, texto: x.pdf ? `Extracto PDF de ${x.cuenta.nombre} que cubra todo el periodo` : `PDF de ${x.cuenta.nombre}: se genera con los movimientos importados (listado, no el extracto oficial)`, detalle: [] }
      : { ok: false, critico: true, texto: `Extracto PDF de ${x.cuenta.nombre} que cubra todo el periodo`, detalle: [`Meses sin extracto PDF: ${mesesTxt(x.mesesSinPdf)}.`, 'Importa los movimientos en Conciliación o sube el PDF en «Extractos bancarios».'] }),
    ...porCuenta.map((x) => {
      if (x.n43) return { ok: true, critico: true, texto: `Extracto N43 de ${x.cuenta.nombre} que cubra todo el periodo`, detalle: [] };
      if (x.generable) {
        const g = x.n43gen;
        return { ok: g.fiable, critico: false, texto: `Extracto N43 de ${x.cuenta.nombre}: se genera con los ${g.movimientos} movimientos importados${g.fiable ? '' : ' (sin saldos: el saldo inicial saldrá a 0)'}`,
          detalle: g.fiable ? [`Se creará un N43 del ${fmtFecha(desde)} al ${fmtFecha(hasta)}.`, `Saldo inicial ${eur(g.saldo_inicial)} · saldo final ${eur(g.saldo_final)}.`] : ['Los movimientos importados no traen la columna de saldo, así que el saldo inicial no se conoce.', 'Sube el N43 o el PDF del banco (con su saldo) para que el N43 lleve los saldos reales.'] };
      }
      return { ok: false, critico: true, texto: `Extracto N43 de ${x.cuenta.nombre} que cubra todo el periodo`,
        detalle: [x.n43gen.error || `Meses sin N43 subido ni movimientos importados: ${mesesTxt(x.mesesSinMovs)}.`, 'Importa el extracto en Conciliación bancaria (Excel/CSV) o sube el N43 aquí y se generará solo.'] };
    }),
    { ok: lista.length > 0, critico: true, texto: `Gastos a enviar (${lista.length})`, detalle: lista.length ? [] : ['No hay gastos sin enviar en el periodo.'] },
    { ok: sinFra.length === 0, critico: true, texto: sinFra.length ? `${sinFra.length} gastos sin factura` : 'Todos los gastos tienen factura (o están marcados "sin factura")', detalle: recortar(sinFra.map(lineaGasto)) },
    { ok: sinFecha.length === 0, critico: true, texto: sinFecha.length ? `${sinFecha.length} gastos sin fecha de factura ni de pago: no entran en ningún mes` : 'Todos los gastos tienen fecha', detalle: recortar(sinFecha.map(lineaGasto)) },
    { ok: movsOtrasCuentas.length === 0, critico: true, texto: movsOtrasCuentas.length ? `${movsOtrasCuentas.length} movimientos de cuentas bancarias no activas (van en la hoja «Otras cuentas»)` : 'Todos los movimientos del banco son de cuentas activas', detalle: recortar(movsOtrasCuentas.map(lineaMov)) },
    { ok: antiguos.length === 0, critico: false, texto: antiguos.length ? `${antiguos.length} gastos sin enviar de hace más de 400 días (no se incluyen)` : 'Sin gastos antiguos sin enviar', detalle: recortar(antiguos.map(lineaGasto)) },
    { ok: ingresos.length > 0, critico: true, texto: ingresos.length ? `Facturas de ingresos del periodo (${ingresos.length})` : 'No hay facturas de ingresos del periodo (¿falta importar la facturación?)', detalle: [] },
    { ok: gViejos.length === 0, critico: false, accion: gViejos.length ? 'viejos' : null,
      texto: gViejos.length ? `${gViejos.length} gastos sin enviar de antes del trimestre en curso (${gViejosIncl.length} incluidos)` : 'Sin gastos sin enviar de trimestres anteriores',
      detalle: gViejos.length ? ['Son anteriores al trimestre en curso y NO se incluyen salvo que los confirmes (botón «Revisar…»):', ...recortar(gViejos.map((g) => `${gViejosIncl.includes(g) ? '✓ incluido · ' : ''}${lineaGasto(g)}`))] : [] },
    { ok: gEnviados.length === 0 || incluirEnviados, critico: false, info: true,
      texto: gEnviados.length ? (incluirEnviados ? `Incluidos ${gEnviados.length} gastos que ya se habían enviado` : `${gEnviados.length} gastos del periodo ya se enviaron antes y no se incluyen`) : 'Ningún gasto del periodo se había enviado ya',
      detalle: recortar(gEnviados.map((g) => `${enviado(g) && g.fiscontal_fecha ? `enviado el ${fmtFecha(g.fiscontal_fecha)} · ` : ''}${lineaGasto(g)}`)) },
    { ok: porRevisar.length === 0, critico: false, texto: porRevisar.length ? `${porRevisar.length} gastos por revisar (los subió otra persona)` : 'Ningún gasto por revisar', detalle: recortar(porRevisar.map(lineaGasto)) },
    { ok: soloEnlace.length === 0, critico: false, texto: soloEnlace.length ? `${soloEnlace.length} facturas solo como enlace (Google Drive / OneDrive): van en el listado con su enlace, no dentro del ZIP` : 'Todas las facturas van dentro del ZIP', detalle: recortar(soloEnlace.map(lineaGasto)) },
    { ok: abonosSinCobro.length === 0, critico: false, texto: abonosSinCobro.length ? `${abonosSinCobro.length} abonos / notas de crédito sin devolución enlazada en el banco (se indican en la hoja «Abonos»)` : (abonos.length ? `Abonos del envío (${abonos.length}) con su devolución enlazada` : 'Sin abonos en el envío'), detalle: recortar(abonosSinCobro.map(lineaGasto)) },
    { ok: sinPago.length === 0, critico: false, texto: sinPago.length ? `${sinPago.length} gastos sin pago en el banco (posible factura sin pagar o pago sin importar)` : 'Todos los gastos con pago en banco tienen su movimiento', detalle: recortar(sinPago.map(lineaGasto)) },
    { ok: pagosSin.length === 0, critico: false, texto: pagosSin.length ? `${pagosSin.length} pagos del banco sin factura (falta la factura o el enlace)` : (movs.length ? 'Todos los pagos del banco tienen su factura o están explicados' : 'No hay movimientos del banco importados en el periodo'), detalle: recortar(pagosSin.map(lineaMov)) },
    { ok: true, info: true, texto: comisiones.length ? `${comisiones.length} comisiones del banco sin factura (basta el extracto; la gestoría las lleva a su cuenta de comisiones)` : 'Sin comisiones del banco pendientes de factura', detalle: recortar(comisiones.map(lineaMov)) },
    { ok: ignoradosSinComentario.length === 0, critico: false, accion: ignoradosSinComentario.length ? 'conciliacion-ignorados' : null, texto: ignoradosSinComentario.length ? `${ignoradosSinComentario.length} movimientos ignorados del banco sin comentario (explícale a la gestoría qué son)` : (ignorados.length ? `Movimientos del banco sin factura, con su comentario (${ignorados.length}, hoja «Sin factura»)` : 'Sin movimientos del banco sin factura'), detalle: recortar(ignoradosSinComentario.map(lineaMov)) },
    { ok: parciales.length === 0, critico: false, texto: parciales.length ? `${parciales.length} facturas con el pago solo en parte conciliado (hoja «Conciliación»)` : 'Sin facturas con pago parcial', detalle: recortar(parciales.map((g) => `${lineaGasto(g)} · falta ${f2(restanteGasto(g, enlaces))}`)) },
    { ok: cobrosPend.length === 0, critico: false, texto: cobrosPend.length ? `${cobrosPend.length} ingresos del banco sin conciliar en el periodo` : (movs.length ? 'Ingresos del banco conciliados' : 'No hay ingresos del banco importados'), detalle: recortar(cobrosPend.map(lineaMov)) },
  ];
  const gastosPorId = new Map(gastos.map((g) => [g.id, g]));
  return { periodos: ps, periodo: ps[ps.length - 1], desde, hasta, gastosPorId, movsOtrasCuentas, gSel, gMes, gEnviados, gAnt, gViejos, gViejosIncl, lista, ingresos, movs, porCuenta, sinFra, soloEnlace, enStorage, porRevisar,
    pagosSin, comisiones, sinPago, cobrosPend, ignorados, checks, enlaces, movsPorId, enlacesPeriodo, conc, abonos, abonosSinCobro, parciales, hoy };
}

// Texto de cómo está cubierta una factura o abono en el banco: «Pagada en 2 pagos: 12/10 300,00 + 15/10 200,00», «Parcial…», «Sin conciliar»
export function estadoBanco(g, d) {
  const mios = d.enlaces.filter((e) => e.gasto_id === g.id);
  if (!mios.length) return g.check_banca ? 'Comprobado en banco (sin detalle de movimientos)' : esEfectivo(g) ? 'Efectivo / caja' : 'Sin conciliar';
  const movs = mios.map((e) => ({ e, m: d.movsPorId.get(e.movimiento_id) })).filter((x) => x.m);
  const det = movs.map((x) => `${ddmm(x.m.fecha)} ${f2(x.e.importe)}${d.enlaces.filter((z) => z.movimiento_id === x.e.movimiento_id).length > 1 ? ` (pago de ${d.enlaces.filter((z) => z.movimiento_id === x.e.movimiento_id).length} facturas, total ${f2(Math.abs(num(x.m.importe)))})` : ''}`).join(' + ');
  const pend = restanteGasto(g, d.enlaces);
  const etiqueta = esAbono(g) ? 'Devolución recibida' : movs.length > 1 ? `Pagada en ${movs.length} pagos` : 'Pagada';
  return pend > 0.009 ? `PARCIAL (falta ${f2(pend)}): ${det}` : `${etiqueta}: ${det}`;
}

// ---------- hojas ----------
const r2 = (n) => Math.round(n * 100) / 100;
const nombreCuentaDe = (d, m) => d.porCuenta.find((x) => x.cuenta.id === m.cuenta_id)?.cuenta.nombre || '';
const empresaG = (g) => `${g.empresa || ''}${g.factura_nr ? ` ${g.factura_nr}` : ''}`;
const nombreCat = (ctx, g) => ctx.state.taxonomia.find((c) => c.id === g.categoria_id);
const nombreSub = (ctx, g) => nombreCat(ctx, g)?.subcategorias.find((s) => s.id === g.subcategoria_id);

// Conciliación gasto-pago en una sola hoja, con las faltas resaltadas: amarillo = pago sin factura, rojo = gasto sin pago, gris = explicado / efectivo
export function hojaGastoPago(d) {
  const cab = ['Situación', 'Pago en el banco', 'Importe pagado', 'Factura', 'Importe factura', 'Pendiente de la factura', 'Comentario'];
  // las filas se montan con el esquema largo y al final se juntan en 7 columnas (caben en una página apaisada)
  // pago del banco primero y, a su lado, la factura a la que pertenece
  const corta = (f) => [f[0], [[f[5] ? fmtFecha(f[5]) : '', f[6]].filter(Boolean).join(' · '), f[7]].filter(Boolean).join('\n'), f[8], [[f[1] ? fmtFecha(f[1]) : '', f[2]].filter(Boolean).join(' · '), f[3]].filter(Boolean).join('\n'), f[4], f[9], f[10]];
  const grupos = { pagoSinFra: [], gastoSinPago: [], abonoSinCobro: [], parcial: [], ok: [], caja: [], comision: [], explicado: [], archivado: [] };
  for (const m of d.pagosSin.slice().sort((a, b) => a.fecha.localeCompare(b.fecha))) grupos.pagoSinFra.push([['FALTA FACTURA: pago del banco sin gasto', '', '', '', '', m.fecha, nombreCuentaDe(d, m), m.concepto || '', Math.abs(num(m.importe)), '', m.notas || ''], 'amarillo']);
  for (const g of d.sinPago.slice().sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)))) grupos.gastoSinPago.push([['FALTA PAGO: gasto sin pago en el banco', g.fecha_factura || '', empresaG(g), g.concepto || '', num(g.cantidad), '', '', '', '', num(g.cantidad), g.comentarios || ''], 'rojo']);
  for (const g of d.abonosSinCobro.slice().sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)))) grupos.abonoSinCobro.push([['FALTA DEVOLUCIÓN: abono sin ingreso en el banco', fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), '', '', '', '', restanteGasto(g, d.enlaces), g.comentarios || ''], 'rojo']);
  for (const g of d.parciales) grupos.parcial.push([['PARCIAL: factura pagada solo en parte', g.fecha_factura || '', empresaG(g), g.concepto || '', num(g.cantidad), '', '', estadoBanco(g, d), asignadoGasto(g, d.enlaces), restanteGasto(g, d.enlaces), g.comentarios || ''], 'amarillo']);
  const sinParciales = d.conc.filas.filter((x) => !(Math.abs(x.pendienteGasto) > 0.009));
  for (const x of sinParciales.slice().sort((a, b) => a.m.fecha.localeCompare(b.m.fecha))) {
    const completo = Math.abs(x.pendienteMov) <= 0.009;
    grupos.ok.push([[x.situacion, x.g.fecha_factura || '', empresaG(x.g), x.g.concepto || '', num(x.g.cantidad), x.m.fecha, nombreCuentaDe(d, x.m), x.m.concepto || '', x.importe, x.pendienteGasto, ''], completo ? 'verde' : 'amarillo']);
  }
  for (const g of d.lista.filter((x) => esEfectivo(x) && num(x.cantidad) > 0)) grupos.caja.push([['Efectivo / caja (no pasa por el banco)', g.fecha_factura || '', empresaG(g), g.concepto || '', num(g.cantidad), g.fecha_pago || '', '', '', '', '', g.comentarios || ''], 'gris']);
  if (d.comisiones.length) {
    const cs = d.comisiones.slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
    const total = r2(cs.reduce((t, m) => t + Math.abs(num(m.importe)), 0));
    const desglose = cs.map((m) => `${ddmm(m.fecha)} ${f2(Math.abs(num(m.importe)))}`).join(' · ');
    grupos.comision.push([{ directo: ['Comisiones del banco (basta el extracto)', `${cs.length} comisiones: ${desglose}`, total, '', '', '', ''] }, 'gris']);
  }
  for (const m of d.ignorados.slice().sort((a, b) => a.fecha.localeCompare(b.fecha))) grupos.explicado.push([['Sin factura, explicado', '', '', '', '', m.fecha, nombreCuentaDe(d, m), m.concepto || '', Math.abs(num(m.importe)), '', m.notas || '(sin comentario)'], 'gris']);
  for (const g of d.lista.filter((x) => x.abono_cerrado)) grupos.archivado.push([['Archivado sin pago en el banco', g.fecha_factura || '', empresaG(g), g.concepto || '', num(g.cantidad), '', '', '', '', '', g.abono_cerrado_nota || '(sin comentario)'], 'gris']);
  // Control de que no se quede nada por el camino: cada gasto del envío y cada salida del banco del periodo tiene que haber salido en alguna fila de arriba
  const usadosG = new Set(), usadosM = new Set();
  for (const g of [...d.sinPago, ...d.abonosSinCobro, ...d.parciales, ...d.lista.filter((x) => esEfectivo(x) && num(x.cantidad) > 0), ...d.lista.filter((x) => x.abono_cerrado)]) usadosG.add(g.id);
  for (const m of [...d.pagosSin, ...d.comisiones, ...d.ignorados]) usadosM.add(m.id);
  for (const x of d.conc.filas) { usadosG.add(x.g.id); usadosM.add(x.m.id); }
  for (const g of d.parciales) for (const e of d.enlaces) if (e.gasto_id === g.id) usadosM.add(e.movimiento_id);
  const sinClasif = [];
  for (const g of d.lista.filter((x) => num(x.cantidad) !== 0 && !usadosG.has(x.id)).sort((a, b) => fechaGasto(a).localeCompare(fechaGasto(b)))) sinClasif.push([['REVISAR: gasto que no encaja en ninguna situación', g.fecha_factura || '', empresaG(g), g.concepto || '', num(g.cantidad), g.fecha_pago || '', '', g.check_banca ? 'Marcado como comprobado en el banco, sin movimiento enlazado' : '', '', '', g.comentarios || ''], 'rojo']);
  for (const m of d.movs.filter((x) => num(x.importe) < 0 && x.estado !== 'ignorado' && !usadosM.has(x.id)).sort((a, b) => a.fecha.localeCompare(b.fecha))) sinClasif.push([['REVISAR: salida del banco que no encaja en ninguna situación', '', '', '', '', m.fecha, nombreCuentaDe(d, m), m.concepto || '', Math.abs(num(m.importe)), '', m.notas || (m.estado === 'conciliado' ? 'Conciliado por otra vía (remesa, devolución…)' : '')], 'rojo']);
  grupos.sinClasificar = sinClasif;
  const filas = [cab], fondos = [null];
  for (const k of ['pagoSinFra', 'gastoSinPago', 'abonoSinCobro', 'parcial', 'sinClasificar', 'ok', 'caja', 'comision', 'explicado', 'archivado']) for (const [f, fondo] of grupos[k]) { filas.push(f.directo || corta(f)); fondos.push(fondo); }
  if (filas.length === 1) filas.push(['Sin gastos ni pagos en este periodo']);
  const nGastos = d.lista.filter((x) => num(x.cantidad) !== 0).length, nSal = d.movs.filter((x) => num(x.importe) < 0 && x.estado !== 'ignorado').length;
  const nGsin = sinClasif.filter((r) => /^REVISAR: gasto/.test(r[0][0])).length, nMsin = sinClasif.length - nGsin;
  filas.push([], ['CONTROL', `Gastos del envío: ${nGastos}\n${nGsin ? `SIN CLASIFICAR: ${nGsin}` : 'Todos clasificados'}`, '', `Salidas del banco: ${nSal}\n${nMsin ? `SIN CLASIFICAR: ${nMsin}` : 'Todas clasificadas'}`]);
  fondos.push(null, nGsin || nMsin ? 'rojo' : 'verde');
  return { nombre: 'Gasto - Pago', filas, fondos, sinClasificar: sinClasif.length, cuentas: { pagoSinFra: grupos.pagoSinFra.length, gastoSinPago: grupos.gastoSinPago.length, abonoSinCobro: grupos.abonoSinCobro.length, parcial: grupos.parcial.length } };
}

// Excel del banco: un libro por cuenta con TODOS los movimientos del periodo en orden cronológico (el orden dentro del día sale de la cadena de saldos),
// con su saldo, si están conciliados y con qué factura. Más una hoja de control (movimientos y totales que deben coincidir con el N43).
// Listado de movimientos de una cuenta en PDF (generado por la app; no es el extracto oficial del banco). Orden cronológico con saldos.
export function pdfExtracto(d, x) {
  const movs = d.movs.filter((m) => m.cuenta_id === x.cuenta.id);
  const exIni = x.extractos.find((e) => e.fecha_desde === d.desde && e.saldo_inicial != null);
  const ord = ordenarConSaldos(movs, exIni ? exIni.saldo_inicial : null);
  const fmt = (n) => (Math.round(num(n) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const entra = r2(movs.filter((m) => num(m.importe) > 0).reduce((s, m) => s + num(m.importe), 0)), sale = r2(movs.filter((m) => num(m.importe) < 0).reduce((s, m) => s - num(m.importe), 0));
  const cab = [{ negrita: `MOVIMIENTOS DE ${x.cuenta.nombre}`.toUpperCase() }, `IBAN ${x.cuenta.iban || '-'}`, `Periodo ${fmtFecha(d.desde)} a ${fmtFecha(d.hasta)}`, 'Listado generado desde los movimientos importados (no es el extracto oficial del banco).', ''];
  const tit = { negrita: `${'FECHA'.padEnd(11)}${'CONCEPTO'.padEnd(52)}${'IMPORTE'.padStart(13)}${'SALDO'.padStart(14)}` };
  const filas = ord.ordenados.map((m) => {
    const conc = String(m.concepto || '').replace(/\s+/g, ' ').trim();
    const trozos = conc.match(/.{1,50}/g) || [''];
    const sd = m.saldo === null || m.saldo === undefined || m.saldo === '' ? '' : fmt(m.saldo);
    return trozos.map((t, i) => i === 0 ? `${fmtFecha(m.fecha).padEnd(11)}${t.padEnd(52)}${fmt(m.importe).padStart(13)}${sd.padStart(14)}` : `${''.padEnd(11)}${t}`);
  }).flat();
  const pie = ['', { negrita: `Saldo inicial ${ord.saldo_inicial === null ? '(desconocido)' : fmt(ord.saldo_inicial)}  Entradas ${fmt(entra)}  Salidas -${fmt(sale)}` }, { negrita: `Saldo final ${ord.saldo_inicial === null ? '(desconocido)' : fmt(r2(ord.saldo_inicial + entra - sale))}  Movimientos ${movs.length}` }];
  const todas = [tit, ...filas, ...pie], porPag = 70, paginas = [];
  let i = 0; while (i < todas.length || !paginas.length) { const primera = !paginas.length, cuerpo = todas.slice(i, i + (primera ? porPag - cab.length : porPag - 1)); paginas.push(primera ? [...cab, ...cuerpo] : [tit, ...cuerpo]); i += cuerpo.length; if (!cuerpo.length) break; }
  return crearPdf(paginas, { titulo: `${x.cuenta.nombre} ${d.desde} a ${d.hasta}` });
}

export function hojasBanco(d) {
  const nombreG = (g) => (g ? `${g.empresa || ''}${g.factura_nr ? ` ${g.factura_nr}` : ''}` : '');
  const factura = (m) => d.enlaces.filter((e) => e.movimiento_id === m.id).map((e) => nombreG(d.gastosPorId.get(e.gasto_id))).filter(Boolean).join(' + ') || (m.gasto_id ? nombreG(d.gastosPorId.get(m.gasto_id)) : '');
  const cab = ['Fecha', 'Fecha valor', 'Concepto', 'Importe', 'Saldo', 'Estado', 'Factura enlazada', 'Comentario'];
  const libro = (nombre, movs, saldoInicial, extra) => {
    const ord = ordenarConSaldos(movs, saldoInicial);
    const filas = [cab, ...ord.ordenados.map((m) => [m.fecha, m.fecha_valor || '', m.concepto || '', num(m.importe), m.saldo === null || m.saldo === undefined || m.saldo === '' ? '' : num(m.saldo), m.estado || '', factura(m), m.notas || ''])];
    const entra = r2(movs.filter((m) => num(m.importe) > 0).reduce((s, m) => s + num(m.importe), 0)), sale = r2(movs.filter((m) => num(m.importe) < 0).reduce((s, m) => s - num(m.importe), 0));
    filas.push([], ['', '', 'TOTAL ENTRADAS', entra], ['', '', 'TOTAL SALIDAS', -sale], ['', '', 'MOVIMIENTOS', movs.length]);
    const control = [['Cuenta', 'Periodo', 'Movimientos', 'Entradas', 'Salidas', 'Saldo inicial', 'Saldo final', 'Saldos reales', ...(extra ? ['N43: movimientos', 'N43: debe', 'N43: haber', 'Coincide con el N43'] : [])],
      [nombre, `${d.desde} a ${d.hasta}`, movs.length, entra, -sale, ord.saldo_inicial ?? '', ord.saldo_inicial === null ? '' : r2(ord.saldo_inicial + entra - sale), ord.exacto ? 'Sí' : 'No (saldo no conocido o no encadena)', ...(extra || [])]];
    return { nombre, hojas: [{ nombre: 'Movimientos', filas }, { nombre: 'Control', filas: control }], movimientos: movs.length };
  };
  const libros = d.porCuenta.map((x) => {
    const movs = d.movs.filter((m) => m.cuenta_id === x.cuenta.id);
    const g = x.n43gen;
    const extra = g && !g.error ? [g.movimientos, g.total_debe, g.total_haber, g.movimientos === movs.length && Math.abs(g.total_haber - r2(movs.filter((m) => num(m.importe) > 0).reduce((s, m) => s + num(m.importe), 0))) < 0.005 ? 'Sí' : 'NO: revisar'] : null;
    const exIni = x.extractos.find((e) => e.fecha_desde === d.desde && e.saldo_inicial != null);
    return libro(x.cuenta.nombre, movs, exIni ? exIni.saldo_inicial : null, extra);
  });
  const otras = libro('Otras cuentas', d.movsOtrasCuentas, null, null);
  if (otras.movimientos) libros.push(otras);
  return libros;
}

// Primera hoja de Ingresos: el total de facturas emitidas (lo que necesita la gestoría), su desglose y un glosario
export function hojaResumenIngresos(d) {
  const r2l = (n) => Math.round(n * 100) / 100;
  const suma = (l, k) => r2l(l.reduce((t, f) => t + num(f[k]), 0));
  const linea = (nom, l, nota = '') => [nom, l.length, suma(l, 'importe'), suma(l, 'iva'), suma(l, 'total'), nota];
  const fa = d.ingresos;
  const filas = [['Concepto', 'Facturas', 'Base', 'IVA', 'Total', 'Qué significa']], fondos = [null];
  const add = (f, fondo = null) => { filas.push(f); fondos.push(fondo); };
  const num0 = fa.map((f) => String(f.num_factura || '')).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  add(linea(`TOTAL FACTURAS EMITIDAS · ${nombreSeleccion(d.periodos)}`, fa, num0.length ? `De la factura ${num0[0]} a la ${num0[num0.length - 1]}. Es la cifra que necesita la gestoría; el listado completo está en la hoja «Facturas emitidas»` : 'Sin facturas en el periodo'), 'verde');
  add([]);
  add(['Por método de pago', '', '', '', '', ''], 'gris');
  const porMetodo = new Map(); for (const f of fa) { const k = f.metodo_pago || 'Sin método'; (porMetodo.get(k) || porMetodo.set(k, []).get(k)).push(f); }
  for (const [k, l] of [...porMetodo.entries()].sort((a, b) => suma(b[1], 'total') - suma(a[1], 'total'))) add(linea(`   ${k}`, l));
  if (d.periodos.length > 1) {
    add([]); add(['Por mes', '', '', '', '', ''], 'gris');
    for (const p of d.periodos) add(linea(`   ${nombrePeriodo(p)}`, fa.filter((f) => String(f.fecha_operacion || f.fecha_pago || '').slice(0, 7) === p)));
  }
  add([]); add(['Cobro', '', '', '', '', ''], 'gris');
  add(linea('   Cobradas (con fecha de pago)', fa.filter((f) => f.fecha_pago)));
  const pend = fa.filter((f) => !f.fecha_pago); add(linea('   Pendientes de cobro', pend), pend.length ? 'amarillo' : null);
  add([]); add(['Glosario', '', '', '', '', ''], 'gris');
  for (const [t, x] of [['Base', 'Importe de la factura sin IVA'], ['IVA', 'Impuesto de la factura (la formación reglada está exenta, por eso muchas facturas no llevan IVA)'], ['Total', 'Base + IVA: lo que paga el cliente'], ['Fecha operación', 'Día al que corresponde el servicio facturado (mes de la mensualidad)'], ['Fecha pago', 'Día en que se cobró el recibo'], ['Método de pago', 'Tarjeta (TPV), Transferencia, Efectivo o Domiciliación'], ['Comparación Banco vs Facturación vs Pagos reales', 'Hojas siguientes: cuadran lo facturado con lo que dicen los alumnos que han pagado y con lo que entra en el banco']]) add([`   ${t}`, '', '', '', '', x]);
  return { nombre: 'Resumen', filas, fondos };
}

// Hojas del paquete
export function hojasPaquete(d, ctx) {
  const centro = (id) => ctx.tituloCentro?.(ctx.state.centros.find((c) => c.id === id)?.nombre || '') || '';
  const marca = (g) => (d.gViejosIncl.includes(g) ? 'Sí (anterior al trimestre)' : d.gAnt.includes(g) ? 'Sí' : '');
  const varios = (ctx.state.centros || []).length > 1;
  const factura = (g) => g.sin_factura ? 'Sin factura' : esGastoComision(g) && !String(g.link_factura || '').trim() ? 'Comisión (extracto)' : /^(storage|od):/.test(String(g.link_factura || '')) ? 'En el ZIP' : (g.link_factura || 'FALTA');
  const mesContable = (g) => (fechaGasto(g).slice(0, 7) !== String(g.fecha_factura || '').slice(0, 7) && g.fecha_factura ? `Contabilizado en ${capitalizar(NOMBRES_MES[Number(fechaGasto(g).slice(5, 7)) - 1] || '')} ${fechaGasto(g).slice(0, 4)}` : '');
  const gastos = [['Fecha factura', 'Empresa', 'Nº factura', 'Concepto', 'Categoría', 'Importe', 'Pago en el banco', 'Centro', 'Notas'],
    ...d.lista.map((g) => [g.fecha_factura || fechaGasto(g), g.empresa || '', g.factura_nr || '', g.concepto || '', nombreCat(ctx, g)?.nombre || g.categoria_texto || '', num(g.cantidad),
      `${fechaPagoGasto(g) ? `${fmtFecha(fechaPagoGasto(g))}${g.metodo_pago ? ` · ${g.metodo_pago}` : ''}\n` : ''}${estadoBanco(g, d)}`,
      varios ? centro(g.centro_id) : '',
      [`Factura: ${factura(g)}`, vencimientoNomina(g) ? `${/irpf/i.test(g.subcategoria_texto || '') ? 'IRPF trimestral' : 'Seguridad Social a mes vencido'}: se paga el ${fmtFecha(vencimientoNomina(g))}` : '', esAbono(g) ? 'ABONO / NOTA DE CRÉDITO (importe negativo)' : '', mesContable(g), marca(g) ? `Mes anterior sin enviar${d.gViejosIncl.includes(g) ? ' (anterior al trimestre)' : ''}` : '', g.comentarios || ''].filter(Boolean).join('\n')])];
  if (!varios) for (const f of gastos) f.splice(7, 1); // un solo centro: sin columna Centro
  const fondosGastos = [null, ...d.lista.map((g) => (faltaFactura(g) ? 'rojo' : d.sinPago.includes(g) ? 'amarillo' : null))];
  gastos.push([], ['', '', '', '', 'TOTAL', d.lista.reduce((s, g) => s + num(g.cantidad), 0)]);
  const ingresos = [['Nº factura', 'Nº recibo', 'Fecha operación', 'Fecha pago', 'Alumno', 'Centro', 'Descripción', 'Método de pago', 'Base', 'IVA', 'Total'],
    ...d.ingresos.map((f) => [f.num_factura || '', f.num_recibo || '', f.fecha_operacion || '', f.fecha_pago || '', f.alumno || '', f.centro || '', f.descripcion || '', f.metodo_pago || '', num(f.importe), num(f.iva), num(f.total)])];
  ingresos.push([], ['', '', '', '', '', '', '', 'TOTAL', d.ingresos.reduce((s, f) => s + num(f.importe), 0), d.ingresos.reduce((s, f) => s + num(f.iva), 0), d.ingresos.reduce((s, f) => s + num(f.total), 0)]);
  const cobrado = r2(d.ingresos.filter((f) => f.fecha_pago).reduce((s, f) => s + num(f.total), 0));
  const bancoIn = r2(d.movs.filter((m) => num(m.importe) > 0 && m.estado !== 'ignorado').reduce((s, m) => s + num(m.importe), 0));
  const enPeriodo = (f) => f && d.periodos.includes(f.slice(0, 7));
  // pagado en el periodo: lo que salió del banco en esas fechas según los movimientos enlazados; si el gasto no está enlazado, por su fecha de pago
  const pagadoEnPeriodo = (g) => {
    const mios = d.enlaces.filter((e) => e.gasto_id === g.id);
    if (!mios.length) return enPeriodo(g.fecha_pago) ? num(g.cantidad) : 0;
    const signo = num(g.cantidad) < 0 ? -1 : 1;
    return mios.reduce((t, e) => t + (enPeriodo(d.movsPorId.get(e.movimiento_id)?.fecha) ? signo * Math.abs(num(e.importe)) : 0), 0);
  };
  const pagadoGastos = r2(d.gSel.reduce((s, g) => s + pagadoEnPeriodo(g), 0));
  const traspIn = r2(d.movs.filter((m) => num(m.importe) > 0 && m.estado === 'ignorado').reduce((s, m) => s + num(m.importe), 0));
  const traspOut = r2(-d.movs.filter((m) => num(m.importe) < 0 && m.estado === 'ignorado').reduce((s, m) => s + num(m.importe), 0));
  const nominas = r2(d.gSel.filter(esNomina).reduce((s, g) => s + num(g.cantidad), 0));
  const bancoOut = r2(-d.movs.filter((m) => num(m.importe) < 0 && m.estado !== 'ignorado').reduce((s, m) => s + num(m.importe), 0));
  const facturasGasto = r2(d.gSel.reduce((s, g) => s + num(g.cantidad), 0));
  const balance = [['Concepto', 'Importe', 'Nota'],
    ['Cobrado según facturación (total de recibos pagados)', cobrado, ''],
    ['Entradas en los bancos (sin traspasos entre cuentas)', bancoIn, 'Cobros reales. Los traspasos entre tus cuentas no cuentan'],
    ...(traspIn ? [['   Traspasos recibidos de otras cuentas (no son ingresos)', traspIn, 'Marcados como ignorados en Conciliación']] : []),
    ['Diferencia cobrado - banco', r2(cobrado - bancoIn), 'Efectivo, TPV que entra otro mes, etc.'],
    ...[['tpv', 'Tarjeta', 'TPV'], ['transferencia', 'Transferencia', 'Transferencias']].flatMap(([t, met, nom]) => {
      const b = r2(d.movs.filter((m) => tipoCobro(m) === t && m.estado !== 'ignorado').reduce((s, m) => s + num(m.importe), 0));
      const c = r2(d.ingresos.filter((f) => f.fecha_pago && f.metodo_pago === met).reduce((s, f) => s + num(f.total), 0));
      return [[`   ${nom}: cobrado en el banco`, b, 'Total del periodo (conciliado por total)'], [`   ${nom}: cobrado según CRM Franquicia`, c, ''], [`   ${nom}: diferencia banco - CRM Franquicia`, r2(b - c), Math.abs(b - c) < 0.005 ? 'Coincide' : 'Revisar']];
    }),
    [],
    ['Gastos del periodo (por fecha de factura)', facturasGasto, `${d.gSel.length} facturas · lo que corresponde al periodo, se haya pagado ya o no`],
    ['   de los cuales nóminas', nominas, ''],
    ['Gastos pagados dentro del periodo', pagadoGastos, 'Según el pago conciliado en el banco (o la fecha de pago si no está enlazado)'],
    ['   Facturas del periodo que se pagan después', r2(facturasGasto - pagadoGastos), 'Aún sin pago en el banco o pagadas otro mes. La Seguridad Social se paga a mes vencido (día 30 del mes siguiente) y el IRPF cada trimestre'],
    ['Salidas en los bancos (sin traspasos entre cuentas)', bancoOut, ''],
    ...(traspOut ? [['   Traspasos enviados a otras cuentas (no son gastos)', traspOut, 'Marcados como ignorados en Conciliación']] : []),
    ['Diferencia pagado según gastos - salidas del banco', r2(pagadoGastos - bancoOut), 'Pagos en efectivo, cargos sin factura, pagos de meses anteriores, etc.'],
    [],
    ['Facturas de ingresos del periodo (total)', r2(d.ingresos.reduce((s, f) => s + num(f.total), 0)), `${d.ingresos.length} facturas`],
    ['Resultado (ingresos - gastos)', r2(d.ingresos.reduce((s, f) => s + num(f.total), 0) - facturasGasto), ''],
    [],
    ['Cuenta', 'Saldo inicial', 'Saldo final', 'Extractos (desde - hasta)'],
    ...d.porCuenta.map((x) => [x.cuenta.nombre, x.extractos[0]?.saldo_inicial ?? '', x.extractos[0]?.saldo_final ?? '', x.extractos.map((e) => `${e.fecha_desde} a ${e.fecha_hasta}${e.archivo_pdf ? ' PDF' : ''}${e.archivo_n43 ? ' N43' : ''}`).join(' · ') || 'FALTA'])];
  const banco = [['Fecha', 'Cuenta', 'Concepto', 'Importe', 'Estado', 'Comentario'], ...d.movs.map((m) => [m.fecha, nombreCuentaDe(d, m), m.concepto || '', num(m.importe), m.estado || '', m.notas || ''])];
  // movimientos del banco que no se enlazan con ninguna factura (traspasos entre cuentas, pagos sin factura…) con la explicación escrita en Conciliación
  const ignorados = [['Fecha', 'Cuenta', 'Concepto del banco', 'Importe', 'Situación', 'Comentario'], ...d.ignorados.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).map((m) => [m.fecha, nombreCuentaDe(d, m), m.concepto || '', num(m.importe), m.estado === 'ignorado' ? 'Ignorado (no cuenta)' : 'Conciliado sin factura', m.notas || '(sin comentario)'])];
  if (!d.ignorados.length) ignorados.push(['Sin movimientos sin factura en este periodo']);
  const cab = ['Situación', 'Movimiento del banco', 'Importe del movimiento', 'Factura', 'Importe de la factura', 'Cubierto por este movimiento', 'Pendiente de la factura', 'Pendiente del movimiento'];
  const fila = (x) => [x.situacion, `${fmtFecha(x.m.fecha)} · ${nombreCuentaDe(d, x.m)}\n${x.m.concepto || ''}`, num(x.m.importe), `${empresaG(x.g)}\n${x.g.concepto || ''}`, num(x.g.cantidad), x.importe, x.pendienteGasto, x.pendienteMov];
  const porFecha = (l) => l.slice().sort((a, b) => a.m.fecha.localeCompare(b.m.fecha)).map(fila);
  const conciliacion = [cab, ...porFecha(d.conc.filas)];
  if (!d.conc.filas.length) conciliacion.push(['Sin movimientos enlazados en este periodo']);
  const abonos = [['Fecha', 'Empresa / nº factura', 'Concepto', 'Importe (negativo)', 'Devolución cobrada', 'Pendiente de cobrar', 'Movimientos del banco'],
    ...d.abonos.map((g) => [fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), asignadoGasto(g, d.enlaces), restanteGasto(g, d.enlaces), estadoBanco(g, d)])];
  if (!d.abonos.length) abonos.push(['Sin abonos ni notas de crédito en este envío']);
  const variosPagos = [cab, ...porFecha(d.conc.variosPagos)], variosFacturas = [cab, ...porFecha(d.conc.variosFacturas)];
  return { gastos, fondosGastos, ingresos, resumenIngresos: hojaResumenIngresos(d), balance, banco, ignorados, conciliacion, abonos, variosPagos, variosFacturas, gastoPago: hojaGastoPago(d) };
}

// Lo que una gestoría querría ver de un vistazo: cifras clave, gastos por categoría, proveedores (NIF y 347), alertas y cuadre de bancos
export const LIMITE_347 = 3005.06;
export function hojasResumen(d, ctx, todosGastos) {
  const gp = hojaGastoPago(d);
  const totalGastos = r2(d.lista.reduce((s, g) => s + num(g.cantidad), 0));
  const baseIng = r2(d.ingresos.reduce((s, f) => s + num(f.importe), 0)), ivaIng = r2(d.ingresos.reduce((s, f) => s + num(f.iva), 0)), totIng = r2(d.ingresos.reduce((s, f) => s + num(f.total), 0));
  const metodos = [...new Set(d.ingresos.filter((f) => f.fecha_pago).map((f) => f.metodo_pago || '(sin método)'))].sort();
  const faltas = d.checks.filter((c) => !c.ok && !c.info);
  const resumen = [['Concepto', 'Valor', 'Nota'],
    ['Periodo del envío', nombreSeleccion(d.periodos), `${fmtFecha(d.desde)} – ${fmtFecha(d.hasta)}`],
    ['Gastos incluidos (nº)', d.lista.length, `${d.gMes.length} del periodo${d.gAnt.length ? ` + ${d.gAnt.length} de meses anteriores sin enviar` : ''}${d.gEnviados.length && !d.gMes.some(enviado) ? ` · ${d.gEnviados.length} ya enviados antes no se incluyen` : ''}`],
    ['Gastos incluidos (importe)', totalGastos, 'Facturas y nóminas; los abonos restan'],
    ['Facturas de ingresos (nº)', d.ingresos.length, ''],
    ['Ingresos: base', baseIng, ''], ['Ingresos: IVA', ivaIng, ivaIng === 0 ? 'Sin IVA repercutido en el periodo' : ''], ['Ingresos: total', totIng, ''],
    ...metodos.map((m) => [`   Cobrado por ${m}`, r2(d.ingresos.filter((f) => f.fecha_pago && (f.metodo_pago || '(sin método)') === m).reduce((s, f) => s + num(f.total), 0)), '']),
    [],
    ['Gastos sin factura', d.sinFra.length, d.sinFra.length ? 'Resaltados en rojo en «Gastos»' : ''],
    ['Gastos sin pago en el banco', d.sinPago.length, d.sinPago.length ? 'Resaltados en rojo en «Conciliacion bancaria»' : ''],
    ['Pagos del banco sin factura', d.pagosSin.length, d.pagosSin.length ? 'Resaltados en amarillo en «Conciliacion bancaria»' : ''],
    ['Abonos sin devolución cobrada', d.abonosSinCobro.length, ''],
    [],
    ['Cuenta bancaria', 'Saldo inicial', 'Entradas', 'Salidas', 'Saldo final calculado', 'Saldo final del extracto', 'Diferencia', 'Nota'],
    ...d.porCuenta.map((x) => {
      const g = x.n43gen;
      if (g.error) return [x.cuenta.nombre, '', '', '', '', '', '', g.error];
      const dif = x.saldoExtracto === null ? '' : r2(g.saldo_final - x.saldoExtracto);
      return [x.cuenta.nombre, g.saldo_inicial, g.total_haber, g.total_debe, g.saldo_final, x.saldoExtracto ?? '', dif, !g.movimientos ? 'Sin movimientos importados' : !g.fiable ? 'Saldo inicial desconocido (se supone 0)' : dif === '' ? 'Sin saldo de extracto para comparar' : Math.abs(dif) < 0.005 ? 'Cuadra con el extracto' : 'NO CUADRA con el extracto'];
    }),
    [],
    ['Avisos pendientes', faltas.length, ''], ...faltas.map((c) => [`   ${c.critico ? '✗' : '!'} ${c.texto}`, '', ''])];
  // gastos por categoría y subcategoría
  const porCat = new Map();
  for (const g of d.lista) {
    const c = nombreCat(ctx, g)?.nombre || g.categoria_texto || '(sin categoría)', s = nombreSub(ctx, g)?.nombre || g.subcategoria_texto || '';
    const k = `${c}|${s}`; const x = porCat.get(k) || { c, s, n: 0, total: 0 }; x.n++; x.total += num(g.cantidad); porCat.set(k, x);
  }
  const nota = (s) => (/irpf/i.test(s) ? 'Retenciones de IRPF' : /seguridad social|^ss\b/i.test(normalizar(s)) ? 'Seguridad Social' : /nomin/i.test(normalizar(s)) ? 'Nóminas' : /autonomo/i.test(normalizar(s)) ? 'Cuota de autónomo' : '');
  const categorias = [['Categoría', 'Subcategoría', 'Nº', 'Importe', 'Nota'], ...[...porCat.values()].sort((a, b) => a.c.localeCompare(b.c) || a.s.localeCompare(b.s)).map((x) => [x.c, x.s, x.n, r2(x.total), nota(`${x.c} ${x.s}`)]), [], ['TOTAL', '', d.lista.length, totalGastos]];
  // proveedores: nº de facturas en el envío, acumulado del año, NIF y límite de la declaración anual de operaciones con terceros
  const anio = d.hasta.slice(0, 4);
  const clave = (g) => (g.nif ? `nif:${String(g.nif).replace(/\s/g, '').toUpperCase()}` : `emp:${normalizar(g.empresa || '')}`);
  const acum = new Map();
  for (const g of todosGastos) if (fechaGasto(g).slice(0, 4) === anio && fechaGasto(g) <= d.hasta) acum.set(clave(g), r2((acum.get(clave(g)) || 0) + num(g.cantidad)));
  const prov = new Map();
  for (const g of d.lista) { const k = clave(g); const x = prov.get(k) || { empresa: g.empresa || '(sin empresa)', nif: '', n: 0, total: 0, k }; x.n++; x.total += num(g.cantidad); if (g.nif) x.nif = g.nif; prov.set(k, x); }
  const provs = [...prov.values()].sort((a, b) => (acum.get(b.k) || 0) - (acum.get(a.k) || 0));
  const proveedores = [['Empresa', 'NIF', 'Facturas en el envío', 'Importe en el envío', `Acumulado ${anio}`, 'Aviso'], ...provs.map((x) => [x.empresa, x.nif || '', x.n, r2(x.total), acum.get(x.k) || 0, [!x.nif ? 'Falta NIF' : '', Math.abs(acum.get(x.k) || 0) > LIMITE_347 ? `Supera ${LIMITE_347.toFixed(2).replace('.', ',')} €: declaración anual de operaciones con terceros (347)` : ''].filter(Boolean).join(' · ')])];
  const fondosProv = [null, ...provs.map((x) => (!x.nif ? 'amarillo' : Math.abs(acum.get(x.k) || 0) > LIMITE_347 ? 'gris' : null))];
  // alertas
  const alertas = [['Alerta', 'Fecha', 'Empresa / nº factura', 'Concepto', 'Importe', 'Detalle']];
  const fondosAl = [null];
  for (const g of d.lista.filter((x) => esEfectivo(x) && Math.abs(num(x.cantidad)) > 1000)) { alertas.push(['Pago en efectivo de más de 1.000 €', fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), 'Revisar con la gestoría: los pagos en efectivo de esa cuantía entre empresarios tienen límite legal']); fondosAl.push('rojo'); }
  const porFactura = new Map();
  // duplicada = misma empresa, mismo nº de factura (con algún número, no una etiqueta tipo «Sueldos noviembre») e MISMO importe; las nóminas no cuentan
  for (const g of todosGastos) if (g.factura_nr && /\d/.test(g.factura_nr) && !esNomina(g) && num(g.cantidad) > 0 && fechaGasto(g).slice(0, 4) >= String(Number(anio) - 1)) { const k = `${normalizar(g.empresa || '')}|${normalizar(g.factura_nr)}|${num(g.cantidad).toFixed(2)}`; porFactura.set(k, [...(porFactura.get(k) || []), g]); }
  const ids = new Set(d.lista.map((g) => g.id));
  for (const gs of porFactura.values()) if (gs.length > 1 && gs.some((g) => ids.has(g.id))) for (const g of gs.filter((x) => ids.has(x.id))) { alertas.push(['Posible factura duplicada (misma empresa, nº e importe)', fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), `Aparece ${gs.length} veces`]); fondosAl.push('amarillo'); }
  for (const g of d.gViejosIncl) { alertas.push(['Gasto anterior al trimestre en curso', fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), 'Incluido a petición: no se había enviado antes']); fondosAl.push('gris'); }
  for (const g of d.sinFra) { alertas.push(['Gasto sin factura', fechaGasto(g), empresaG(g), g.concepto || '', num(g.cantidad), g.comentarios || '']); fondosAl.push('rojo'); }
  if (alertas.length === 1) alertas.push(['Sin alertas']);
  return { resumen, categorias, proveedores, fondosProv, alertas, fondosAl, gastoPago: gp };
}

// ---------- texto del LEEME ----------
export function textoLeeme({ d, nombre, etiqueta, envios = [], notas = [], faltan = [], errores = [], hoy = hoyISO() }) {
  const lineas = [`Envío a la gestoría · ${nombre}`, `Preparado el ${fmtFecha(hoy)}`, ''];
  const notasEnvio = d.periodos.map((p) => ({ p, n: envios.find((e) => e.periodo === p)?.notas })).filter((x) => x.n);
  if (notasEnvio.length) lineas.push('NOTAS DEL ENVÍO', ...notasEnvio.map((x) => (d.periodos.length > 1 ? `${nombrePeriodo(x.p)}: ${x.n}` : x.n)), '');
  const nm = notas.filter((n) => d.periodos.includes(n.periodo));
  if (nm.length) lineas.push('NOTAS', ...nm.map((n) => `- ${d.periodos.length > 1 ? `${nombrePeriodo(n.periodo)}: ` : ''}${n.texto}${n.hecho ? ' (hecho)' : ''}`), '');
  lineas.push('ORDEN DE LOS ARCHIVOS', '1. Banco (carpeta) · 2. Resumen gestoria · 3. Balance · 4. Gastos · 5. Ingresos (con la comparación Banco vs Facturación vs Pagos reales) · 6. Conciliacion bancaria · 7. Facturas gastos (ZIP) · 8. LEEME', '');
  lineas.push('QUÉ GASTOS INCLUYE',
    `- Solo gastos que no se habían enviado antes a la gestoría: ${d.gMes.length} del periodo${d.gAnt.length ? ` + ${d.gAnt.length} de meses anteriores sin enviar` : ''}.`,
    ...(d.gEnviados.length && !d.gMes.some(enviado) ? [`- ${d.gEnviados.length} gastos del periodo ya se enviaron en un envío anterior y no se repiten.`] : []),
    ...d.gViejosIncl.map((g) => `- Anterior al trimestre en curso, incluido a petición: ${lineaGasto(g)}`), '');
  lineas.push('ARCHIVOS DEL BANCO',
    '- Carpeta "Banco": de cada cuenta, el Excel con TODOS los movimientos del periodo en orden cronológico (hoja "Movimientos" y hoja "Control" con los totales), el extracto en PDF (si no hay uno subido, un listado generado con los movimientos) y el N43 (Norma 43).',
    '- "Facturas gastos": ZIP con todas las facturas de los gastos del envío. "Ingresos": resumen con el total de facturas emitidas, el listado completo y, al final, la «Comparación Banco vs Facturación vs Pagos reales» (cuadre mensual de alumnos / facturación / banco' + (esTrimestre(d.periodos) ? ' y trimestral).' : ').'),
    ...d.porCuenta.filter((x) => !x.n43 && x.usable).map((x) => `- N43 de ${x.cuenta.nombre}: generado a partir de los ${x.n43gen.movimientos} movimientos del extracto (del ${fmtFecha(d.desde)} al ${fmtFecha(d.hasta)}); saldo inicial ${fmtEUR2(x.n43gen.saldo_inicial)}${x.n43gen.fiable ? '' : ' (desconocido, se ha supuesto 0)'}, saldo final ${fmtEUR2(x.n43gen.saldo_final)}${x.mesesSinMovs.length ? `. OJO: no hay movimientos de ${x.mesesSinMovs.map(nombrePeriodo).join(', ')}` : ''}.`), '');
  lineas.push('CONCILIACIÓN BANCARIA Y ABONOS',
    `- "Conciliacion bancaria ${etiqueta}.xlsx" > hoja "Gasto - Pago": una fila por cada gasto o pago. AMARILLO = pago del banco sin factura (o pago parcial); ROJO = gasto sin pago en el banco o abono sin devolución; VERDE = pagado y conciliado; GRIS = efectivo, comisión del banco (no necesita factura, basta el extracto), archivado o explicado con comentario.`,
    '- Importe NEGATIVO en "Gastos" = abono / nota de crédito del proveedor (p. ej. por una devolución). Se resta del gasto; su devolución llega al banco como un ingreso.',
    '- Una factura puede pagarse con 2 o más movimientos del banco, y un único movimiento puede pagar 2 o más facturas (hojas "Conciliación", "Factura en varios pagos" y "Pago de varias facturas").',
    `- Facturas pagadas en varios pagos: ${new Set(d.conc.variosPagos.map((f) => f.g.id)).size} · Pagos que cubren varias facturas: ${new Set(d.conc.variosFacturas.map((f) => f.m.id)).size}.`,
    `- Abonos / notas de crédito del envío: ${d.abonos.length}${d.abonosSinCobro.length ? ` (${d.abonosSinCobro.length} todavía sin devolución cobrada en el banco)` : ''} (hoja "Abonos"). La columna "Banco" de "Gastos" indica cómo está cubierto cada gasto.`,
    `- Movimientos del banco sin factura (traspasos entre cuentas, pagos sin factura…) o ignorados: ${d.ignorados.length}. Cada uno lleva el comentario escrito en Conciliación (hoja "Sin factura").`,
    ...d.ignorados.map((m) => `  · ${m.fecha} ${fmtEUR2(m.importe)} ${m.concepto || ''}: ${m.notas || '(sin comentario)'}`),
    ...d.parciales.map((g) => `- PARCIAL: ${fechaGasto(g)} ${g.empresa} ${g.factura_nr || ''} ${fmtEUR2(g.cantidad)}: ${estadoBanco(g, d)}`), '');
  lineas.push('RESUMEN PARA LA GESTORÍA', `- "Resumen gestoria ${etiqueta}.xlsx": cifras clave, cuadre de bancos, gastos por categoría, proveedores (NIF y límite del 347) y alertas.`, '');
  if (faltan.length) lineas.push('PENDIENTE / AVISOS', ...faltan.map((c) => `- ${c.texto}`), '');
  if (d.soloEnlace.length) lineas.push('FACTURAS COMO ENLACE (no van en el ZIP)', ...d.soloEnlace.map((g) => `- ${fechaGasto(g)} ${g.empresa} ${g.factura_nr || ''} ${fmtEUR2(g.cantidad)}: ${g.link_factura}`), '');
  if (errores.length) lineas.push('NO SE HAN PODIDO AÑADIR', ...errores.map((e) => `- ${e}`), '');
  return lineas.join('\r\n');
}
