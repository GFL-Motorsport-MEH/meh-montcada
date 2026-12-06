-- 0144: impagos / devoluciones de recibos como INFORMACIÓN: el movimiento negativo del banco se asocia a un alumno (y, si se quiere,
-- a la cuota de Pagos que devuelve) y más adelante a la transferencia con la que el alumno lo recupera. No resta de los ingresos de remesas.
create table if not exists public.movimiento_impagos (
    id uuid primary key default gen_random_uuid(),
    movimiento_id uuid not null unique references public.movimientos_banco(id) on delete cascade,
    alumno_id uuid references public.ac_alumnos(id) on delete set null,
    cuota_id uuid references public.ac_cuotas(id) on delete set null,
    recuperado_mov_id uuid references public.movimientos_banco(id) on delete set null,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid(),
    updated_at timestamptz not null default now()
);
create index if not exists movimiento_impagos_alumno_idx on public.movimiento_impagos (alumno_id);
create index if not exists movimiento_impagos_recup_idx on public.movimiento_impagos (recuperado_mov_id);
alter table public.movimiento_impagos enable row level security;
create policy "empleados leen impagos banco" on public.movimiento_impagos for select to authenticated using (public.usuario_activo());
create policy "empleados crean impagos banco" on public.movimiento_impagos for insert to authenticated with check (public.usuario_activo());
create policy "empleados editan impagos banco" on public.movimiento_impagos for update to authenticated using (public.usuario_activo()) with check (public.usuario_activo());
create policy "empleados quitan impagos banco" on public.movimiento_impagos for delete to authenticated using (public.usuario_activo());
create policy centro on public.movimiento_impagos as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or public.centro_ok((select m.centro_id from public.movimientos_banco m where m.id = movimiento_id)))
    with check ((select public.mi_centro()) is null or public.centro_ok((select m.centro_id from public.movimientos_banco m where m.id = movimiento_id)));
create or replace trigger zz_auditar after insert or update or delete on public.movimiento_impagos for each row execute function public.auditar();
