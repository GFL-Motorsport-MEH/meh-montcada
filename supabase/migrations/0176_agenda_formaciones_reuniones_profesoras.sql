-- 0176 (17-dic-2026): Agenda.
--  · Formaciones: notas/aprendizajes (ac_calendario_eventos.aprendizajes) y tareas que salen de una formación (ac_tareas.evento_id).
--    Escriben los aprendizajes quien edita el Calendario, quien está asignado a la formación o quien ve todas las tareas (RPC evento_aprendizajes).
--  · Profesoras: por defecto «editar lo suyo» en Agenda (solo sus tareas). Más permisos, en Usuarios › Permisos › quién ve las tareas de quién.
--  · Reuniones: la de Profesoras la ve cualquiera con Agenda; Coordinación y las demás solo con el permiso nuevo ac_reuniones.
alter table public.ac_calendario_eventos add column if not exists aprendizajes text;
alter table public.ac_tareas add column if not exists evento_id uuid references public.ac_calendario_eventos(id) on delete set null;
create index if not exists ac_tareas_evento_idx on public.ac_tareas (evento_id) where evento_id is not null;

create or replace function public.evento_aprendizajes(p_id uuid, p_texto text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.perm_edita_todo('ac_calendario') or public.perm_edita_todo('ac_tareas')
          or exists (select 1 from public.ac_evento_asignados a where a.evento_id = p_id and a.profile_id = auth.uid())) then
    raise exception 'No tienes permiso para escribir en esta formación';
  end if;
  update public.ac_calendario_eventos set aprendizajes = nullif(btrim(p_texto), ''), updated_at = now(), updated_by = auth.uid() where id = p_id;
end $$;
grant execute on function public.evento_aprendizajes(uuid, text) to authenticated;

insert into public.rol_permisos (rol, permiso, alcance, editar) values ('profesora', 'ac_tareas', 'propio', true)
  on conflict (rol, permiso) do update set alcance = 'propio', editar = true;
insert into public.rol_permisos (rol, permiso, alcance, editar) values ('direccion', 'ac_reuniones', 'todo', true), ('coordinacion', 'ac_reuniones', 'todo', true)
  on conflict (rol, permiso) do nothing;

create or replace function public.reunion_ve(p_tipo text) returns boolean language sql stable security definer set search_path = public as $$
  select public.perm_alcance('ac_tareas') is not null and (p_tipo = 'profesoras' or public.perm_alcance('ac_reuniones') is not null);
$$;
create or replace function public.reunion_edita(p_tipo text) returns boolean language sql stable security definer set search_path = public as $$
  select public.perm_edita('ac_tareas') and (p_tipo = 'profesoras' or public.perm_edita('ac_reuniones'));
$$;
create or replace function public.reunion_id_ve(p_id uuid, p_editar boolean) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when p_editar then public.reunion_edita(r.tipo) else public.reunion_ve(r.tipo) end from public.ac_reuniones r where r.id = p_id), false);
$$;
alter policy leer on public.ac_reuniones using (public.reunion_ve(tipo));
alter policy insertar on public.ac_reuniones with check (public.reunion_edita(tipo));
alter policy modificar on public.ac_reuniones using (public.reunion_edita(tipo)) with check (public.reunion_edita(tipo));
alter policy leer on public.ac_reunion_temas using (public.reunion_id_ve(reunion_id, false));
alter policy insertar on public.ac_reunion_temas with check (public.reunion_id_ve(reunion_id, true));
alter policy modificar on public.ac_reunion_temas using (public.reunion_id_ve(reunion_id, true)) with check (public.reunion_id_ve(reunion_id, true));
alter policy borrar on public.ac_reunion_temas using (public.reunion_id_ve(reunion_id, true));
