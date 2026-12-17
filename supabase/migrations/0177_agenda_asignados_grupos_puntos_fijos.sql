-- 0177 (18-dic-2026): Agenda.
--  · Tareas con varias personas asignadas: ac_tareas.asignados (uuid[]). asignado_a sigue siendo la primera (compatibilidad).
--    Ver y editar cuenta para cualquiera de las asignadas (y lo compartido con cualquiera de ellas).
--  · Grupos para asignar tareas (ac_tareas_grupos): los crea Administración/Dirección; al elegir un grupo se asignan sus miembros.
--  · Puntos fijos de las reuniones (ac_reunion_plantilla, por tipo): salen siempre; ac_reunion_temas.plantilla_id enlaza el tema de cada reunión.
alter table public.ac_tareas add column if not exists asignados uuid[] not null default '{}';
update public.ac_tareas set asignados = array[asignado_a] where asignado_a is not null and cardinality(asignados) = 0;
create index if not exists ac_tareas_asignados_idx on public.ac_tareas using gin (asignados);

create or replace function public.ac_tareas_asignados_sync() returns trigger language plpgsql as $$
begin
  if new.asignados is null then new.asignados := '{}'; end if;
  if tg_op = 'UPDATE' and new.asignado_a is distinct from old.asignado_a and new.asignados = old.asignados then
    new.asignados := case when new.asignado_a is null then '{}'::uuid[] else array[new.asignado_a] end;
  elsif tg_op = 'INSERT' and cardinality(new.asignados) = 0 and new.asignado_a is not null then
    new.asignados := array[new.asignado_a];
  end if;
  new.asignado_a := new.asignados[1];
  return new;
end $$;
drop trigger if exists ac_tareas_asignados_sync on public.ac_tareas;
create trigger ac_tareas_asignados_sync before insert or update on public.ac_tareas for each row execute procedure public.ac_tareas_asignados_sync();

create or replace function public.tarea_ve2(asigs uuid[], creador uuid, a text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or (public.tarea_area_ok(a) and (
      public.perm_alcance('ac_tareas') = 'todo'
      or (public.perm_alcance('ac_tareas') = 'propio' and (pr.id = any(asigs) or creador = pr.id
          or exists (select 1 from public.ac_tareas_compartir c where c.usuario_id = pr.id and c.de_usuario = any(asigs))))))
    from public.profiles pr where pr.id = auth.uid() and pr.activo), false);
$$;
create or replace function public.tarea_edita2(asigs uuid[], creador uuid, a text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or (public.perm_edita('ac_tareas') and public.tarea_area_ok(a) and (
      public.perm_alcance('ac_tareas') = 'todo'
      or (public.perm_alcance('ac_tareas') = 'propio' and (pr.id = any(asigs) or creador = pr.id
          or exists (select 1 from public.ac_tareas_compartir c where c.usuario_id = pr.id and c.de_usuario = any(asigs) and c.editar)))))
    from public.profiles pr where pr.id = auth.uid() and pr.activo), false);
$$;
alter policy leer on public.ac_tareas using (public.tarea_ve2(asignados, created_by, area));
alter policy insertar on public.ac_tareas with check (public.tarea_edita2(asignados, created_by, area) or (public.perm_edita('ac_tareas') and public.tarea_area_ok(area) and created_by = (select auth.uid())));
alter policy modificar on public.ac_tareas using (public.tarea_edita2(asignados, created_by, area));

create table if not exists public.ac_tareas_grupos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  miembros uuid[] not null default '{}',
  orden integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.ac_tareas_grupos enable row level security;
create policy leer on public.ac_tareas_grupos for select using ((select public.perm_alcance('ac_tareas')) is not null);
create policy escribir on public.ac_tareas_grupos for all using ((select public.perm_edita_todo('ac_tareas'))) with check ((select public.perm_edita_todo('ac_tareas')));

create table if not exists public.ac_reunion_plantilla (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('coordinacion', 'profesoras', 'otra')),
  texto text not null,
  orden integer not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.ac_reunion_plantilla enable row level security;
create policy leer on public.ac_reunion_plantilla for select using (public.reunion_ve(tipo));
create policy escribir on public.ac_reunion_plantilla for all using (public.reunion_edita(tipo)) with check (public.reunion_edita(tipo));
alter table public.ac_reunion_temas add column if not exists plantilla_id uuid references public.ac_reunion_plantilla(id) on delete set null;
insert into public.ac_reunion_plantilla (tipo, texto, orden)
  select 'profesoras', x.t, x.o from (values ('TALLERES', 1), ('PROBLEMAS', 2), ('EXTRAESCOLARES', 3), ('TEENS/ADULTS', 4), ('ALUMNOS POSITIVOS', 5), ('IDEAS/SUGERENCIAS', 6)) as x(t, o)
  where not exists (select 1 from public.ac_reunion_plantilla where tipo = 'profesoras');
