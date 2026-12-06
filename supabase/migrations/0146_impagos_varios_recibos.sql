-- 0146: una devolución del banco puede incluir varios recibos impagados (de varios alumnos): una fila por recibo con su importe.
alter table public.movimiento_impagos drop constraint if exists movimiento_impagos_movimiento_id_key;
alter table public.movimiento_impagos add column if not exists importe numeric(12,2);
