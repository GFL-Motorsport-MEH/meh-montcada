-- Método de cobro asignado a mano a un ingreso del banco (domiciliación, TPV o transferencia). Ya aplicada en Supabase.
alter table public.movimientos_banco add column if not exists metodo_cobro text check (metodo_cobro in ('domiciliacion','tpv','transferencia'));
-- factcheck_banco_metodo pasa a respetar metodo_cobro (ver la función en la base de datos).
