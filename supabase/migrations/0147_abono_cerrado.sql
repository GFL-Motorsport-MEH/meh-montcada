-- 0147: abonos / notas de crédito que se dan por finalizados sin ingreso en el banco (con comentario) para que salgan de «pendientes de cobrar».
alter table public.gastos add column if not exists abono_cerrado boolean not null default false;
alter table public.gastos add column if not exists abono_cerrado_nota text;
