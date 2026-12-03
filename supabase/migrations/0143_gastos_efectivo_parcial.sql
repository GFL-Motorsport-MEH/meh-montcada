alter table public.gastos add column if not exists efectivo_parcial numeric(12,2) not null default 0;
comment on column public.gastos.efectivo_parcial is 'Parte del gasto pagada en efectivo; se descuenta al comparar con el banco';
