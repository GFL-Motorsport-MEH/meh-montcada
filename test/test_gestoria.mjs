// Pruebas de la lógica del envío a la gestoría (sin navegador): node test/test_gestoria.mjs
import assert from 'node:assert/strict';
import { pdfExtracto } from '../app/js/gestoria-datos.js';
import { datosPeriodo, hojasPaquete, hojasBanco, hojasResumen, hojaGastoPago, textoLeeme, nombreSeleccion, etiquetaArchivo, esTrimestre, mesesTrimestre, inicioTrimestre, cubre, faltaFactura, vencimientoNomina, gastoSinPago } from '../app/js/gestoria-datos.js';
import { crearXlsx } from '../app/js/zip.js';

let n = 0; const ok = (c, msg) => { assert.ok(c, msg); n++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); n++; };

// ---- periodos ----
eq(mesesTrimestre('2026', 4), ['2026-10', '2026-11', '2026-12'], 'meses del trimestre');
eq(esTrimestre(['2026-12', '2026-10', '2026-11']), { anio: '2026', t: 4 }, 'trimestre completo');
ok(esTrimestre(['2026-10', '2026-11']) === null && esTrimestre(['2026-11', '2026-12', '2027-01']) === null, 'no son trimestre');
eq(nombreSeleccion(['2026-11']), 'Noviembre 2026', 'nombre de un mes');
eq(nombreSeleccion(['2026-10', '2026-11', '2026-12']), 'T4 2026 (octubre–diciembre)', 'nombre de trimestre');
eq(nombreSeleccion(['2026-09', '2026-11']), 'Septiembre, noviembre 2026', 'varios meses sueltos');
eq([etiquetaArchivo(['2026-11']), etiquetaArchivo(['2026-10', '2026-11', '2026-12']), etiquetaArchivo(['2026-10', '2026-11']), etiquetaArchivo(['2026-01', '2026-03'])], ['2026-11', '2026-T4', '2026-10_a_2026-11', '2026-01+2026-03'], 'etiquetas de archivo');
eq(inicioTrimestre('2026-11-15'), '2026-10-01', 'inicio de trimestre');

// ---- datos ----
const taxonomia = [{ id: 'c1', nombre: 'Gestoria', subcategorias: [{ id: 's1', nombre: 'IRPF Trabajadores' }] }, { id: 'c2', nombre: 'Material', subcategorias: [{ id: 's2', nombre: 'Libros' }] }];
const ctx = { state: { taxonomia, centros: [] }, tituloCentro: (x) => x };
const g = (id, empresa, cantidad, f, extra = {}) => ({ id, empresa, cantidad, fecha_factura: f, check_banca: false, link_factura: 'storage:x.pdf', metodo_pago: 'Tarjeta', ...extra });
const gastos = [
  g('a', 'Acme SL', 100, '2026-11-05', { nif: 'B123', categoria_id: 'c2', subcategoria_id: 's2' }),           // nov, sin enviar, con pago
  g('b', 'Previntegral', 50, '2026-11-10', { fiscontal: 'True', fiscontal_fecha: '2026-12-01' }),         // nov, YA enviado
  g('c', 'Luz', 80, '2026-10-20'),                                                                          // oct (mismo trimestre), sin enviar
  g('d', 'Vieja SL', 30, '2026-09-15'),                                                                     // sep: anterior al trimestre
  g('e', 'Sin pago SL', 200, '2026-11-12', { link_factura: '' }),                                            // sin factura y sin pago
  g('f', 'Caja SL', 1500, '2026-11-13', { metodo_pago: 'Efectivo' }),                                        // efectivo > 1000
  g('h', 'Amazon', -9.24, '2026-11-14'),                                                                    // abono
  g('i', 'Dup SL', 10, '2026-11-02', { factura_nr: 'F1' }), g('j', 'Dup SL', 10, '2026-11-03', { factura_nr: 'F1' }),
  g('k', 'Futuro', 10, '2027-02-01'),
  g('v', 'Antigua', 5, '2025-01-01'),                                                                       // fuera de la ventana de 400 días
];
const cuentas = [{ id: 'k1', nombre: 'BBVA principal', iban: 'ES21 0182 0418 4602 0005 1332', activo: true }];
const mv = (id, fecha, concepto, importe, saldo, extra = {}) => ({ id, cuenta_id: 'k1', fecha, fecha_valor: fecha, concepto, importe, saldo, estado: 'pendiente', ...extra });
const movimientos = [
  mv('m1', '2026-11-06', 'PAGO ACME', -100, 900, { estado: 'conciliado' }),
  mv('m2', '2026-11-20', 'PAGO RARO SIN FACTURA', -42, 858),
  mv('m3', '2026-11-21', 'TRASPASO', -10, 848, { estado: 'ignorado', notas: 'Traspaso a la otra cuenta' }),
  mv('m4', '2026-11-25', 'INGRESO TPV', 300, 1148),
  mv('m0', '2026-10-30', 'ANTERIOR', -1, 1000),
  mv('m5', '2026-10-31', 'OCT', -2, 998, { estado: 'conciliado' }),
];
const enlaces = [{ id: 'e1', movimiento_id: 'm1', gasto_id: 'a', importe: 100 }];
const facturacion = [{ id: 'f1', num_factura: '1', fecha_operacion: '2026-11-03', fecha_pago: '2026-11-03', alumno: 'X', importe: 100, iva: 0, total: 100, metodo_pago: 'Tarjeta' }];
const base = { gastos, facturacion, movimientos, extractos: [], cuentas, enlaces, hoy: '2026-12-07' };

