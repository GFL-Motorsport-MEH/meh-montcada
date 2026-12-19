-- 0188: un calendario para cada centro (decisión de Gustavo, 19-dic). Las marcas, los eventos y formaciones, los colegios de referencia
-- (con sus días sin cole) y los enlaces públicos pasan a ser de un centro; centro_id vacío = «Común a todos los centros».
-- Lo que ya había es de Montcada (el calendario del PDF); el CEIP Jacinto Benavente, de Alcantarilla.
-- Quien está limitado a un centro solo ve lo de su centro y lo común (política restrictiva, como en el resto de Academia).
-- Además: «Sin clase» = «Festivo» (Gustavo): se deja de usar el tipo sin_clase y lo que hubiera pasa a festivo.
alter table public.ac_calendario_marcas add column if not exists centro_id uuid references public.centros(id);
alter table public.ac_calendario_eventos add column if not exists centro_id uuid references public.centros(id);
alter table public.ac_colegios_ref add column if not exists centro_id uuid references public.centros(id);
alter table public.ac_calendario_feeds add column if not exists centro_id uuid references public.centros(id);

update public.ac_calendario_marcas set centro_id = public.centro_principal() where centro_id is null;
update public.ac_calendario_eventos set centro_id = public.centro_principal() where centro_id is null;
update public.ac_colegios_ref set centro_id = coalesce((select id from public.centros where nombre ilike 'alcantarilla%' limit 1), public.centro_principal())
 where centro_id is null and (nombre ilike '%jacinto benavente%' or localidad ilike '%alcantarilla%');
update public.ac_colegios_ref set centro_id = public.centro_principal() where centro_id is null;
update public.ac_calendario_feeds set centro_id = public.centro_principal() where centro_id is null;

-- un mismo día puede ser festivo en los dos centros: la clave única incluye el centro (vacío = común cuenta como un valor más)
alter table public.ac_calendario_marcas drop constraint if exists ac_calendario_marcas_curso_id_fecha_tipo_key;
drop index if exists public.ac_calendario_marcas_curso_fecha_tipo_centro;
create unique index ac_calendario_marcas_curso_fecha_tipo_centro on public.ac_calendario_marcas (curso_id, fecha, tipo, centro_id) nulls not distinct;
create index if not exists ac_calendario_eventos_centro_idx on public.ac_calendario_eventos (centro_id);

-- «Sin clase» = «Festivo»
update public.ac_calendario_marcas m set tipo = 'festivo'
 where tipo = 'sin_clase' and not exists (select 1 from public.ac_calendario_marcas x where x.curso_id = m.curso_id and x.fecha = m.fecha and x.tipo = 'festivo' and x.centro_id is not distinct from m.centro_id);
delete from public.ac_calendario_marcas where tipo = 'sin_clase';

-- centro: lo suyo y lo común
create or replace function public.centro_o_comun(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_centro() is null or c is null or c = public.mi_centro()
$$;
do $$ declare t text; begin
  foreach t in array array['ac_calendario_marcas', 'ac_calendario_eventos', 'ac_colegios_ref', 'ac_calendario_feeds'] loop
    execute format('drop policy if exists centro on public.%I', t);
    execute format('create policy centro on public.%I as restrictive for all to authenticated using ((select public.centro_o_comun(centro_id))) with check ((select public.centro_o_comun(centro_id)))', t);
  end loop;
end $$;
drop policy if exists centro on public.ac_colegio_dias;
create policy centro on public.ac_colegio_dias as restrictive for all to authenticated
  using (exists (select 1 from public.ac_colegios_ref r where r.id = colegio_id and public.centro_o_comun(r.centro_id)))
  with check (exists (select 1 from public.ac_colegios_ref r where r.id = colegio_id and public.centro_o_comun(r.centro_id)));

-- fichar (0182): el festivo que cuenta es el del centro de la profesora o uno común
create or replace function public.tr_es_festivo(p_profile uuid, p_fecha date) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ac_calendario_marcas m where m.fecha = p_fecha and m.tipo in ('festivo', 'vacaciones', 'sin_clase')
    and (m.centro_id is null or m.centro_id = coalesce((select p.centro_id from public.ac_profesoras p where p.profile_id = p_profile and p.centro_id is not null limit 1),
                                                        (select pr.centro_id from public.profiles pr where pr.id = p_profile), public.centro_principal())))
$$;

create or replace function public.tr_fichar_horario(p_fecha date default current_date, p_solo_ver boolean default false)
returns setof public.tr_fichajes language plpgsql security definer set search_path = public as $$
declare
  v_yo uuid := auth.uid(); v_dia smallint := extract(isodow from p_fecha)::smallint;
  r record; t_ini int; t_fin int; c_ini int := null; c_fin int := null; tramos int[][] := '{}';
  i int; v public.tr_fichajes; ult int := 0;
begin
  if v_yo is null then raise exception 'Hay que entrar en la app.'; end if;
  if not p_solo_ver and p_fecha > current_date then raise exception 'No se puede fichar un día que todavía no ha llegado.'; end if;
  if not p_solo_ver and p_fecha < current_date - 31 then raise exception 'Solo se puede fichar el último mes. Para días anteriores, pídelo a dirección.'; end if;
  if public.tr_es_festivo(v_yo, p_fecha) then
    raise exception 'Ese día está marcado como festivo, vacaciones o sin clase en el calendario.';
  end if;
  for r in select (extract(hour from h.hora_inicio) * 60 + extract(minute from h.hora_inicio))::int as a,
                  (extract(hour from h.hora_fin) * 60 + extract(minute from h.hora_fin))::int as b
             from public.tr_horario_de(v_yo, p_fecha) h where h.dia = v_dia and h.tipo <> 'uno_a_uno' order by 1, 2 loop
    t_ini := round(r.a / 30.0)::int * 30; t_fin := round(r.b / 30.0)::int * 30;
    if t_fin <= t_ini then continue; end if;
    if c_ini is null then c_ini := t_ini; c_fin := t_fin;
    elsif t_ini <= c_fin then c_fin := greatest(c_fin, t_fin);
    else tramos := tramos || array[[c_ini, c_fin]]; c_ini := t_ini; c_fin := t_fin; end if;
  end loop;
  if c_ini is null then raise exception 'Ese día no tienes nada en tu horario. Si es un error, avisa con «Mi horario no es correcto».'; end if;
  tramos := tramos || array[[c_ini, c_fin]];
  for i in 1 .. array_length(tramos, 1) loop
    t_ini := (tramos[i][1] / 60) * 60; t_fin := t_ini + ((tramos[i][2] - tramos[i][1] + 59) / 60) * 60;
    t_ini := greatest(t_ini, ult); if t_fin <= t_ini then continue; end if; ult := t_fin;
    if p_solo_ver then -- vista previa: lo que se ficharía, sin guardar
      v := row(null, v_yo, p_fecha, make_time(t_ini / 60, 0, 0), make_time(least(t_fin / 60, 23), 0, 0), 'horario', null, now(), v_yo)::public.tr_fichajes;
      return next v; continue;
    end if;
    insert into public.tr_fichajes (profile_id, fecha, hora_inicio, hora_fin, tipo)
      values (v_yo, p_fecha, make_time(t_ini / 60, 0, 0), make_time(least(t_fin / 60, 23), 0, 0), 'horario')
      on conflict (profile_id, fecha, tipo, hora_inicio) do nothing returning * into v;
    if found then return next v; end if;
  end loop;
end $$;
