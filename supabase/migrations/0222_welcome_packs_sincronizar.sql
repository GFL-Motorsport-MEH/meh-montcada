-- Welcome Packs (28-dic-2026, 2.ª parte): packs con vida propia, sincronizar con la matrícula y estados pedido/recibido.
--   ac_wp_packs: cada pack de materiales de un nivel (número). Sigue existiendo aunque se quede sin alumnos («Pack disponible»).
--                pedido / recibido (con fecha si se sabe).
--   ac_wp_matricula(curso): nivel y día de taller de cada alumno según sus grupos de hoy (Día 1 = lunes y martes; Día 2 = miércoles,
--                jueves y viernes; extraescolares según Talleres › Días de taller: Elvira Día 1, Fedac Día 2, Mas Rampinyó como clase normal).
--   ac_wp_sincronizar(curso): quita a los que ya no están (baja o cambio de nivel: su pack o su hueco quedan libres), apunta los cambios
--                de día (si chocan en el pack, los mueve a un hueco libre) y mete a los nuevos en el hueco que les toca. Todo queda en el registro.

create table if not exists public.ac_wp_packs (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null,
    nivel text not null,
    numero integer not null check (numero > 0),
    pedido boolean not null default false,
    pedido_at date,
    recibido boolean not null default false,
    recibido_at date,
    nota text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id) on delete set null,
    unique (curso_id, nivel, numero)
);
alter table public.ac_wp_packs enable row level security;
create policy leer on public.ac_wp_packs for select to authenticated using (public.perm_ve('ac_biblioteca'));
create policy insertar on public.ac_wp_packs for insert to authenticated with check (public.perm_edita_todo('ac_biblioteca'));
create policy modificar on public.ac_wp_packs for update to authenticated using (public.perm_edita_todo('ac_biblioteca')) with check (public.perm_edita_todo('ac_biblioteca'));
create policy borrar on public.ac_wp_packs for delete to authenticated using (public.perm_edita_todo('ac_biblioteca'));
grant select, insert, update, delete on public.ac_wp_packs to authenticated;
create trigger ac_wp_packs_set_updated before update on public.ac_wp_packs for each row execute procedure public.set_updated_audit();

-- registro: textos más claros y también los packs
create or replace function public.ac_wp_registrar() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; nom text; txt text; dtx jsonb := '{"dos":"2 días","d1":"Día 1","d2":"Día 2"}'; art jsonb := '{"completo":"completos","materiales":"packs de materiales","libros":"libros (L+M)"}';
        tip jsonb := '{"stock_anterior":"Stock anterior","pedido":"Pedido","ajuste":"Ajuste","devolucion":"Devolución"}'; quedan int;
