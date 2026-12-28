-- TEACHERS · Página principal de la profesora, fichaje con hora exacta (iniciar / parar), cuadrante anual de horas extra,
-- sueldos y regla ×1,5 configurable.
--  · tr_jornadas: cada vez que se inicia / para se guarda la hora exacta. Solo cuentan para horas extra y bolsa las horas ENTERAS
--    que están en su horario (tr_horario_de, sin 1to1) y que la jornada cubre de principio a fin: eso se copia a tr_fichajes (tipo «horario»).
--  · tr_extras_mes / tr_extras_envio: cuadrante anual (profesoras en filas, meses en columnas) con horas confirmadas, comentario y «enviado a gestoría».
--  · tr_tarifas / tr_pago: hora bruta y neta para estimar sueldos; sueldos fijos (bruto o neto) que no van por hora; horario fijo de contrato.
--  · tr_regla_x15: por colegio, si las extraescolares cuentan ×1,5 (Mas Rampinyo no; Fedac y Elvira Cuyàs sí).

create or replace function public.tr_gestor() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol in ('admin', 'direccion', 'coordinacion') from public.profiles pr where pr.id = auth.uid() and pr.activo), false)
$$;

-- ---------- tablas ----------
create table if not exists public.tr_jornadas (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) default auth.uid(),
  fecha date not null,
  inicio timestamptz not null default now(),
  fin timestamptz,
  nota text,
  created_at timestamptz not null default now(),
  check (fin is null or fin > inicio)
);
create unique index if not exists tr_jornadas_abierta on public.tr_jornadas (profile_id) where fin is null;
create index if not exists tr_jornadas_fecha on public.tr_jornadas (fecha, profile_id);

alter table public.tr_fichajes add column if not exists validado_por uuid references public.profiles(id);
alter table public.tr_fichajes add column if not exists validado_el timestamptz;
alter table public.tr_fichajes add column if not exists jornada_id uuid references public.tr_jornadas(id) on delete set null;

create table if not exists public.tr_extras_mes (
  profile_id uuid not null references public.profiles(id),
  mes date not null check (extract(day from mes) = 1),
  horas numeric(6,2) not null default 0,
  comentario text,
  confirmado boolean not null default false,
  confirmado_por uuid references public.profiles(id),
  confirmado_el timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (profile_id, mes)
);
create table if not exists public.tr_extras_envio (
  mes date primary key check (extract(day from mes) = 1),
  enviado boolean not null default false,
  enviado_por uuid references public.profiles(id),
  enviado_el timestamptz,
  nota text
);
create table if not exists public.tr_tarifas (
  id smallint primary key default 1 check (id = 1),
  bruto_hora numeric(8,2),
  neto_hora numeric(8,2),
  updated_at timestamptz not null default now()
);
insert into public.tr_tarifas (id) values (1) on conflict do nothing;
create table if not exists public.tr_pago (
  profile_id uuid primary key references public.profiles(id),
  modo text not null default 'hora' check (modo in ('hora', 'fijo')),
  bruto_hora numeric(8,2),   -- vacío = la tarifa general
  neto_hora numeric(8,2),
  fijo_bruto numeric(10,2),
  fijo_neto numeric(10,2),
  horario_fijo boolean not null default false,  -- su horario es el de «Contrato y horario» (tr_horario), no el de Academia
  notas text,
  updated_at timestamptz not null default now()
);
create table if not exists public.tr_regla_x15 (
  clave text primary key,   -- colegio en minúsculas, o '#otras' para empresa / otras extraescolares sin colegio
  aplica boolean not null,
  updated_at timestamptz not null default now()
);

-- ---------- seguridad ----------
alter table public.tr_jornadas enable row level security;
alter table public.tr_extras_mes enable row level security;
alter table public.tr_extras_envio enable row level security;
alter table public.tr_tarifas enable row level security;
alter table public.tr_pago enable row level security;
alter table public.tr_regla_x15 enable row level security;

create policy "leer" on public.tr_jornadas for select using (profile_id = (select auth.uid()) or (select public.tr_gestor()) or (select public.perm_ve('tr_contrato')));
create policy "gestionar" on public.tr_jornadas for all using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()))
  with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));
-- los gestores (coordinación, dirección, admin) ven todos los fichajes para el panel y el cuadrante
create policy "gestores leen" on public.tr_fichajes for select using ((select public.tr_gestor()));

create policy "leer" on public.tr_extras_mes for select using ((select public.tr_gestor()));
create policy "escribir" on public.tr_extras_mes for all using ((select public.tr_gestor())) with check ((select public.tr_gestor()));
create policy "leer" on public.tr_extras_envio for select using ((select public.tr_gestor()));
create policy "escribir" on public.tr_extras_envio for all using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()))
  with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));
-- dinero: solo quien ve «todo» en Contrato y horario
create policy "leer" on public.tr_tarifas for select using ((select public.perm_ve('tr_contrato')));
create policy "escribir" on public.tr_tarifas for all using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()))
  with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));
