// Lectura de facturas: nº de factura y concepto en los formatos habituales. node test/test_escaner_parse.mjs
import { analizarFactura } from '../app/js/escaner-parse.js';
let fallos = 0;
const check = (c, m) => { if (c) console.log('  ok:', m); else { fallos++; console.log('FALLO:', m); } };
const T = (txt) => analizarFactura(txt, { propios: ['B22652960', 'MIMAG ENGLISH'] });

// 1. tabla con columnas (tabulador): etiqueta arriba, valor abajo
let r = T('PAPELERIA SOL S.L.\tB12345674\nFecha\tNº Factura\tCliente\n12/11/2026\tA-2026/0457\tMIMAG ENGLISH\nConcepto\tCantidad\tPrecio\tImporte\nPaquete folios A4 80g\t10\t3,50\t35,00\nTOTAL FACTURA\t42,35 €');
check(r.numero === 'A-2026/0457', `tabla con columnas: nº ${r.numero}`);
check(r.concepto === 'Paquete folios A4 80g', `tabla con columnas: concepto «${r.concepto}»`);
// 2. sin columnas (OCR): cabecera en una línea y valores debajo
r = T('Fecha Nº Factura Cliente\n12/11/2026 F260457 MIMAG ENGLISH\nDescripción Uds Precio Total\nMantenimiento extintores anual 1 120,00 120,00\nTotal 145,20 €');
check(r.numero === 'F260457', `sin columnas: nº ${r.numero}`);
check(/^Mantenimiento extintores anual$/.test(r.concepto), `sin columnas: concepto «${r.concepto}»`);
// 3. formatos en la misma línea
for (const [t, n] of [['FACTURA Nº: 2026-0815', '2026-0815'], ['Factura n.º 15/2026', '15/2026'], ['Número de factura: INV-88231', 'INV-88231'], ['Nº Factura\n2026/112', '2026/112']]) {
  r = T(t + '\nTotal 10,00 €'); check(r.numero === n, `«${t.replace('\n', ' ⏎ ')}» → ${r.numero}`);
}
// 4. concepto en línea
r = T('Concepto: Cuota mensual diciembre\nTotal 30,00 €');
check(r.concepto === 'Cuota mensual diciembre', `«Concepto:» en línea: «${r.concepto}»`);
// 5. no confunde teléfono, fecha ni importe con el nº
r = T('Nº Factura\n12/11/2026 666777888 35,00\nTotal 35,00 €');
check(!r.numero, `no toma fecha/teléfono/importe como nº (${r.numero})`);
console.log(fallos ? `${fallos} FALLOS` : 'TODO OK');
process.exit(fallos ? 1 : 0);