begin
  if coalesce(current_setting('meh.wp_sin_registro', true), '') = 'on' then return coalesce(new, old); end if;
  r := coalesce(new, old);
  if tg_table_name = 'ac_wp_alumnos' then
    select trim(coalesce(nombre, '') || ' ' || coalesce(apellidos, '')) into nom from ac_alumnos where id = r.alumno_id;
    if tg_op = 'INSERT' then
      txt := format('%s: entra%s%s', nom, case when new.pack is not null then ' en el pack ' || new.pack else '' end, coalesce(' (' || (dtx->>new.dia) || ')', ''));
    elsif tg_op = 'DELETE' then
      if old.pack is not null then
        select count(*) into quedan from ac_wp_alumnos where curso_id = old.curso_id and nivel = old.nivel and pack = old.pack and id <> old.id;
        txt := format('%s: sale (baja o cambio de nivel) · %s', nom, case when quedan = 0 then 'PACK ' || old.pack || ' DISPONIBLE' else 'hueco de ' || coalesce(dtx->>old.dia, '') || ' libre en el pack ' || old.pack end);
      else txt := format('%s: sale (baja o cambio de nivel)', nom); end if;
    else
      txt := concat_ws(' · ',
        case when new.dia is distinct from old.dia then format('cambia de %s a %s', coalesce(dtx->>old.dia, '—'), coalesce(dtx->>new.dia, '—')) end,
        case when new.pack is distinct from old.pack then format('pack %s → %s', coalesce(old.pack::text, '—'), coalesce(new.pack::text, 'sin pack')) end,
        case when new.entregado is distinct from old.entregado then case when new.entregado then 'entregado' else 'marcado como no entregado' end end,
        case when new.nivel is distinct from old.nivel then format('nivel %s → %s', old.nivel, new.nivel) end);
      if txt = '' then return new; end if;
      txt := nom || ': ' || txt;
    end if;
  elsif tg_table_name = 'ac_wp_packs' then
    if tg_op <> 'UPDATE' then return coalesce(new, old); end if;
    txt := concat_ws(' · ',
      case when new.pedido is distinct from old.pedido then case when new.pedido then 'pedido' || coalesce(' el ' || to_char(new.pedido_at, 'DD/MM/YYYY'), '') else 'quitado «pedido»' end end,
      case when new.recibido is distinct from old.recibido then case when new.recibido then 'recibido' || coalesce(' el ' || to_char(new.recibido_at, 'DD/MM/YYYY'), '') else 'quitado «recibido»' end end);
    if txt = '' then return new; end if;
    txt := format('Pack %s: %s', new.numero, txt);
  else
    if tg_op = 'UPDATE' and new.cantidad = old.cantidad and new.articulo = old.articulo and new.tipo = old.tipo then return new; end if;
    txt := format('%s%s: %s %s%s', case tg_op when 'DELETE' then 'Borrado · ' when 'UPDATE' then 'Corregido · ' else '' end,
      tip->>r.tipo, case when r.cantidad > 0 then '+' else '' end || r.cantidad, art->>r.articulo, coalesce(' · ' || nullif(r.nota, ''), ''));
  end if;
  insert into ac_wp_registro (curso_id, centro_id, nivel, tipo, texto, created_by) values (r.curso_id, r.centro_id, r.nivel, 'cambio', txt, auth.uid());
  return coalesce(new, old);
end $$;
create trigger ac_wp_packs_registro after update on public.ac_wp_packs for each row execute procedure public.ac_wp_registrar();

-- matrícula de hoy: nivel y día de taller de cada alumno
create or replace function public.ac_wp_matricula(p_curso uuid)
returns table (alumno_id uuid, centro_id uuid, nivel text, cat text)
language sql stable security definer set search_path = public as $$
  with cfg as (select coalesce((select config->'dias' from ac_talleres_config where curso_id = p_curso), '{}'::jsonb) d),
  ext as (select translate(lower(split_part(e->>'nombre', ' ', 1)), 'àáèéíïòóúüç', 'aaeeiiooouuc') nom, e->>'dia' dia
          from cfg, jsonb_array_elements(coalesce(cfg.d->'extra', '[{"nombre":"Elvira","dia":"1"},{"nombre":"Fedac","dia":"2"},{"nombre":"Mas Rampinyó","dia":"normal"}]'::jsonb)) e),
  vie as (select case when cfg.d->>'viernes' = '1' then 'd1' else 'd2' end v from cfg),
  m as (
    select a.id alumno_id, a.centro_id, g.id grupo_id, g.modalidad, translate(lower(coalesce(g.colegio, '')), 'àáèéíïòóúüç', 'aaeeiiooouuc') colegio, ag.dias,
      case when g.modalidad in ('Kids', 'Extraescolar') and g.nivel ~ '^Level [1-5]$' then g.nivel
           when g.modalidad = 'Teens' and coalesce(g.nivel, '') <> '' then 'Teens ' || g.nivel
           when g.modalidad ilike 'adult%' and coalesce(g.nivel, '') <> '' then 'Adults ' || g.nivel end nivel
    from ac_alumno_grupo ag
    join ac_grupos g on g.id = ag.grupo_id and g.curso_id = p_curso and g.activo
    join ac_alumnos a on a.id = ag.alumno_id and coalesce(a.estado, '') <> 'baja'
    where (ag.fecha_alta is null or ag.fecha_alta <= current_date) and (ag.fecha_baja is null or ag.fecha_baja > current_date)),
  d as (
    select m.alumno_id, m.centro_id, m.nivel,
      case when x.dia in ('1', '2') then 'd' || x.dia
           when dd in (1, 2) then 'd1' when dd in (3, 4) then 'd2' when dd = 5 then (select v from vie) end td
    from m
    left join lateral (select e.dia from ext e where m.modalidad = 'Extraescolar' and e.nom <> '' and position(e.nom in m.colegio) > 0 limit 1) x on true
    left join lateral unnest(case when x.dia in ('1', '2') then array[0]::smallint[]
                                  else coalesce(nullif(m.dias, '{}'), array(select s.dia from ac_sesiones s where s.grupo_id = m.grupo_id)) end) dd on true
    where m.nivel is not null)
  select alumno_id, min(centro_id::text)::uuid, nivel,
    case when count(distinct td) filter (where td is not null) >= 2 then 'dos' when bool_or(td = 'd1') then 'd1' when bool_or(td = 'd2') then 'd2' end
  from d group by alumno_id, nivel;