create policy "leer" on public.tr_pago for select using ((select public.perm_ve('tr_contrato')));
create policy "escribir" on public.tr_pago for all using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()))
  with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));
create policy "leer" on public.tr_regla_x15 for select using ((select public.tr_gestor()) or (select public.perm_ve('tr_contrato')));
create policy "escribir" on public.tr_regla_x15 for all using ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()))
  with check ((select public.perm_edita_todo('tr_contrato')) or (select public.es_admin()));

-- ---------- horario de una persona: ahora con horario fijo y regla ×1,5 por colegio ----------
create or replace function public.tr_horario_de(p_profile uuid, p_fecha date default current_date)
returns table(dia smallint, hora_inicio time, hora_fin time, tipo text, concepto text, fuera boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_curso uuid := public.curso_de_fecha(p_fecha); v_fijo boolean;
begin
  if p_profile is distinct from auth.uid() and not (public.es_admin() or public.perm_ve('tr_contrato') or public.tr_gestor()) then
    raise exception 'No puedes ver el horario de otra persona.';
  end if;
  select coalesce(pg.horario_fijo, false) into v_fijo from public.tr_pago pg where pg.profile_id = p_profile;
  return query
    select s.dia, s.hora_inicio, s.hora_fin, 'clase'::text, g.nombre,
           coalesce((select r.aplica from public.tr_regla_x15 r where r.clave = lower(btrim(coalesce(nullif(g.colegio, ''), '#otras')))),
                    (coalesce(g.colegio, '') <> '' or (coalesce(g.modalidad, '') || ' ' || g.nombre) ~* '(empresa|extra)'))
      from public.ac_sesiones s
      join public.ac_grupos g on g.id = s.grupo_id
      join public.ac_profesoras p on p.id = coalesce(s.profesora_id, g.profesora_id)
     where not coalesce(v_fijo, false) and p.profile_id = p_profile and g.activo and g.curso_id = v_curso
    union all
    select h.dia, h.hora_inicio, h.hora_fin, 'jornada'::text, coalesce(nullif(h.concepto, ''), 'Jornada'), false
      from public.tr_horario h where coalesce(v_fijo, false) and h.profile_id = p_profile
    union all
    select b.dia, b.hora_inicio, b.hora_fin, b.tipo, coalesce(nullif(b.nota, ''), initcap(replace(b.tipo, '_', ' '))), false
      from public.ac_profesora_bloqueos b
      join public.ac_profesoras p on p.id = b.profesora_id
     where p.profile_id = p_profile and b.tipo <> 'no_disponible' and (b.curso_id is null or b.curso_id = v_curso)
       and (not coalesce(v_fijo, false) or b.tipo = 'uno_a_uno')
     order by 1, 2;
end $$;

-- ---------- horas enteras que cuentan ese día: dentro del horario (sin 1to1) y enteras ----------
create or replace function public.tr_horas_enteras(p_profile uuid, p_fecha date)
returns setof integer language plpgsql stable security definer set search_path = public as $$
declare v_dia smallint := extract(isodow from p_fecha)::smallint; r record; c_ini int := null; c_fin int := null; t_ini int; t_fin int; tramos int[][] := '{}'; i int; g int;
begin
  if public.tr_es_festivo(p_profile, p_fecha) then return; end if;
  for r in select (extract(hour from h.hora_inicio) * 60 + extract(minute from h.hora_inicio))::int a, (extract(hour from h.hora_fin) * 60 + extract(minute from h.hora_fin))::int b
             from public.tr_horario_de(p_profile, p_fecha) h where h.dia = v_dia and h.tipo <> 'uno_a_uno' order by 1, 2 loop
    t_ini := round(r.a / 30.0)::int * 30; t_fin := round(r.b / 30.0)::int * 30;
    if t_fin <= t_ini then continue; end if;
    if c_ini is null then c_ini := t_ini; c_fin := t_fin;
    elsif t_ini <= c_fin then c_fin := greatest(c_fin, t_fin);
    else tramos := tramos || array[[c_ini, c_fin]]; c_ini := t_ini; c_fin := t_fin; end if;
  end loop;
  if c_ini is null then return; end if;
  tramos := tramos || array[[c_ini, c_fin]];
  for i in 1 .. array_length(tramos, 1) loop
    for g in ceil(tramos[i][1] / 60.0)::int .. floor(tramos[i][2] / 60.0)::int - 1 loop return next g; end loop;
  end loop;
end $$;

-- copia a tr_fichajes las horas enteras del horario que esa jornada cubre de principio a fin
create or replace function public.tr_contar_jornada(p_id uuid) returns integer language plpgsql security definer set search_path = public as $$
declare j public.tr_jornadas; v_ini numeric; v_fin numeric; g int; n int := 0; v_id uuid;
begin
  select * into j from public.tr_jornadas where id = p_id;
  if not found or j.fin is null then return 0; end if;
  v_ini := extract(epoch from (j.inicio at time zone 'Europe/Madrid') - j.fecha::timestamp) / 60.0;
  v_fin := least(extract(epoch from (j.fin at time zone 'Europe/Madrid') - j.fecha::timestamp) / 60.0, 1440);
  for g in select * from public.tr_horas_enteras(j.profile_id, j.fecha) loop
    if g < 23 and v_ini <= g * 60 and v_fin >= (g + 1) * 60 then
      insert into public.tr_fichajes (profile_id, fecha, hora_inicio, hora_fin, tipo, jornada_id, created_by)
        values (j.profile_id, j.fecha, make_time(g, 0, 0), make_time(g + 1, 0, 0), 'horario', j.id, j.profile_id)
        on conflict (profile_id, fecha, tipo, hora_inicio) do nothing returning id into v_id;
      if v_id is not null then n := n + 1; v_id := null; end if;
    end if;
  end loop;
  return n;
end $$;

create or replace function public.tr_jornada_iniciar() returns public.tr_jornadas language plpgsql security definer set search_path = public as $$
declare v_yo uuid := auth.uid(); j public.tr_jornadas;
begin
  if v_yo is null then raise exception 'Hay que entrar en la app.'; end if;
  if exists (select 1 from public.tr_jornadas where profile_id = v_yo and fin is null) then raise exception 'Ya tienes un fichaje iniciado. Páralo antes de iniciar otro.'; end if;
  insert into public.tr_jornadas (profile_id, fecha, inicio) values (v_yo, (now() at time zone 'Europe/Madrid')::date, now()) returning * into j;
  return j;
end $$;

create or replace function public.tr_jornada_parar() returns public.tr_jornadas language plpgsql security definer set search_path = public as $$
declare v_yo uuid := auth.uid(); j public.tr_jornadas;
begin
  if v_yo is null then raise exception 'Hay que entrar en la app.'; end if;
  update public.tr_jornadas set fin = greatest(now(), inicio + interval '1 second') where profile_id = v_yo and fin is null returning * into j;
  if not found then raise exception 'No hay ningún fichaje iniciado.'; end if;
  perform public.tr_contar_jornada(j.id);
  return j;
end $$;

-- dirección corrige la hora de una jornada (olvidó parar, etc.) y se vuelven a contar las horas
create or replace function public.tr_jornada_corregir(p_id uuid, p_inicio timestamptz, p_fin timestamptz, p_nota text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare j public.tr_jornadas;
begin
  if not (public.es_admin() or public.perm_edita_todo('tr_contrato')) then raise exception 'Solo dirección puede corregir un fichaje.'; end if;
  if p_fin <= p_inicio then raise exception 'La hora de fin tiene que ser posterior a la de inicio.'; end if;
  update public.tr_jornadas set inicio = p_inicio, fin = p_fin, nota = coalesce(nullif(btrim(p_nota), ''), nota),
         fecha = (p_inicio at time zone 'Europe/Madrid')::date where id = p_id returning * into j;
  if not found then raise exception 'No existe esa jornada.'; end if;
  delete from public.tr_fichajes where jornada_id = p_id and tipo = 'horario';
  return public.tr_contar_jornada(p_id);
end $$;

grant execute on function public.tr_gestor() to authenticated;
grant execute on function public.tr_jornada_iniciar() to authenticated;
grant execute on function public.tr_jornada_parar() to authenticated;
grant execute on function public.tr_jornada_corregir(uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.tr_horas_enteras(uuid, date) to authenticated;
revoke execute on function public.tr_contar_jornada(uuid) from public, anon, authenticated;

-- ---------- datos de partida ----------
-- Mas Rampinyo no cuenta ×1,5 (Fedac y Elvira Cuyàs sí, por defecto)
insert into public.tr_regla_x15 (clave, aplica) values ('mas rampinyo', false) on conflict do nothing;
-- Paula Alcala y María López: horario completo de contrato; sueldo fijo (a rellenar)
insert into public.tr_pago (profile_id, modo, horario_fijo) values
  ('fe286713-9024-41d0-aca1-874c8ecb646e', 'fijo', true),
  ('0d697be8-1f3b-4d4d-b9ac-1472bf1fcdb7', 'fijo', true),
  ('1f7401c8-bacb-49f1-9a62-06d443f34efa', 'fijo', false)
  on conflict do nothing;
insert into public.tr_horario (profile_id, dia, hora_inicio, hora_fin, concepto)
select p.id, d.dia, d.ini::time, d.fin::time, 'Jornada completa'
  from (values ('fe286713-9024-41d0-aca1-874c8ecb646e'::uuid), ('0d697be8-1f3b-4d4d-b9ac-1472bf1fcdb7'::uuid)) p(id)
  cross join (values (1, '15:00', '20:30'), (2, '12:00', '20:30'), (3, '13:00', '20:30'), (4, '13:00', '20:30'), (5, '13:00', '19:00')) d(dia, ini, fin)
 where not exists (select 1 from public.tr_horario x where x.profile_id = p.id);
