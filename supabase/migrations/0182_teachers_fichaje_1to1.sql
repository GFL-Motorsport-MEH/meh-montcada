-- 0182: módulo TEACHERS (antes Trabajadores).
--  · Horarios › Por profesora: bloques «1to1» (clases particulares con bono). No son grupo ni entran en el contrato: se pagan como horas extra.
--  · tr_horario_de(persona, fecha): el horario de contrato de cada profesora sale de Academia › Horarios (clases de sus grupos abiertos
--    + reunión, coordinación, marketing y otras horas de trabajo; los 1to1 van aparte).
--  · Fichaje: tr_fichajes. Del horario solo se ficha lo que hay en el horario de ese día, en horas enteras (tr_fichar_horario);
--    los 1to1 y las sustituciones se fichan con hora de inicio, de fin (horas enteras) y motivo (tr_fichar_extra).
--  · tr_horario_avisos: cualquier profesora puede avisar de que su horario no es correcto (llega un aviso por email a administración).

-- ---------- 1to1 en las horas de las profesoras ----------
alter table public.ac_profesora_bloqueos drop constraint if exists ac_profesora_bloqueos_tipo_check;
alter table public.ac_profesora_bloqueos add constraint ac_profesora_bloqueos_tipo_check
  check (tipo in ('no_disponible', 'reunion', 'coordinacion', 'marketing', 'otro', 'uno_a_uno'));

-- ---------- curso de una fecha (por fechas, no por la marca «activo») ----------
create or replace function public.curso_de_fecha(p_fecha date)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.cursos where p_fecha between fecha_inicio and fecha_fin order by fecha_inicio desc limit 1
$$;

-- ---------- horario semanal de una persona según Academia › Horarios ----------
-- tipo: clase | reunion | coordinacion | marketing | otro | uno_a_uno · fuera: extraescolar en colegio o clase de empresa (se paga ×1,5)
create or replace function public.tr_horario_de(p_profile uuid, p_fecha date default current_date)
returns table (dia smallint, hora_inicio time, hora_fin time, tipo text, concepto text, fuera boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_curso uuid := public.curso_de_fecha(p_fecha);
begin
  if p_profile is distinct from auth.uid() and not (public.es_admin() or public.perm_ve('tr_contrato')) then
    raise exception 'No puedes ver el horario de otra persona.';
  end if;
  return query
    select s.dia, s.hora_inicio, s.hora_fin, 'clase'::text, g.nombre,
           (coalesce(g.colegio, '') <> '' or (coalesce(g.modalidad, '') || ' ' || g.nombre) ~* '(empresa|extra)')
      from public.ac_sesiones s
      join public.ac_grupos g on g.id = s.grupo_id
      join public.ac_profesoras p on p.id = coalesce(s.profesora_id, g.profesora_id)
     where p.profile_id = p_profile and g.activo and g.curso_id = v_curso
    union all
    select b.dia, b.hora_inicio, b.hora_fin, b.tipo, coalesce(nullif(b.nota, ''), initcap(replace(b.tipo, '_', ' '))), false
      from public.ac_profesora_bloqueos b
      join public.ac_profesoras p on p.id = b.profesora_id
     where p.profile_id = p_profile and b.tipo <> 'no_disponible' and (b.curso_id is null or b.curso_id = v_curso)
     order by 1, 2;
end $$;
grant execute on function public.tr_horario_de(uuid, date) to authenticated;

-- ---------- fichajes ----------
create table if not exists public.tr_fichajes (
    id uuid primary key default gen_random_uuid(),
    profile_id uuid not null references public.profiles(id),
    fecha date not null,
    hora_inicio time not null,
    hora_fin time not null,
    tipo text not null default 'horario' check (tipo in ('horario', 'uno_a_uno', 'sustitucion')),
    motivo text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    check (hora_fin > hora_inicio),
    check (extract(minute from hora_inicio) = 0 and extract(minute from hora_fin) = 0),
    unique (profile_id, fecha, tipo, hora_inicio)
);
create index if not exists tr_fichajes_persona_idx on public.tr_fichajes (profile_id, fecha);
alter table public.tr_fichajes enable row level security;
grant select, delete on public.tr_fichajes to authenticated;
grant insert, update on public.tr_fichajes to authenticated;
drop policy if exists leer on public.tr_fichajes;
create policy leer on public.tr_fichajes for select to authenticated using (profile_id = (select auth.uid()) or (select public.perm_ve('tr_contrato')) or (select public.es_admin()));
-- cada una ficha con las funciones (que comprueban el horario); dirección puede corregir a mano
drop policy if exists gestionar on public.tr_fichajes;
create policy gestionar on public.tr_fichajes for all to authenticated using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin())) with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));
-- deshacer lo propio del mismo día
drop policy if exists deshacer on public.tr_fichajes;
create policy deshacer on public.tr_fichajes for delete to authenticated using (profile_id = (select auth.uid()) and created_at > now() - interval '1 day');

