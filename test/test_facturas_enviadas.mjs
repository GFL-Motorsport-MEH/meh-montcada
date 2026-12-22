// node test/test_facturas_enviadas.mjs — emparejado de facturas de OneDrive con los gastos enviados (nombres reales de «2026 3T»)
import assert from 'node:assert/strict';
import { cruzarMarcas, emparejarAlmacenadas, nombreOriginalApp, emparejarFacturas, esperaFactura, trimestresDe, trimestreDeFecha, elegirCarpetaGastos } from '../app/js/facturas-enviadas.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const g = (id, empresa, factura_nr, fecha_factura, extra = {}) => ({ id, empresa, factura_nr, fecha_factura, cantidad: 10, link_factura: 'https://drive.google.com/file/d/x', ...extra });
const f = (id, nombre) => ({ id, nombre });
const carpetas = [
  { trimestre: '2026 3T', carpeta: 'Gastos MIMAG', carpeta_id: 'cM', archivos: [
    f('a1', 'Securitas_Factura_2607C01021160.pdf'), f('a2', 'Segupro_Factura 1-F26-2956 MY ENGLISH HOUSE MONTCADA.pdf'), f('a3', 'MEH_WP_Kids_factura_26_794.pdf'),
    f('a4', 'AiguasdeBarcelona_Factura20266076649.pdf'), f('a5', 'Aigues de BCN_Factura_20266076649.pdf'), f('a6', 'Previntegral_Factura 5003092.pdf'), f('a7', 'Previntegral - Factura 5003092 CORREGIDA.pdf'),
    f('a8', 'Gespymes Proteccion datos, S.L.U. 4734-26.pdf'), f('a9', 'Servicio TPV.pdf'), f('a10', 'WEIMIAO-014303-MaterialAcademia.pdf'), f('a11', 'Paldumas_Julio MIMAG ENGLISH SL 026063.pdf')] },
  { trimestre: '2026 3T', carpeta: 'Gastos MIMAG Alcantarilla', carpeta_id: 'cA', archivos: [f('b1', 'Alarmas Murcia_Factura I2846.pdf'), f('b2', '2026_39_MIMAG ENGLISH_ACADEMIA ALCANTARILLA 12-08.pdf'), f('b3', 'fra_empresa_C_142833.pdf')] },
];
const centro = (x) => x.centro || '';
const r = emparejarFacturas([
  g(1, 'Securitas Direct', '2607C01021160', '2026-07-01'), g(2, 'Segupro Extintores', 'F26/2956', '2026-07-07'), g(3, 'My English House', '26_794', '2026-07-29'),
  g(4, 'Aiguas de Barcelona', '20266076649', '2026-08-31'), g(5, 'Previntegral', 'P2026/14899', '2026-09-09'), g(6, 'Gespymes Software, S.L.U', '4734/26', '2026-09-23'),
  g(7, 'Wei Miao SL', '2026014303', '2026-07-06'), g(8, 'Paldumas SL', '26063', '2026-07-01'), g(9, 'Alarmas Murcia SLU', 'I2846', '2026-07-01', { centro: 'ALCANTARILLA' }),
  g(10, 'Pedro Campuzano Ingeniero', '39', '2026-08-12', { centro: 'ALCANTARILLA' }), g(11, 'Alarmas Murcia SLU', 'C/142833', '2026-08-01', { centro: 'ALCANTARILLA' }),
  g(12, 'Paula Alcala', 'Sueldos Julio', '2026-07-31'), g(13, 'Banc Sabadell', null, '2026-07-31'), g(14, 'Fiscontal Gestoria', 'B-2026-00869', '2026-07-31'),
], carpetas, centro);
const ids = (l) => l.map((x) => x.archivo.id).sort();
eq(ids(r.seguros), ['a1', 'a10', 'a11', 'a2', 'a3', 'a8', 'b1', 'b3'].sort(), 'se emparejan por nº de factura: Securitas, Segupro, MEH (por iniciales), Gespymes, Wei Miao, Alarmas Murcia en su carpeta');
ok(r.dudosos.some((d) => d.gasto.id === 4 && d.archivos.length === 2), 'dos copias del mismo nº de factura (Aigues): dudoso, no se mueve');
ok(r.dudosos.length === 1, 'solo Aigues es dudoso (Previntegral P2026/14899 no tiene archivo con ese nº)');
ok(r.sinArchivo.some((x) => x.id === 5), 'Previntegral P2026/14899 sin archivo: se avisa');
ok(ids(r.seguros).includes('a11'), 'Paldumas 26063 ↔ «026063» (ceros delante) y la empresa aparece en el nombre');
const falso = emparejarFacturas([g(30, 'Paldumas SL', '26063', '2026-07-01')], [{ trimestre: '2026 3T', carpeta: 'Gastos MIMAG', carpeta_id: 'c', archivos: [f('z', 'Paldumas 1260631.pdf')] }]);
ok(!falso.seguros.length, 'un nº no se acepta si continúa con otro dígito');
ok(r.sinEsperar.some((x) => x.id === 10), 'nº corto («39»): no se espera factura por nº, queda para revisar a mano');
ok(r.sinEsperar.some((x) => x.id === 12) && r.sinEsperar.some((x) => x.id === 13), 'sueldos y movimientos sin nº no esperan factura');
// enlace exacto de OneDrive
const ex = emparejarFacturas([g(20, 'Cualquiera', null, '2026-07-01', { link_factura: 'od:a9' })], carpetas);
eq(ids(ex.seguros), ['a9'], 'link «od:» identifica el archivo exacto');
// trimestres
eq(trimestresDe([g(1, 'x', '1', '2026-09-30'), g(2, 'y', '2', '2026-10-01', { fecha_pago: '2026-07-02' })]), ['2026 3T', '2026 4T'], 'trimestres a mirar');
eq(trimestreDeFecha('2026-12-31'), '2026 4T', 'trimestre de una fecha');
ok(esperaFactura(g(1, 'x', 'F26/2956', '2026-01-01')) && !esperaFactura(g(1, 'x', 'Prestamo ', '2026-01-01')), 'qué gastos esperan factura');
// facturas guardadas solo en la app: primero por nombre de archivo, luego por nº de factura
const app = (id, empresa, nr, fecha, nombre) => g(id, empresa, nr, fecha, { link_factura: `storage:2026_3T_Gastos_MIMAG/1794955309635-${nombre}` });
eq(nombreOriginalApp('storage:general/1796596784666-OBRAMAT_-_N_FacturaF0018.pdf'), 'OBRAMAT_-_N_FacturaF0018.pdf', 'nombre original sin la marca de tiempo');
const ra = emparejarAlmacenadas([
  app('s1', 'Servicio TPV', '', '2026-08-01', 'Servicio TPV.pdf'),                       // mismo nombre
  app('s2', 'Securitas', '2607C01021160', '2026-07-15', 'scan_0001.pdf'),                  // nombre distinto, nº de factura
  app('s3', 'Nadie', '99999999', '2026-08-01', 'otro.pdf'),                                // no está en OneDrive
], carpetas);
eq(ra.seguros.map((x) => [x.archivo.id, x.gastos[0].id, x.motivo]).sort(), [['a1', 's2', 'nº de factura'], ['a9', 's1', 'mismo nombre de archivo']], 'se reenlaza por nombre y por nº de factura');
eq(ra.sinArchivo.map((x) => x.id), ['s3'], 'la que no está en OneDrive queda aparte');
// doble seguridad: marca «enviado» frente a dónde está el archivo
const cm = [
  { trimestre: '2026 4T', carpeta: 'Gastos MIMAG Montcada', carpeta_id: 'cM4', enviados: true,
    archivos: [f('x1', 'Hidrogea_01112026A100096687.pdf'), f('x2', 'MEH_Royalty_factura_26_1527.pdf')],
    archivos_enviados: [f('y1', 'SUIMPRESION-A07675-POSTALES.pdf'), f('y2', 'WEIMIAO-024187-MATERIAL.pdf'), f('y3', 'Fenie_2026110999999.pdf')] },
  { trimestre: '2026 3T', carpeta: 'Gastos MIMAG Montcada', carpeta_id: 'cM3', enviados: false, archivos: [f('z1', 'SERCOTEL-MONB10071825-VISITA.pdf')] },
];
const marca = { fiscontal: 'True', fiscontal_fecha: '2026-12-10' };
const cr = cruzarMarcas([
  g(21, 'SuImpresion.com', 'FAC2026A07675', '2026-11-25', { fiscontal: 'False', link_factura: 'od:y1' }),                  // archivo en enviados, gasto SIN marca -> aviso
  g(22, 'Wei Miao SL', '2026024187', '2026-11-09', marca),                                           // archivo en enviados y marcado -> bien
  g(23, 'My English House', '26/1527', '2026-11-09', marca),                                          // marcado pero archivo FUERA de enviados -> aviso
  g(24, 'Hidrogea', '01112026A100096687', '2026-11-16', { fiscontal: 'False' }),                      // sin marca y fuera -> bien
  g(25, 'Fenie', '2026110999999', '2026-11-10', marca),                                              // marcado y dentro -> bien
  g(26, 'Sercotel Montcada', 'MONB10071825', '2026-08-27', marca),                                    // marcado, archivo fuera pero esa carpeta no tiene «enviados» -> no se avisa
], cm, centro);
eq(cr.dentroSinMarca.map((x) => [x.archivo.id, x.gastos.map((q) => q.id)]), [['y1', [21]]], 'archivo en enviados con gasto sin marcar');
eq(cr.marcadaFuera.map((x) => [x.archivo.id, x.gastos.map((q) => q.id)]), [['x2', [23]]], 'gasto marcado con el archivo fuera de enviados');
eq(cruzarMarcas([g(22, 'Wei Miao SL', '2026024187', '2026-11-09', marca)], cm, centro), { marcadaFuera: [], dentroSinMarca: [], dudosos: [] }, 'todo cuadra: sin avisos');