// 1) un mes: solo lo no enviado; lo anterior del trimestre entra; lo anterior al trimestre se avisa y NO entra
let d = datosPeriodo({ ...base, periodos: ['2026-11'] });
const ids = (l) => l.map((x) => x.id).sort().join('');
eq(ids(d.gMes), 'aefhij', 'gastos de noviembre sin enviar (el enviado queda fuera)');
eq(ids(d.gEnviados), 'b', 'gasto ya enviado, excluido');
eq(ids(d.gAnt), 'c', 'octubre (mismo trimestre) sin enviar entra');
eq(ids(d.gViejos), 'd', 'septiembre: anterior al trimestre en curso');
ok(!d.lista.some((x) => x.id === 'd' || x.id === 'b' || x.id === 'v' || x.id === 'k'), 'ni el viejo ni el enviado ni el antiguo ni el futuro en la lista');
const chViejos = d.checks.find((c) => c.accion === 'viejos');
ok(chViejos && !chViejos.ok && chViejos.detalle.join('\n').includes('Vieja SL'), 'aviso de gastos anteriores al trimestre con detalle');
// confirmándolo, entra
d = datosPeriodo({ ...base, periodos: ['2026-11'], viejosIncluidos: new Set(['d']) });
ok(d.lista.some((x) => x.id === 'd') && d.gViejosIncl.length === 1, 'el gasto viejo entra solo si se confirma');
// incluir enviados
d = datosPeriodo({ ...base, periodos: ['2026-11'], incluirEnviados: true });
ok(d.lista.some((x) => x.id === 'b'), 'se pueden incluir los ya enviados');
// sin anteriores del trimestre
d = datosPeriodo({ ...base, periodos: ['2026-11'], incluirAnteriores: false });
ok(!d.lista.some((x) => x.id === 'c'), 'sin incluir meses anteriores');

// 2) varios meses y trimestre
d = datosPeriodo({ ...base, periodos: ['2026-10', '2026-11'] });
eq(ids(d.gMes), 'acefhij', 'octubre y noviembre');
eq(ids(d.gViejos), 'd', 'el trimestre en curso es el del primer mes: septiembre sigue siendo anterior');
d = datosPeriodo({ ...base, periodos: ['2026-10', '2026-11', '2026-12'] });
eq(d.desde, '2026-10-01', 'trimestre: desde'); eq(d.hasta, '2026-12-31', 'trimestre: hasta');
eq(d.movs.length, 6, 'movimientos de todo el trimestre');
// meses no seguidos
d = datosPeriodo({ ...base, periodos: ['2026-10', '2026-12'] });
eq(ids(d.gMes), 'c', 'meses sueltos: solo octubre tiene gastos');

