// Ventana de consulta: con qué pago/abono del banco está conciliado un gasto, o con qué gastos y remesas está conciliado un movimiento.
import { h, confirmar, fmtEUR2, fmtFecha, num } from './ui.js';
import * as db from './db.js';

function tabla(cab, filas) {
  return h('div', { class: 'table-wrap', style: 'overflow-x:auto' }, h('table', { class: 'data', style: 'width:100%;white-space:normal;font-size:.9em' }, h('thead', {}, h('tr', {}, cab.map((t, i) => h('th', { scope: 'col', class: t === 'Importe' || t === 'Cubre' ? 'num' : '' }, t)))),
    h('tbody', {}, filas.map((f) => h('tr', {}, f.map((c, i) => h('td', { class: cab[i] === 'Importe' || cab[i] === 'Cubre' ? 'num' : '' }, c)))))));
}
const mostrar = (titulo, contenido) => confirmar({ titulo, ok: 'Cerrar', texto: h('div', { class: 'ver-vinculos' }, contenido) });

// Gasto -> movimientos del banco con los que se ha conciliado
export async function verPagosDeGasto(g) {
  let filas = [];
  try { filas = await db.getVinculosGasto(g.id); } catch (ex) { await mostrar('Conciliación del gasto', h('p', {}, `No se ha podido consultar: ${ex.message}`)); return; }
  const cab = h('p', { class: 'muted small' }, `${g.empresa || ''} ${g.factura_nr || ''} · ${g.concepto || ''} · ${fmtEUR2(num(g.cantidad))}`);
  if (!filas.length) { await mostrar('Conciliación del gasto', h('div', {}, cab, h('p', {}, g.check_banca ? 'Está marcado como comprobado en el banco, pero sin detalle de movimientos enlazados.' : 'Este gasto no está conciliado con ningún movimiento del banco.'))); return; }
  const total = filas.reduce((s, x) => s + num(x.importe), 0);
  await mostrar(num(g.cantidad) < 0 ? 'Abono conciliado con' : 'Pagos conciliados con este gasto', h('div', {}, cab,
    tabla(['Fecha', 'Cuenta', 'Movimiento del banco', 'Importe', 'Cubre'], filas.map((x) => [fmtFecha(x.fecha), x.cuenta || '', x.concepto || '', fmtEUR2(num(x.mov_importe)), fmtEUR2(num(x.importe))])),
    h('p', { class: 'muted small' }, `Total cubierto: ${fmtEUR2(total)}${Math.abs(Math.abs(num(g.cantidad)) - Math.abs(total)) > 0.009 ? ` de ${fmtEUR2(Math.abs(num(g.cantidad)))}` : ''}`)));
}

// Bloque para la ficha del gasto: movimientos del banco conciliados (se carga al abrir la ficha, solo lectura)
export function bloqueConciliacionGasto(g) {
  const cuerpo = h('div', { class: 'full muted small' }, 'Cargando…');
  db.getVinculosGasto(g.id).then((filas) => {
    cuerpo.className = 'full'; cuerpo.replaceChildren();
    if (!filas.length) { cuerpo.append(h('p', { class: 'muted' }, g.check_banca ? 'Marcado como comprobado en el banco, pero sin movimientos enlazados.' : 'Sin conciliar: no está enlazado a ningún movimiento del banco.')); return; }
    const total = filas.reduce((s, x) => s + num(x.importe), 0), imp = Math.abs(num(g.cantidad));
    cuerpo.append(tabla(['Fecha', 'Cuenta', 'Movimiento del banco', 'Importe', 'Cubre'], filas.map((x) => [fmtFecha(x.fecha), x.cuenta || '', x.concepto || '', fmtEUR2(num(x.mov_importe)), fmtEUR2(num(x.importe))])),
      h('p', { class: 'muted small' }, `Total cubierto: ${fmtEUR2(Math.abs(total))} de ${fmtEUR2(imp)}${Math.abs(imp - Math.abs(total)) > 0.009 ? ` · falta ${fmtEUR2(imp - Math.abs(total))}` : ' · completo'}`));
  }).catch((ex) => { cuerpo.className = 'full muted small'; cuerpo.textContent = `No se ha podido consultar: ${ex.message}`; });
  return h('div', { class: 'form-section' }, h('h3', {}, 'Conciliación bancaria'), cuerpo);
}

// Movimiento -> gastos y remesas con los que se ha conciliado (datos ya cargados en la conciliación)
export async function verGastosDeMov(m, { enlaces, gastoPorId, movRem, devs = [], movs = [], nombreBanco = {} }) {
  const mis = enlaces.filter((e) => e.movimiento_id === m.id);
  const rems = movRem.filter((x) => x.movimiento_id === m.id);
  const cab = h('p', { class: 'muted small' }, `${fmtFecha(m.fecha)} · ${m.concepto || ''} · ${fmtEUR2(num(m.importe))}`);
  const partes = [cab];
  if (mis.length) partes.push(tabla(['Fecha factura', 'Empresa / nº', 'Concepto', 'Importe', 'Cubre'], mis.map((e) => { const g = gastoPorId().get(e.gasto_id); return g ? [fmtFecha(g.fecha_factura || g.fecha_pago), `${g.empresa || ''} ${g.factura_nr || ''}`, g.concepto || '', fmtEUR2(num(g.cantidad)), fmtEUR2(num(e.importe))] : ['', 'Gasto no encontrado', '', '', fmtEUR2(num(e.importe))]; })));
  if (rems.length) partes.push(tabla(['Mes', 'Banco', 'Concepto', 'Importe', 'Cubre'], rems.map((x) => [x.mes, nombreBanco[x.banco] || x.banco, 'Ingreso de remesas', fmtEUR2(num(x.importe)), fmtEUR2(num(x.importe))])));
  const dev = devs.filter((d) => d.movimiento_id === m.id || d.pago_id === m.id);
  if (dev.length) partes.push(tabla(['Fecha', 'Movimiento del banco', 'Relación', 'Importe', 'Cubre'], dev.map((d) => { const otro = movs.find((x) => x.id === (d.movimiento_id === m.id ? d.pago_id : d.movimiento_id)) || {}; return [fmtFecha(otro.fecha), otro.concepto || '', d.movimiento_id === m.id ? 'Pago que devuelve' : 'Devolución recibida', fmtEUR2(num(otro.importe)), fmtEUR2(num(d.importe))]; })));
  if (!mis.length && !rems.length && !dev.length) partes.push(h('p', {}, m.notas ? `Sin gastos enlazados. Comentario: ${m.notas}` : (m.estado === 'conciliado' ? 'Conciliado sin gastos enlazados (por total del mes o a mano).' : 'Este movimiento no tiene gastos enlazados.')));
  await mostrar('Conciliado con', h('div', {}, partes));
}