$$;

-- hueco para un alumno: 2 días → un pack disponible (vacío) o uno nuevo; 1 día → el hueco libre del otro día en un pack compartido,
-- si no un pack disponible, si no uno nuevo
create or replace function public.ac_wp_hueco(p_curso uuid, p_nivel text, p_cat text, p_excluir uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v int; otro text := case p_cat when 'd1' then 'd2' when 'd2' then 'd1' end;
begin
  if otro is not null then
    select w.pack into v from ac_wp_alumnos w
    where w.curso_id = p_curso and w.nivel = p_nivel and w.pack is not null and w.id is distinct from p_excluir
    group by w.pack having count(*) = 1 and bool_and(w.dia = otro) order by w.pack limit 1;
    if v is not null then return v; end if;
  end if;
  select p.numero into v from ac_wp_packs p
  where p.curso_id = p_curso and p.nivel = p_nivel
    and not exists (select 1 from ac_wp_alumnos w where w.curso_id = p_curso and w.nivel = p_nivel and w.pack = p.numero and w.id is distinct from p_excluir)
  order by p.numero limit 1;
  if v is not null then return v; end if;
  select coalesce(max(n), 0) + 1 into v from (
    select numero n from ac_wp_packs where curso_id = p_curso and nivel = p_nivel
    union all select pack from ac_wp_alumnos where curso_id = p_curso and nivel = p_nivel and pack is not null) t;
  return v;
end $$;

create or replace function public.ac_wp_sincronizar(p_curso uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare r record; v int; n int := 0; choca boolean;
begin
  if auth.uid() is not null and not public.perm_edita_todo('ac_biblioteca') then return 0; end if; -- sin sesión = servidor
  perform pg_advisory_xact_lock(hashtext('ac_wp_sincronizar:' || p_curso));
  create temp table if not exists _wp_m (alumno_id uuid, centro_id uuid, nivel text, cat text) on commit drop;
  truncate _wp_m;
  insert into _wp_m select * from public.ac_wp_matricula(p_curso);
  -- 1) los que ya no están en ese nivel (baja o cambio de nivel): fuera; su pack o su hueco quedan libres
  for r in select w.id from ac_wp_alumnos w where w.curso_id = p_curso
           and not exists (select 1 from _wp_m m where m.alumno_id = w.alumno_id and m.nivel = regexp_replace(w.nivel, '\+$', '')) loop
    delete from ac_wp_alumnos where id = r.id; n := n + 1;
  end loop;
  -- 2) cambios de día (Kids): se apunta el día nuevo; si choca con el otro del pack, pasa a un hueco libre
  for r in select w.id, w.nivel, w.pack, m.cat from ac_wp_alumnos w join _wp_m m on m.alumno_id = w.alumno_id and m.nivel = w.nivel
           where w.curso_id = p_curso and w.nivel ~ '^Level' and m.cat is not null and m.cat is distinct from w.dia order by w.nivel, w.pack loop
    select exists (select 1 from ac_wp_alumnos o where o.curso_id = p_curso and o.nivel = r.nivel and o.pack = r.pack and o.id <> r.id
                   and (r.cat = 'dos' or o.dia = 'dos' or o.dia = r.cat)) into choca;
    if r.pack is null or choca then
      v := public.ac_wp_hueco(p_curso, r.nivel, r.cat, r.id);
      update ac_wp_alumnos set dia = r.cat, pack = v where id = r.id;
    else
      update ac_wp_alumnos set dia = r.cat where id = r.id;
    end if;
    n := n + 1;
  end loop;
  -- 3) los nuevos: al hueco que les toca (Teens y Adults sin pack, solo libro)
  for r in select m.* from _wp_m m where not exists (select 1 from ac_wp_alumnos w where w.curso_id = p_curso and w.alumno_id = m.alumno_id
             and regexp_replace(w.nivel, '\+$', '') = m.nivel) order by m.nivel, m.cat loop
    if r.nivel ~ '^Level' and r.cat is not null then
      v := public.ac_wp_hueco(p_curso, r.nivel, r.cat, null);
      insert into ac_wp_alumnos (curso_id, centro_id, alumno_id, nivel, pack, dia) values (p_curso, r.centro_id, r.alumno_id, r.nivel, v, r.cat);
    else
      insert into ac_wp_alumnos (curso_id, centro_id, alumno_id, nivel, dia) values (p_curso, r.centro_id, r.alumno_id, r.nivel, r.cat);
    end if;
    n := n + 1;
  end loop;
  -- 4) cada número de pack en uso tiene su fila de pack
  insert into ac_wp_packs (curso_id, centro_id, nivel, numero)
  select distinct w.curso_id, w.centro_id, w.nivel, w.pack from ac_wp_alumnos w where w.curso_id = p_curso and w.pack is not null
  on conflict (curso_id, nivel, numero) do nothing;
  return n;
