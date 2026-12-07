// node test/test_n43.mjs — el N43 que genera la app sigue el formato de los N43 del banco (comprobado con un N43 real de Sabadell) y se lee de vuelta igual
import assert from 'node:assert/strict';
import { generarN43, parsearN43, esN43, conceptosDe } from '../app/js/n43.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const cuenta = { nombre: 'Sabadell Montcada', iban: 'ES38 0081 0900 3100 0801 5417' };
const mv = (id, fecha, concepto, importe, extra = {}) => ({ id, fecha, fecha_valor: fecha, concepto, importe, ...extra });
const movs = [
  mv(1, '2026-11-02', 'CARGO RECIBO FISCONTAL ASESORES Y CONSULTORES SL', -391.56),
  mv(2, '2026-11-02', 'ABONO TPV 0360127617 02 MEH MONTCADA 6355522788', 650.0),
  mv(3, '2026-11-03', 'COMPRA TARJ 5540XXXXXXXX4016 MERCADONA C.C. MASRAMPINY-MONTCADA I RE', -36.27),
  mv(4, '2026-11-05', 'NOMINA A PERSONA DE PRUEBA', -1500),
  mv(5, '2026-11-05', 'ABONO TRF. DE ALUMNO DE PRUEBA', 90),
];
const g = generarN43({ cuenta, movimientos: movs, desde: '2026-11-01', hasta: '2026-11-30', saldoInicial: 22424.87, titular: 'MIMAG ENGLISH SL' });
const ls = g.texto.split('\r\n').filter(Boolean);
ok(ls.every((l) => l.length === 80), 'todos los registros miden 80');
ok(esN43(g.texto), 'se reconoce como N43');
eq(ls[0], '110081090000080154172611012611302000000022424879783MIMAG ENGLISH SL             ', 'cabecera igual que la del banco');
eq(ls[1].slice(22, 28), '032271', 'recibo: concepto común 03, propio 227, debe');
ok(ls.some((l) => l.startsWith('22') && l.slice(22, 28) === '124092'), 'abono TPV: 12/409 haber');
ok(ls.some((l) => l.startsWith('22') && l.slice(22, 28) === '124081'), 'compra con tarjeta: 12/408 debe');
ok(ls.some((l) => l.startsWith('22') && l.slice(22, 28) === '150301') && ls.some((l) => l.startsWith('22') && l.slice(22, 28) === '138132'), 'nómina 15/030 y abono transferencia 13/813');
// el texto se corta cada 38 caracteres como hace el banco: «CONS|ULTORES»
eq(ls[2], '2301CARGO RECIBO FISCONTAL ASESORES Y CONSULTORES SL'.padEnd(80), 'registro 23 igual que el del banco (corte a los 38 sin respetar palabras)');
eq(ls.find((l) => l.startsWith('2301COMPRA')).slice(4, 42), 'COMPRA TARJ 5540XXXXXXXX4016 MERCADONA', 'primer trozo = 38 caracteres exactos');
ok(ls.find((l, i) => l.startsWith('2301COMPRA')), 'hay trozos');
// 33 y 88
const l33 = ls.find((l) => l.startsWith('33'));
eq(l33, '33008109000008015417' + '00003' + '00000000192783' + '00002' + '00000000074000' + '2' + '00000002123704' + '978    ', 'totales: 3 debe (1.927,83), 2 haber (740,00) y saldo final 21.237,04');
const l88 = ls.at(-1);
eq(l88, `88${'9'.repeat(18)}${String(ls.length - 1).padStart(6, '0')}`.padEnd(80), 'el 88 cuenta los registros anteriores (no se cuenta a sí mismo), igual que el banco');
// ida y vuelta
const c = parsearN43(g.texto)[0];
eq([c.saldo_inicial, c.saldo_final, c.movimientos.length], [22424.87, g.saldo_final, 5], 'el lector devuelve saldos y nº de movimientos');
eq(c.movimientos[0].concepto, 'CARGO RECIBO FISCONTAL ASESORES Y CONSULTORES SL', 'el concepto vuelve entero (sin «CONS ULTORES»)');
eq(c.movimientos[2].concepto, 'COMPRA TARJ 5540XXXXXXXX4016 MERCADONA C.C. MASRAMPINY-MONTCADA I RE', 'concepto largo de 2 trozos');
eq(c.movimientos.map((m) => m.importe), [-391.56, 650, -36.27, -1500, 90], 'importes con su signo');
// el concepto del propio banco guardado con «concepto_comun» manda sobre el deducido
eq(conceptosDe({ concepto: 'LO QUE SEA', concepto_comun: '07' }).comun, '07', 'concepto común importado se respeta');
console.log(`N43: ${n} comprobaciones OK`);
