// node test/test_facturacion_crm.mjs — la importación del CRM lee las columnas por su nombre (28-dic-2026: el CRM añadió una columna)
import assert from 'node:assert/strict';
import { filasCRMaRegistros, columnasDeCabecera } from '../app/js/facturacion.js';
const viejo = ['Centro', 'Alumno', 'ID', 'Fecha Pago', 'Tipo Operación', 'Fecha Operación', 'Num Factura', 'Num Recibo', 'Método de Pago', 'Modalidad de Pago', 'Descripción', 'Qty', 'Cantidad', 'IVA', 'Importe', 'Total'];
const nuevo = ['Centro', 'Tipo', 'Alumno', 'ID', 'Fecha Pago', 'Tipo Operación', 'Fecha Operación', 'Num Factura', 'Num Recibo', 'Método de Pago', 'Modalidad de Pago', 'Descripción', 'Qty', 'Cantidad', 'IVA', 'Importe', 'Total'];
const fN = ['MONTCADA - MEH', 'Academia', 'Laia Prueba', '742', '09-12-2026', 'CREACION', '11-12-2026', 'n/a', 'MC/26/4688', 'Domiciliacion bancaria', 'Mensual', 'Mensualidad de niños', '1', '90', '0', '90', '90'];
const fV = fN.filter((_, i) => i !== 1);
for (const [cab, f] of [[nuevo, fN], [viejo, fV]]) {
  const r = filasCRMaRegistros([f], cab).registros[0];
  assert.equal(r.alumno, 'Laia Prueba'); assert.equal(r.id_crm, '742'); assert.equal(r.fecha_pago, '2026-12-09'); assert.equal(r.fecha_operacion, '2026-12-11');
  assert.equal(r.num_recibo, 'MC/26/4688'); assert.equal(r.descripcion, 'Mensualidad de niños'); assert.equal(r.total, 90); assert.equal(r.metodo_pago, 'Domiciliacion bancaria');
}
assert.equal(columnasDeCabecera(['a', 'b']), null); // sin cabecera reconocible: orden de siempre
assert.equal(filasCRMaRegistros([fV]).registros[0].alumno, 'Laia Prueba');
console.log('OK facturación CRM (columnas por nombre)');