end $$;
revoke execute on function public.ac_wp_matricula(uuid), public.ac_wp_hueco(uuid, text, text, uuid), public.ac_wp_sincronizar(uuid) from public, anon;
grant execute on function public.ac_wp_matricula(uuid), public.ac_wp_sincronizar(uuid) to authenticated;

-- Este curso (2026.27): packs de lo importado, todos pedidos y recibidos y todo entregado (decisión del usuario, 28-dic)
do $$ begin
  perform set_config('meh.wp_sin_registro', 'on', true);
  insert into ac_wp_packs (curso_id, centro_id, nivel, numero, pedido, recibido)
  select distinct curso_id, centro_id, nivel, pack, true, true from ac_wp_alumnos where pack is not null
  on conflict (curso_id, nivel, numero) do nothing;
  update ac_wp_alumnos set entregado = true where not entregado;
  -- Días de taller de 2026.27 como en el Excel de WP: Elvira = Día 1, Fedac = Día 2, Mas Rampinyó como clase normal
  update ac_talleres_config set config = jsonb_set(coalesce(config, '{}'::jsonb), '{dias}',
    '{"viernes":2,"extra":[{"nombre":"Elvira","dia":"1"},{"nombre":"Fedac","dia":"2"},{"nombre":"Mas Rampinyó","dia":"normal"}]}'::jsonb)
  where curso_id = (select id from cursos where nombre = '2026.27') and (config->'dias') is null;
end $$;
