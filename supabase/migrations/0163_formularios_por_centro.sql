-- Formularios por centro: cada formulario es de un centro (centro_id; vacío = centro principal) y solo lo ven/usan los de ese centro.
-- Las PLANTILLAS son de todos: no llevan centro y cualquier centro las ve y puede crear formularios a partir de ellas.
alter table public.ac_formularios add column if not exists centro_id uuid references public.centros(id) on delete set null;
update public.ac_formularios set centro_id = public.centro_principal() where not plantilla and centro_id is null;
update public.ac_formularios set centro_id = null where plantilla;
create index if not exists ac_formularios_centro_idx on public.ac_formularios (centro_id);

create or replace function public.formulario_centro_ok(f uuid)
returns boolean language sql stable security definer set search_path = public as $$
    select public.mi_centro() is null
        or exists (select 1 from public.ac_formularios x where x.id = f and (x.plantilla or public.centro_ok(x.centro_id)))
$$;
revoke execute on function public.formulario_centro_ok(uuid) from public, anon;
grant execute on function public.formulario_centro_ok(uuid) to authenticated;

-- restrictivas: se suman a las que ya había y solo quitan lo que es de otro centro
drop policy if exists centro on public.ac_formularios;
create policy centro on public.ac_formularios as restrictive for all to authenticated
    using (plantilla or public.centro_ok(centro_id)) with check (plantilla or public.centro_ok(centro_id));
drop policy if exists centro on public.ac_formulario_respuestas;
create policy centro on public.ac_formulario_respuestas as restrictive for all to authenticated
    using (public.formulario_centro_ok(formulario_id)) with check (public.formulario_centro_ok(formulario_id));