// 3) comprobaciones con detalle (pop-up)
d = datosPeriodo({ ...base, periodos: ['2026-11'] });
const ch = (re) => d.checks.find((c) => re.test(c.texto));
ok(ch(/sin factura/) && !ch(/sin factura/).ok && ch(/sin factura/).detalle.some((l) => l.includes('Sin pago SL')), 'gastos sin factura: detalle con la lista');
const sinPago = ch(/gastos sin pago en el banco/);
ok(sinPago && sinPago.detalle.some((l) => l.includes('Sin pago SL')) && !sinPago.detalle.some((l) => l.includes('Caja SL')), 'gastos sin pago (el efectivo no cuenta)');
const pagosSin = ch(/pagos del banco sin factura/);
ok(pagosSin && pagosSin.detalle.length === 2 && pagosSin.detalle.some((l) => l.includes('PAGO RARO')) && pagosSin.detalle.some((l) => l.includes('ANTERIOR')) && !pagosSin.detalle.some((l) => /TRASPASO|OCT|PAGO ACME/.test(l)), 'pagos sin factura: los pendientes, también los de meses anteriores (no el ignorado ni el conciliado)');
ok(ch(/ya se enviaron antes/) && ch(/ya se enviaron antes/).detalle[0].includes('enviado el'), 'ya enviados: detalle con la fecha');
// los pendientes de un envío anterior siguen saliendo: factura ya enviada sin pago, y gasto enviado sin factura
const gEnvSinPago = g('zz1', 'Enviada Sin Pago SL', 77, '2026-10-12', { fiscontal: 'True', fiscontal_fecha: '2026-11-02', fecha_pago: null });
const gEnvSinFra = g('zz2', 'Enviada Sin Factura SL', 66, '2026-10-14', { fiscontal: 'True', fiscontal_fecha: '2026-11-02', link_factura: '', fecha_pago: '2026-10-15' });
const dArr = datosPeriodo({ ...base, gastos: [...gastos, gEnvSinPago, gEnvSinFra], periodos: ['2026-11'] });
ok(dArr.sinPago.includes(gEnvSinPago) && !dArr.lista.includes(gEnvSinPago), 'factura ya enviada sin pago: sigue en «sin pago» y no se reenvía');
ok(dArr.sinFra.includes(gEnvSinFra) && !dArr.lista.includes(gEnvSinFra), 'gasto enviado sin factura: sigue avisando');
// SS (día 30 del mes siguiente) e IRPF (día 20 tras el trimestre): no son «sin pago» hasta que vencen
const ss = g('ss1', 'TGSS', 400, '2026-11-30', { subcategoria_texto: 'Seguridad Social', fecha_pago: null });
const irpf = g('ir1', 'AEAT', 300, '2026-11-30', { subcategoria_texto: 'IRPF Trabajadores', fecha_pago: null });
ok(vencimientoNomina(ss) === '2026-12-30' && vencimientoNomina(irpf) === '2027-01-20', 'vencimientos: SS a mes vencido e IRPF trimestral');
ok(vencimientoNomina({ ...irpf, fecha_factura: '2026-05-31' }) === '2026-07-20' && vencimientoNomina({ ...ss, fecha_factura: '2027-01-31' }) === '2027-02-28', 'vencimientos: IRPF del 2º trimestre y febrero');
ok(!gastoSinPago(ss, [], '2026-12-15') && !gastoSinPago(irpf, [], '2026-12-15') && gastoSinPago(ss, [], '2026-12-31') && gastoSinPago(irpf, [], '2027-01-21'), 'SS e IRPF avisan solo cuando han vencido');
// N43 generable desde los movimientos importados
let c43 = d.checks.find((c) => /Extracto N43 de BBVA/.test(c.texto));
ok(c43 && c43.ok && /se genera con los 4 movimientos/.test(c43.texto), 'N43 se genera con los movimientos importados');
ok(d.porCuenta[0].generable && d.porCuenta[0].n43gen.texto.startsWith('11'), 'N43 generado disponible');
eq([d.porCuenta[0].n43gen.saldo_inicial, d.porCuenta[0].n43gen.saldo_final, d.porCuenta[0].n43gen.fiable], [1000, 1148, true], 'saldos del N43 deducidos de la columna de saldo');
let pdf = d.checks.find((c) => /PDF de BBVA/.test(c.texto));
ok(pdf.ok && /se genera con los movimientos/.test(pdf.texto), 'sin PDF subido pero con movimientos: el PDF se genera');
const bytesPdf = pdfExtracto(d, d.porCuenta[0]), txtPdf = new TextDecoder('latin1').decode(bytesPdf);
ok(txtPdf.startsWith('%PDF-1.4') && txtPdf.trimEnd().endsWith('%%EOF') && /\/Count 1/.test(txtPdf) && /Saldo final/.test(txtPdf), 'PDF generado con estructura válida y totales');
const iF = txtPdf.indexOf('/Contents'), pos = (t) => txtPdf.indexOf(t);
ok(pos('Saldo inicial') > 0 && pos('Saldo final') > pos('Saldo inicial'), 'el PDF lista los movimientos y los totales al final');
// sin movimientos de un mes -> no se puede generar
d = datosPeriodo({ ...base, periodos: ['2026-11', '2027-01'] });
ok(!d.porCuenta[0].generable && /Enero 2027/.test(d.checks.find((c) => /Extracto N43 de BBVA/.test(c.texto)).detalle[0]), 'mes sin movimientos: N43 no generable y se dice cuál');
// con PDF y N43 subidos que cubren todo el periodo
d = datosPeriodo({ ...base, periodos: ['2026-11'], extractos: [{ id: 'x1', cuenta_id: 'k1', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30', archivo_pdf: 'a', archivo_n43: 'b', saldo_inicial: 1000, saldo_final: 1148 }] });
ok(d.porCuenta[0].pdf && d.porCuenta[0].n43, 'extractos subidos cubren el mes');
// cubre() con varios extractos
ok(cubre([['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30']], '2026-10-01', '2026-11-30') && !cubre([['2026-10-01', '2026-10-31']], '2026-10-01', '2026-11-30'), 'cubre con extractos seguidos');

// 4) hojas: conciliación gasto-pago resaltada
d = datosPeriodo({ ...base, periodos: ['2026-11'] });
const gp = hojaGastoPago(d);
const sit = (i) => gp.filas[i][0];
const fila = (re) => gp.filas.findIndex((f, i) => i > 0 && re.test(String(f[0])));
const iRaro = gp.filas.findIndex((f, i) => i > 0 && /FALTA FACTURA/.test(String(f[0])) && String(f[1]).includes('PAGO RARO SIN FACTURA'));
ok(iRaro > 0 && gp.fondos[iRaro] === 'amarillo', 'pago sin factura: amarillo');
const filasSinPago = gp.filas.map((f, i) => i).filter((i) => i > 0 && /FALTA PAGO/.test(String(gp.filas[i][0])));
ok(filasSinPago.every((i) => gp.fondos[i] === 'rojo') && filasSinPago.some((i) => String(gp.filas[i][3]).includes('Sin pago SL')) && !filasSinPago.some((i) => String(gp.filas[i][3]).includes('Caja SL')), 'gasto sin pago: rojo (y el efectivo no)');
ok(gp.fondos[fila(/FALTA DEVOLUCI/)] === 'rojo', 'abono sin devolución: rojo');
ok(gp.fondos[fila(/1 pago ↔ 1 factura/)] === 'verde', 'pareja conciliada: verde');
ok(gp.fondos[fila(/Efectivo/)] === 'gris' && gp.fondos[fila(/explicado/)] === 'gris', 'efectivo y explicado: gris');
ok(fila(/FALTA FACTURA/) < fila(/1 pago/), 'las faltas salen primero');
eq(gp.fondos.length, gp.filas.length, 'un fondo por fila');
const hp = hojasPaquete(d, ctx);
ok(hp.gastoPago.filas.length === gp.filas.length, 'el paquete incluye la hoja gasto-pago');
ok(hp.fondosGastos.length === hp.gastos.length - 2, 'fondos de la hoja de gastos (sin las 2 filas del total)');
ok(hp.fondosGastos[1 + d.lista.findIndex((x) => x.id === 'e')] === 'rojo', 'gasto sin factura en rojo en el listado');
// el Excel se genera
const blob = crearXlsx([{ nombre: gp.nombre, filas: gp.filas, fondos: gp.fondos }, { nombre: 'Gastos', filas: hp.gastos, fondos: hp.fondosGastos }]);
ok((await blob.arrayBuffer()).byteLength > 1000, 'xlsx con colores');

// 5) resumen para la gestoría
const rs = hojasResumen(d, ctx, gastos);
ok(rs.resumen.some((f) => f[0] === 'Periodo del envío' && f[1] === 'Noviembre 2026'), 'resumen: periodo');
ok(rs.resumen.some((f) => f[0] === 'Gastos sin pago en el banco' && f[1] === d.sinPago.length && f[1] > 0), 'resumen: gastos sin pago');
const cuenta = rs.resumen.find((f) => f[0] === 'BBVA principal');
ok(cuenta && cuenta[1] === 1000 && cuenta[4] === 1148, 'resumen: saldos de la cuenta');
ok(rs.categorias.some((f) => f[0] === 'Material' && f[1] === 'Libros' && f[3] === 100), 'categorías: Material > Libros 100');
ok(rs.proveedores.slice(1).some((f) => f[0] === 'Acme SL' && f[1] === 'B123' && f[5] === ''), 'proveedores con NIF');
ok(rs.proveedores.some((f) => /Falta NIF/.test(String(f[5]))), 'proveedores: falta NIF avisado');
ok(rs.alertas.some((f) => /efectivo de más de 1.000/.test(f[0])), 'alerta de efectivo > 1.000');
ok(rs.alertas.some((f) => /duplicada/.test(f[0])), 'alerta de posible duplicada');
// 347
const grande = [...gastos, g('z1', 'Proveedor Grande', 2000, '2026-03-01', { nif: 'A1' }), g('z2', 'Proveedor Grande', 1500, '2026-11-20', { nif: 'A1' })];
d = datosPeriodo({ ...base, gastos: grande, periodos: ['2026-11'] });
ok(hojasResumen(d, ctx, grande).proveedores.some((f) => f[0] === 'Proveedor Grande' && f[4] === 3500 && /347/.test(f[5])), 'proveedor sobre el límite del 347 (acumulado del año)');

// 6) LEEME
d = datosPeriodo({ ...base, periodos: ['2026-10', '2026-11'], viejosIncluidos: new Set(['d']) });
const txt = textoLeeme({ d, nombre: nombreSeleccion(d.periodos), etiqueta: etiquetaArchivo(d.periodos), envios: [{ periodo: '2026-11', notas: 'Nota de noviembre' }], notas: [{ periodo: '2026-10', texto: 'Nota de octubre', hecho: false }, { periodo: '2026-02', texto: 'No debe salir', hecho: false }], faltan: d.checks.filter((c) => !c.ok) });
ok(/Octubre, noviembre 2026/.test(txt) && /Noviembre 2026: Nota de noviembre/.test(txt) && /Octubre 2026: Nota de octubre/.test(txt) && !/No debe salir/.test(txt), 'LEEME con las notas de los meses elegidos');
ok(/Anterior al trimestre en curso, incluido a petición: .*Vieja SL/.test(txt) && /N43 de BBVA principal: generado/.test(txt) && /Gasto - Pago/.test(txt), 'LEEME explica gastos anteriores, N43 generado y colores');
// 7) banco: Excel por cuenta con todos los movimientos en orden cronológico y que no se pierda nada
d = datosPeriodo({ ...base, periodos: ['2026-11'] });
const lb = hojasBanco(d);
eq(lb.map((x) => x.nombre), ['BBVA principal'], 'un libro de banco por cuenta (sin «Otras cuentas» si no hay)');
const fechasB = lb[0].hojas[0].filas.slice(1).map((f) => f[0]).filter((x) => /^2026/.test(String(x)));
ok(fechasB.length === d.movs.length && fechasB.join() === [...fechasB].sort().join(), 'el Excel del banco trae TODOS los movimientos del mes en orden cronológico');
ok(lb[0].hojas[1].filas[1][2] === d.movs.length, 'hoja Control: nº de movimientos');
ok(d.movs.every((m, i) => i === 0 || d.movs[i - 1].fecha <= m.fecha), 'd.movs ordenados por fecha');
const dSinFecha = datosPeriodo({ ...base, gastos: [...gastos, g('sf', 'Sin fecha SL', 12, null)], periodos: ['2026-11'] });
ok(dSinFecha.checks.some((c) => !c.ok && c.critico && /sin fecha/.test(c.texto)), 'aviso crítico de gastos sin fecha (no caerían en ningún mes)');
const dOtra = datosPeriodo({ ...base, movimientos: [...movimientos, { ...mv('mx', '2026-11-09', 'CUENTA VIEJA', -5, null), cuenta_id: 'kx' }], periodos: ['2026-11'] });
ok(hojasBanco(dOtra).some((x) => x.nombre === 'Otras cuentas' && x.movimientos === 1) && dOtra.checks.some((c) => !c.ok && /cuentas bancarias no activas/.test(c.texto)), 'movimientos de cuentas no activas: hoja «Otras cuentas» y aviso');
// 8) comisiones del banco: basta el extracto, no piden factura
const gCom = g('com1', 'Banc Sabadell', 0.26, '2026-11-30', { link_factura: '', tipo: 'Comisiones', concepto: 'Comisiones TPV' });
const dCom = datosPeriodo({ ...base, gastos: [...gastos, gCom], movimientos: [...movimientos, mv('mc1', '2026-11-12', 'IMP COMISION .', -0.07, 800), mv('mc2', '2026-11-12', 'COMISIONES .', -0.35, 800)], periodos: ['2026-11'] });
ok(!dCom.sinFra.includes(gCom) && !faltaFactura(gCom), 'el gasto de comisiones sin factura no cuenta como «falta factura»');
ok(dCom.comisiones.length === 2 && !dCom.pagosSin.some((m) => /COMISION/.test(m.concepto)), 'los movimientos de comisión no piden factura');
ok(hojaGastoPago(dCom).filas.filter((f) => /Comisiones del banco/.test(f[0])).length === 1 && /2 comisiones: 12\/11 0,07 · 12\/11 0,35/.test(String(hojaGastoPago(dCom).filas.find((f) => /Comisiones del banco/.test(f[0]))[1])) && dCom.checks.some((c) => c.info && /comisiones del banco/.test(c.texto)), 'salen en la hoja gasto-pago (gris) y como aviso informativo');
// 9) nóminas: no piden factura ni van en el ZIP de facturas
const gNom = g('nom1', 'Empleada', 900, '2026-11-30', { link_factura: '', tipo: 'Nomina', concepto: 'Nómina noviembre' });
const gNomSt = g('nom2', 'Empleada', 900, '2026-11-30', { link_factura: 'storage:general/1796251147727-Nomina_nov.pdf', tipo: 'Nomina' });
const dNom = datosPeriodo({ ...base, gastos: [...gastos, gNom, gNomSt], periodos: ['2026-11'] });
ok(!faltaFactura(gNom) && !dNom.sinFra.includes(gNom), 'una nómina sin archivo no cuenta como «falta factura»');
ok(dNom.lista.includes(gNom) && !dNom.enStorage.includes(gNomSt), 'la nómina sigue en el listado de gastos pero su archivo no va al ZIP de facturas');
console.log(`gestoría: ${n} comprobaciones OK`);
