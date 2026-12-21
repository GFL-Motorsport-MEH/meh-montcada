-- Gastos de formularios: privacidad al enlazar facturas de Gastos (pedido de Gustavo, 22-dic-2026).
--   * Solo el propietario (Gustavo) busca libremente en Gastos desde un formulario.
--   * Los demás solo ven y enlazan gastos con EXACTAMENTE el mismo importe que la línea, y nunca nóminas.
--   * Los datos de una nómina enlazada solo se enseñan si la enlazó el propietario.
-- Todo se comprueba en el servidor (funciones SECURITY DEFINER + trigger), no solo en la pantalla.

-- 1) marca de propietario en el perfil (solo se cambia desde el servidor: ni siquiera un administrador desde la web)
alter table public.profiles add column if not exists propietario boolean not null default false;
create or replace function public.profiles_propietario_fijo() returns trigger language plpgsql as $$
begin
  if new.propietario is distinct from old.propietario and auth.uid() is not null then
    raise exception 'La marca de propietario solo se cambia desde el servidor.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_propietario_fijo on public.profiles;
create trigger profiles_propietario_fijo before update of propietario on public.profiles for each row execute function public.profiles_propietario_fijo();
update public.profiles set propietario = true where nombre = 'Gustavo' and rol = 'admin';

create or replace function public.es_propietario() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select propietario from public.profiles where id = auth.uid() and activo), false);
$$;

-- ¿es nómina? (tipo «Nomina»/«Nómina»)
create or replace function public.gasto_es_nomina(p_tipo text) returns boolean language sql immutable as $$
  select lower(translate(coalesce(p_tipo, ''), 'óÓ', 'oo')) like 'nomina%';
$$;

-- 2) buscar un gasto para enlazarlo a un formulario
create or replace function public.form_buscar_gastos(p_texto text default null, p_importe numeric default null)
returns table (id uuid, empresa text, concepto text, cantidad numeric, fecha_factura date, factura_nr text, link_factura text)
language plpgsql stable security definer set search_path = public as $$
declare t text := nullif(trim(regexp_replace(coalesce(p_texto, ''), '[%,()_\\]', ' ', 'g')), '');
begin
  if not (select public.perm_edita('ac_formularios')) then raise exception 'No tienes permiso para añadir gastos a los formularios.'; end if;
  if public.es_propietario() then
    if t is null and p_importe is null then return; end if;
    return query select g.id, g.empresa, g.concepto, g.cantidad, g.fecha_factura, g.factura_nr, g.link_factura from public.gastos g
      where (t is null or g.empresa ilike '%'||t||'%' or g.concepto ilike '%'||t||'%' or g.factura_nr ilike '%'||t||'%')
        and (p_importe is null or abs(g.cantidad - p_importe) < 0.005)
        and ((select public.mi_centro()) is null or public.centro_ok(g.centro_id))
      order by g.fecha_factura desc nulls last limit 15;
  else
    if p_importe is null or p_importe = 0 then return; end if; -- sin importe no se enseña nada
    return query select g.id, g.empresa, g.concepto, g.cantidad, g.fecha_factura, g.factura_nr, g.link_factura from public.gastos g
      where abs(g.cantidad - p_importe) < 0.005
        and not public.gasto_es_nomina(g.tipo)
        and (t is null or g.empresa ilike '%'||t||'%' or g.concepto ilike '%'||t||'%' or g.factura_nr ilike '%'||t||'%')
        and ((select public.mi_centro()) is null or public.centro_ok(g.centro_id))
      order by g.fecha_factura desc nulls last limit 15;
  end if;
end $$;

-- 3) datos de los gastos ya enlazados en un formulario (concepto, nº de factura y enlace a la factura)
create or replace function public.form_gastos_enlazados(p_formulario uuid)
returns table (linea_id uuid, gasto_id uuid, visible boolean, empresa text, concepto text, cantidad numeric, fecha_factura date, factura_nr text, link_factura text)
language plpgsql stable security definer set search_path = public as $$
declare yo_prop boolean := public.es_propietario();
begin
  if (select public.perm_alcance('ac_formularios')) is null then raise exception 'No tienes permiso para ver los formularios.'; end if;
  return query
    select fg.id, g.id,
      (yo_prop or not public.gasto_es_nomina(g.tipo) or exists (select 1 from public.profiles p where p.id = fg.created_by and p.propietario)) as visible,
      g.empresa, g.concepto, g.cantidad, g.fecha_factura, g.factura_nr, g.link_factura
    from public.ac_formulario_gastos fg join public.gastos g on g.id = fg.gasto_id
    where fg.formulario_id = p_formulario
      and exists (select 1 from public.ac_formularios f where f.id = p_formulario and (f.centro_id is null or (select public.mi_centro()) is null or public.centro_ok(f.centro_id)));
end $$;
-- lo que no es visible se devuelve vacío (solo se sabe que hay un enlace)
create or replace function public.form_gastos_enlazados_seguro(p_formulario uuid)
returns table (linea_id uuid, gasto_id uuid, visible boolean, empresa text, concepto text, cantidad numeric, fecha_factura date, factura_nr text, link_factura text)
language sql stable security definer set search_path = public as $$
  select e.linea_id, e.gasto_id, e.visible,
    case when e.visible then e.empresa end, case when e.visible then e.concepto end, case when e.visible then e.cantidad end,
    case when e.visible then e.fecha_factura end, case when e.visible then e.factura_nr end, case when e.visible then e.link_factura end
  from public.form_gastos_enlazados(p_formulario) e;
$$;
revoke execute on function public.form_gastos_enlazados(uuid) from public, anon, authenticated;

-- 4) al guardar: quien no es el propietario no puede enlazar nóminas ni gastos de otro importe (aunque se salte la pantalla)
create or replace function public.form_gasto_enlace_ok() returns trigger language plpgsql security definer set search_path = public as $$
declare g record;
begin
  if new.gasto_id is null or public.es_propietario() or auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.gasto_id is not distinct from old.gasto_id and new.importe is not distinct from old.importe then return new; end if;
  select cantidad, tipo into g from public.gastos where id = new.gasto_id;
  if not found then raise exception 'Ese gasto no existe.'; end if;
  if public.gasto_es_nomina(g.tipo) then raise exception 'Las nóminas solo las puede enlazar el propietario.'; end if;
  if abs(coalesce(g.cantidad, 0) - coalesce(new.importe, 0)) >= 0.005 then raise exception 'Solo se puede enlazar un gasto con el mismo importe.'; end if;
  return new;
end $$;
drop trigger if exists form_gasto_enlace_ok on public.ac_formulario_gastos;
create trigger form_gasto_enlace_ok before insert or update on public.ac_formulario_gastos for each row execute function public.form_gasto_enlace_ok();

grant execute on function public.form_buscar_gastos(text, numeric) to authenticated;
grant execute on function public.form_gastos_enlazados_seguro(uuid) to authenticated;
grant execute on function public.es_propietario() to authenticated;