-- fichar el horario de un día: solo lo que hay en el horario de ese día (sin los 1to1), en horas enteras.
-- Las clases se cuentan a la media hora como el Excel (18:05 → 18:00, 20:40 → 20:30), los tramos seguidos se unen
-- y cada tramo pasa a horas enteras: empieza en la hora en punto (13:30 → 13:00) y dura sus horas redondeadas hacia arriba
-- (13:30-14:30 → 13-14; 19:00-20:30 → 19-21). Si un tramo así se pisa con el siguiente, el siguiente empieza donde acaba el anterior.
drop function if exists public.tr_fichar_horario(date);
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
  if exists (select 1 from public.ac_calendario_marcas m where m.fecha = p_fecha and m.tipo in ('festivo', 'vacaciones', 'sin_clase')) then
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
grant execute on function public.tr_fichar_horario(date, boolean) to authenticated;

-- 1to1 o sustitución: hora de inicio y de fin (horas enteras) y motivo
create or replace function public.tr_fichar_extra(p_fecha date, p_ini time, p_fin time, p_tipo text, p_motivo text)
returns public.tr_fichajes language plpgsql security definer set search_path = public as $$
declare v_yo uuid := auth.uid(); v public.tr_fichajes;
begin
  if v_yo is null then raise exception 'Hay que entrar en la app.'; end if;
  if p_tipo not in ('uno_a_uno', 'sustitucion') then raise exception 'Tipo no válido.'; end if;
  if p_fecha > current_date then raise exception 'No se puede fichar un día que todavía no ha llegado.'; end if;
  if p_fecha < current_date - 31 then raise exception 'Solo se puede fichar el último mes. Para días anteriores, pídelo a dirección.'; end if;
  if extract(minute from p_ini) <> 0 or extract(minute from p_fin) <> 0 then raise exception 'Solo horas enteras (por ejemplo 17:00 a 18:00).'; end if;
  if p_fin <= p_ini then raise exception 'La hora de fin tiene que ser posterior a la de inicio.'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Escribe el motivo (alumno del 1to1 o a quién sustituyes).'; end if;
  insert into public.tr_fichajes (profile_id, fecha, hora_inicio, hora_fin, tipo, motivo) values (v_yo, p_fecha, p_ini, p_fin, p_tipo, btrim(p_motivo))
    returning * into v;
  return v;
exception when unique_violation then raise exception 'Ya hay un fichaje de ese tipo a esa hora ese día.';
end $$;
grant execute on function public.tr_fichar_extra(date, time, time, text, text) to authenticated;

-- ---------- «Mi horario no es correcto» ----------
create table if not exists public.tr_horario_avisos (
    id uuid primary key default gen_random_uuid(),
    profile_id uuid not null default auth.uid() references public.profiles(id),
    texto text not null check (length(btrim(texto)) > 0),
    resuelto boolean not null default false,
    respuesta text,
    created_at timestamptz not null default now(),
    resuelto_at timestamptz,
    resuelto_por uuid references public.profiles(id)
);
alter table public.tr_horario_avisos enable row level security;
grant select, insert, update on public.tr_horario_avisos to authenticated;
drop policy if exists leer on public.tr_horario_avisos;
create policy leer on public.tr_horario_avisos for select to authenticated using (profile_id = (select auth.uid()) or (select public.perm_ve('tr_contrato')) or (select public.es_admin()));
drop policy if exists crear on public.tr_horario_avisos;
create policy crear on public.tr_horario_avisos for insert to authenticated with check (profile_id = (select auth.uid()));
drop policy if exists resolver on public.tr_horario_avisos;
create policy resolver on public.tr_horario_avisos for update to authenticated using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin())) with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));

create or replace function public.avisos_tg_horario_aviso() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.avisos_evento('horario_incorrecto', jsonb_build_object('persona', coalesce((select nombre from public.profiles where id = new.profile_id), ''),
    'texto', new.texto, 'fecha', to_char(new.created_at at time zone 'Europe/Madrid', 'DD/MM/YYYY HH24:MI')), new.profile_id);
  return new;
end $$;
drop trigger if exists avisos_horario_aviso on public.tr_horario_avisos;
create trigger avisos_horario_aviso after insert on public.tr_horario_avisos for each row execute procedure public.avisos_tg_horario_aviso();

insert into public.avisos_reglas (nombre, evento, destinatarios, modo, asunto, cuerpo)
select 'Una profesora avisa de que su horario no es correcto', 'horario_incorrecto', '{"roles":["admin"]}'::jsonb, 'al_momento',
       'Horario no correcto: {{persona}}', E'{{persona}} dice que su horario no es correcto ({{fecha}}):\n\n{{texto}}\n\nSe revisa en Teachers › Fichar.'
where not exists (select 1 from public.avisos_reglas where evento = 'horario_incorrecto');

-- cambios en vivo
do $$ begin
  begin alter publication supabase_realtime add table public.tr_fichajes; exception when others then null; end;
  begin alter publication supabase_realtime add table public.tr_horario_avisos; exception when others then null; end;
end $$;
