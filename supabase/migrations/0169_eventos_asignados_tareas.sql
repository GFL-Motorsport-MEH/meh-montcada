-- 0169: Calendario global ↔ trabajadores, Reuniones y Tareas (17-dic-2026).
--  · ac_evento_asignados: a quién se asigna una formación / evento. Si el evento pide asistencia, cada persona marca «He asistido».
--    La persona asignada ve el evento aunque no tenga permiso del calendario, y solo puede marcar su propia asistencia.
--  · ac_calendario_eventos.pide_asistencia: el evento pide confirmar asistencia a los asignados.
--  · ac_calendario_eventos.en_tareas: el evento sale también en el calendario de Reuniones y de Tareas (por defecto sí).
--  · ac_calendario_eventos.reunion_id: evento creado desde una reunión que se quiere ver en el calendario global
--    (por defecto las reuniones NO salen en el calendario global; solo si se marca).
alter table public.ac_calendario_eventos add column if not exists pide_asistencia boolean not null default false;
alter table public.ac_calendario_eventos add column if not exists en_tareas boolean not null default true;
alter table public.ac_calendario_eventos add column if not exists reunion_id uuid references public.ac_reuniones(id) on delete cascade;
create unique index if not exists ac_calendario_eventos_reunion_uq on public.ac_calendario_eventos (reunion_id) where reunion_id is not null;

create table if not exists public.ac_evento_asignados (
    id uuid primary key default gen_random_uuid(),
    evento_id uuid not null references public.ac_calendario_eventos(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    asistio boolean,
    marcado_at timestamptz,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    unique (evento_id, profile_id)
);
create index if not exists ac_evento_asignados_profile_idx on public.ac_evento_asignados (profile_id);
drop trigger if exists ac_evento_asignados_set_updated on public.ac_evento_asignados;
create trigger ac_evento_asignados_set_updated before update on public.ac_evento_asignados for each row execute procedure public.set_updated_audit();
alter table public.ac_evento_asignados enable row level security;
drop policy if exists leer on public.ac_evento_asignados;
create policy leer on public.ac_evento_asignados for select to authenticated
    using (profile_id = (select auth.uid()) or public.perm_alguno('ac_grupos', 'ac_calendario'));
drop policy if exists insertar on public.ac_evento_asignados;
create policy insertar on public.ac_evento_asignados for insert to authenticated with check (public.perm_edita_todo('ac_calendario'));
drop policy if exists modificar on public.ac_evento_asignados;
create policy modificar on public.ac_evento_asignados for update to authenticated
    using (profile_id = (select auth.uid()) or public.perm_edita_todo('ac_calendario'))
    with check (profile_id = (select auth.uid()) or public.perm_edita_todo('ac_calendario'));
drop policy if exists borrar on public.ac_evento_asignados;
create policy borrar on public.ac_evento_asignados for delete to authenticated using (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_evento_asignados to authenticated;

-- quien está asignado ve el evento; quien ve Tareas ve los eventos marcados «en Tareas» (salvo los internos)
drop policy if exists leer_asignado on public.ac_calendario_eventos;
create policy leer_asignado on public.ac_calendario_eventos for select to authenticated
    using (exists (select 1 from public.ac_evento_asignados a where a.evento_id = ac_calendario_eventos.id and a.profile_id = (select auth.uid())));
drop policy if exists leer_tareas on public.ac_calendario_eventos;
create policy leer_tareas on public.ac_calendario_eventos for select to authenticated
    using (en_tareas and audiencia <> 'interno' and public.perm_alguno('ac_tareas'));
-- crear el evento de una reunión: también quien edita Tareas (las reuniones están dentro de Tareas)
drop policy if exists escribir_reunion on public.ac_calendario_eventos;
create policy escribir_reunion on public.ac_calendario_eventos for all to authenticated
    using (reunion_id is not null and public.perm_edita_todo('ac_tareas'))
    with check (reunion_id is not null and public.perm_edita_todo('ac_tareas'));
