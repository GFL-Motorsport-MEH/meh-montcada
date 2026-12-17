// «Gastos B»: pagos en EFECTIVO y SIN FACTURA. Tienen que cumplirse las dos cosas (hay facturas pagadas en efectivo que sí tienen factura).
// Viven en su propia pestaña (todos los cursos y centros): no salen en la hoja de Gastos ni en lo que se envía a la gestoría.
// En los balances sí cuentan, salvo que se elija verlos «sin gastos B».
export const esGastoB = (g) => !!g && /efectivo|caja/i.test(String(g.metodo_pago || '')) && (g.sin_factura === true || g.sin_factura === 'true');
export const sinGastosB = (lista) => (lista || []).filter((g) => !esGastoB(g));
