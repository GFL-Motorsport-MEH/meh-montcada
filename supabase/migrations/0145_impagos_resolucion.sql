-- 0145: cómo se resolvió un impago: null = pendiente; baja_sin_pago (alumno que se va y no paga: sin factura, comentario para la gestoría);
-- pagado_transferencia / pagado_tpv / pagado_efectivo (devolvió el recibo pero lo ha pagado; la transferencia se vincula en recuperado_mov_id)
alter table public.movimiento_impagos add column if not exists resolucion text
  check (resolucion is null or resolucion in ('baja_sin_pago','pagado_transferencia','pagado_tpv','pagado_efectivo'));
