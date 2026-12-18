-- 0183 (18-dic-2026): gastos de los formularios (sobre todo de actividades: Fun Days, Camps, Storytime…).
-- Cada edición puede tener sus gastos (concepto, importe, fecha, proveedor) y, si se quiere, enlazar un gasto ya registrado
-- en Gastos (gasto_id). Sirve para ver en Formularios lo gastado y el balance (cobrado − gastos) de cada edición y de su plantilla.
-- No toca la contabilidad: los gastos de Gastos ya cuentan allí; aquí solo se enlazan.
create table if not exists public.ac_formulario_gastos (
  id uuid primary key default gen_random_uuid(),
  formulario_id uuid not null references public.ac_formularios(id) on delete cascade,
  concepto text not null,
  importe numeric(12,2) not null default 0,
  fecha date,
  proveedor text,
  notas text,
  gasto_id uuid references public.gastos(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid
);
create index if not exists ac_formulario_gastos_form_idx on public.ac_formulario_gastos (formulario_id);
alter table public.ac_formulario_gastos enable row level security;
-- se ven y se cambian como el formulario al que pertenecen (sus políticas, incluida la de centro, se aplican en el exists)
create policy leer on public.ac_formulario_gastos for select using ((select public.perm_alcance('ac_formularios')) is not null and exists (select 1 from public.ac_formularios f where f.id = formulario_id));
create policy escribir on public.ac_formulario_gastos for all using ((select public.perm_edita('ac_formularios')) and exists (select 1 from public.ac_formularios f where f.id = formulario_id))
  with check ((select public.perm_edita('ac_formularios')) and exists (select 1 from public.ac_formularios f where f.id = formulario_id));
