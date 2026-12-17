-- 0175 (17-dic-2026): Agenda/Tareas «lo suyo». Solo admin y quien tenga «ver todo» (Dirección) ven las tareas de todos.
-- «Lo suyo» = asignadas a la persona, creadas por ella o de quien le hayan dado permiso (ac_tareas_compartir).
create table if not exists public.ac_tareas_compartir (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.profiles(id) on delete cascade,   -- quien ve
  de_usuario uuid not null references public.profiles(id) on delete cascade,   -- de quién ve las tareas
  editar boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (usuario_id, de_usuario),
  check (usuario_id <> de_usuario)
);
alter table public.ac_tareas_compartir enable row level security;
create policy leer on public.ac_tareas_compartir for select using (usuario_id = (select auth.uid()) or (select public.perm_ve('ac_tareas')));
create policy escribir on public.ac_tareas_compartir for all using ((select public.perm_edita_todo('ac_tareas'))) with check ((select public.perm_edita_todo('ac_tareas')));

create or replace function public.tarea_area_ok(a text) returns boolean language sql stable security definer set search_path = public as $$
  select a in ('aca', 'centro') or public.perm_ve('ac_pagos');
$$;
create or replace function public.tarea_ve(asig uuid, creador uuid, a text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or (public.tarea_area_ok(a) and (
      public.perm_alcance('ac_tareas') = 'todo'
      or (public.perm_alcance('ac_tareas') = 'propio' and (asig = pr.id or creador = pr.id
          or exists (select 1 from public.ac_tareas_compartir c where c.usuario_id = pr.id and c.de_usuario = asig)))))
    from public.profiles pr where pr.id = auth.uid() and pr.activo), false);
$$;
create or replace function public.tarea_edita(asig uuid, creador uuid, a text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or (public.perm_edita('ac_tareas') and public.tarea_area_ok(a) and (
      public.perm_alcance('ac_tareas') = 'todo'
      or (public.perm_alcance('ac_tareas') = 'propio' and (asig = pr.id or creador = pr.id
          or exists (select 1 from public.ac_tareas_compartir c where c.usuario_id = pr.id and c.de_usuario = asig and c.editar)))))
    from public.profiles pr where pr.id = auth.uid() and pr.activo), false);
$$;

alter policy leer on public.ac_tareas using (public.tarea_ve(asignado_a, created_by, area));
alter policy insertar on public.ac_tareas with check (public.tarea_edita(asignado_a, created_by, area));
alter policy modificar on public.ac_tareas using (public.tarea_edita(asignado_a, created_by, area)) with check (public.perm_edita('ac_tareas') and public.tarea_area_ok(area));
alter policy borrar on public.ac_tareas using (public.tarea_area_ok(area) and ((select public.perm_edita_todo('ac_tareas')) or (public.perm_edita('ac_tareas') and created_by = (select auth.uid()))));

-- reuniones, temas y mejoras: las ve quien tenga Agenda (lo suyo o todo) y las edita quien pueda editar
alter policy leer on public.ac_reuniones using ((select public.perm_alcance('ac_tareas')) is not null);
alter policy insertar on public.ac_reuniones with check ((select public.perm_edita('ac_tareas')));
alter policy modificar on public.ac_reuniones using ((select public.perm_edita('ac_tareas'))) with check ((select public.perm_edita('ac_tareas')));
alter policy leer on public.ac_reunion_temas using ((select public.perm_alcance('ac_tareas')) is not null);
alter policy insertar on public.ac_reunion_temas with check ((select public.perm_edita('ac_tareas')));
alter policy modificar on public.ac_reunion_temas using ((select public.perm_edita('ac_tareas'))) with check ((select public.perm_edita('ac_tareas')));
alter policy borrar on public.ac_reunion_temas using ((select public.perm_edita('ac_tareas')));
alter policy leer on public.ac_mejoras_software using ((select public.perm_alcance('ac_tareas')) is not null);
alter policy insertar on public.ac_mejoras_software with check ((select public.perm_edita('ac_tareas')));
alter policy modificar on public.ac_mejoras_software using ((select public.perm_edita('ac_tareas'))) with check ((select public.perm_edita('ac_tareas')));
alter policy escribir_reunion on public.ac_calendario_eventos using (reunion_id is not null and public.perm_edita('ac_tareas')) with check (reunion_id is not null and public.perm_edita('ac_tareas'));

-- Coordinación pasa a «editar lo suyo» (Dirección sigue con «editar todo»; admin siempre todo)
update public.rol_permisos set alcance = 'propio', editar = true where rol = 'coordinacion' and permiso = 'ac_tareas';
