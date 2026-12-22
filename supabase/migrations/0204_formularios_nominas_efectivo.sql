-- Gastos de formularios (22-dic-2026, decisión de Gustavo): quien no es el propietario SÍ puede ver y enlazar una nómina,
-- pero solo si coincide al 100 % con el importe y se pagó en efectivo. Cualquier otra nómina la enlaza Gustavo.
create or replace function public.gasto_nomina_permitida(p_tipo text, p_metodo text) returns boolean language sql immutable as $$
  select not public.gasto_es_nomina(p_tipo) or lower(coalesce(p_metodo, '')) like 'efectivo%';
$$;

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
        and public.gasto_nomina_permitida(g.tipo, g.metodo_pago)
        and (t is null or g.empresa ilike '%'||t||'%' or g.concepto ilike '%'||t||'%' or g.factura_nr ilike '%'||t||'%')
        and ((select public.mi_centro()) is null or public.centro_ok(g.centro_id))
      order by g.fecha_factura desc nulls last limit 15;
  end if;
end $$;

create or replace function public.form_gastos_enlazados(p_formulario uuid)
returns table (linea_id uuid, gasto_id uuid, visible boolean, empresa text, concepto text, cantidad numeric, fecha_factura date, factura_nr text, link_factura text)
language plpgsql stable security definer set search_path = public as $$
declare yo_prop boolean := public.es_propietario();
begin
  if (select public.perm_alcance('ac_formularios')) is null then raise exception 'No tienes permiso para ver los formularios.'; end if;
  return query
    select fg.id, g.id,
      (yo_prop
        or exists (select 1 from public.profiles p where p.id = fg.created_by and p.propietario)
        or (public.gasto_nomina_permitida(g.tipo, g.metodo_pago) and (not public.gasto_es_nomina(g.tipo) or abs(g.cantidad - fg.importe) < 0.005))) as visible,
      g.empresa, g.concepto, g.cantidad, g.fecha_factura, g.factura_nr, g.link_factura
    from public.ac_formulario_gastos fg join public.gastos g on g.id = fg.gasto_id
    where fg.formulario_id = p_formulario
      and exists (select 1 from public.ac_formularios f where f.id = p_formulario and (f.centro_id is null or (select public.mi_centro()) is null or public.centro_ok(f.centro_id)));
end $$;
revoke execute on function public.form_gastos_enlazados(uuid) from public, anon, authenticated;

create or replace function public.form_gasto_enlace_ok() returns trigger language plpgsql security definer set search_path = public as $$
declare g record;
begin
  if new.gasto_id is null or public.es_propietario() or auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.gasto_id is not distinct from old.gasto_id and new.importe is not distinct from old.importe then return new; end if;
  select cantidad, tipo, metodo_pago into g from public.gastos where id = new.gasto_id;
  if not found then raise exception 'Ese gasto no existe.'; end if;
  if not public.gasto_nomina_permitida(g.tipo, g.metodo_pago) then raise exception 'Esa nómina solo la puede enlazar el propietario (solo se enlazan nóminas pagadas en efectivo).'; end if;
  if abs(coalesce(g.cantidad, 0) - coalesce(new.importe, 0)) >= 0.005 then raise exception 'Solo se puede enlazar un gasto con el mismo importe.'; end if;
  return new;
end $$;