// carpeta de gastos por centro dentro del trimestre
const t4 = ['Gastos MIMAG', 'Gastos MIMAG Montcada', 'Gastos MIMAG ALCANTARILLA', 'Gastos Maria', '!Enviados FISCONTAL', 'Nominas'];
eq(elegirCarpetaGastos(t4, 'MONTCADA'), 'Gastos MIMAG Montcada', '4T: Montcada va a su carpeta y no a «Gastos MIMAG»');
eq(elegirCarpetaGastos(t4, 'ALCANTARILLA'), 'Gastos MIMAG ALCANTARILLA', '4T: Alcantarilla va a la suya (respeta las mayúsculas que ya hay)');
eq(elegirCarpetaGastos(t4, 'My English House Montcada'), 'Gastos MIMAG Montcada', 'el nombre largo del centro también vale');
eq(elegirCarpetaGastos(t4, ''), 'Gastos MIMAG', 'sin centro: la general');
eq(elegirCarpetaGastos(['Gastos MIMAG', 'Gastos Maria'], 'Montcada'), 'Gastos MIMAG', 'trimestre antiguo sin carpetas por centro: Montcada usa la general');
eq(elegirCarpetaGastos(['Gastos MIMAG', 'Gastos Maria'], 'Alcantarilla'), 'Gastos MIMAG Alcantarilla', 'trimestre antiguo: Alcantarilla conserva su nombre de siempre');
eq(elegirCarpetaGastos([], 'Montcada'), 'Gastos MIMAG Montcada', 'trimestre nuevo sin carpetas: se crea la del centro');
eq(elegirCarpetaGastos(['Gastos Maria', 'Gastos MIMAG Montcada'], 'Montcada'), 'Gastos MIMAG Montcada', 'nunca «Gastos Maria»');
eq(elegirCarpetaGastos(['Gastos MIMAG Montcada', 'Gastos MIMAG Montcada (1)'], 'Montcada'), 'Gastos MIMAG Montcada', 'si hay copias, la de nombre más corto');
console.log(`facturas enviadas: ${n} comprobaciones OK`);
