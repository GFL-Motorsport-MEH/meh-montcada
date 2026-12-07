// node test/test_facturas_enviadas.mjs — emparejado de facturas de OneDrive con los gastos enviados (nombres reales de «2026 3T»)
import assert from 'node:assert/strict';
import { emparejarFacturas, esperaFactura, trimestresDe, trimestreDeFecha } from '../app/js/facturas-enviadas.js';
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
console.log(`facturas enviadas: ${n} comprobaciones OK`);
