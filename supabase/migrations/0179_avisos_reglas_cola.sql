-- 0179: avisos flexibles por email. Además del resumen diario, «reglas de aviso» configurables desde la app:
-- qué pasa (evento), a quién (personas, roles, la persona afectada, emails), cuándo (al momento o en el resumen diario)
-- y con qué texto (asunto y cuerpo con {{campos}}). Los eventos los apuntan triggers en la cola `avisos_cola`;
-- la función avisos-email la vacía cada 5 minutos (al momento) o en el resumen diario de cada persona.
-- Eventos de inicio: formulario_respuesta, tutoria_solicitud, evento_asignado. Se pueden añadir más con avisos_evento(...).
create table if not exists public.avisos_reglas (
    id uuid primary key default gen_random_uuid(),
    nombre text not null,
    activo boolean not null default true,
    evento text not null,
    filtro jsonb not null default '{}'::jsonb,          -- debe estar contenido en los datos del evento (datos @> filtro)
    destinatarios jsonb not null default '{}'::jsonb,   -- {"usuarios":[uuid],"roles":["admin"],"emails":["x@y"],"afectado":true}
    modo text not null default 'al_momento' check (modo in ('al_momento', 'resumen')),
    asunto text,
    cuerpo text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create table if not exists public.avisos_cola (
    id uuid primary key default gen_random_uuid(),
    regla_id uuid references public.avisos_reglas(id) on delete cascade,
    evento text not null,
    datos jsonb not null default '{}'::jsonb,
    user_id uuid references public.profiles(id) on delete cascade,
    email text,
    modo text not null default 'al_momento',
    creado_at timestamptz not null default now(),
    enviado_at timestamptz,
    ok boolean,
    detalle text,
    intentos smallint not null default 0
);
create index if not exists avisos_cola_pendientes_idx on public.avisos_cola (modo, creado_at) where enviado_at is null;
drop trigger if exists avisos_reglas_set_updated on public.avisos_reglas;
create trigger avisos_reglas_set_updated before update on public.avisos_reglas for each row execute procedure public.set_updated_audit();
alter table public.avisos_reglas enable row level security;
alter table public.avisos_cola enable row level security;
drop policy if exists solo_admin on public.avisos_reglas;
create policy solo_admin on public.avisos_reglas for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
drop policy if exists ver on public.avisos_cola;
create policy ver on public.avisos_cola for select to authenticated using (user_id = (select auth.uid()) or (select public.es_admin()));
grant all on public.avisos_reglas to authenticated;
grant select on public.avisos_cola to authenticated;

-- apunta un evento: una fila en la cola por cada destinatario de cada regla activa que encaje
create or replace function public.avisos_evento(p_evento text, p_datos jsonb, p_afectado uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record; d jsonb; u uuid; e text;
begin
  for r in select * from public.avisos_reglas where activo and evento = p_evento and p_datos @> filtro loop
    d := r.destinatarios;
    for u in
      select distinct x from (
        select (jsonb_array_elements_text(coalesce(d->'usuarios', '[]'::jsonb)))::uuid as x
        union select p.id from public.profiles p where p.activo and p.rol in (select jsonb_array_elements_text(coalesce(d->'roles', '[]'::jsonb)))
        union select p_afectado where coalesce((d->>'afectado')::boolean, false) and p_afectado is not null
      ) s where x is not null
    loop
      insert into public.avisos_cola (regla_id, evento, datos, user_id, modo) values (r.id, p_evento, p_datos, u, r.modo);
    end loop;
    for e in select distinct jsonb_array_elements_text(coalesce(d->'emails', '[]'::jsonb)) loop
      if e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then insert into public.avisos_cola (regla_id, evento, datos, email, modo) values (r.id, p_evento, p_datos, lower(e), 'al_momento'); end if;
    end loop;
  end loop;
end $$;
revoke all on function public.avisos_evento(text, jsonb, uuid) from public, anon, authenticated;

-- nueva respuesta de un formulario (y el aviso propio del formulario: «Avisar por correo a…»)
create or replace function public.avisos_tg_formulario() returns trigger language plpgsql security definer set search_path = public as $$
declare f record; datos jsonb; e text;
begin
  select id, titulo, slug, aviso_correo, aviso_a into f from public.ac_formularios where id = new.formulario_id;
  datos := jsonb_build_object('formulario_id', new.formulario_id, 'formulario', coalesce(f.titulo, 'Formulario'), 'respuesta_id', new.id,
    'nombre', coalesce(new.datos->>'nombre', new.datos->>'nombre_alumno', new.datos->>'alumno', ''), 'email', coalesce(new.datos->>'email', ''),
    'fecha', to_char(new.created_at at time zone 'Europe/Madrid', 'DD/MM/YYYY HH24:MI'), 'origen', coalesce(new.origen, ''));
  perform public.avisos_evento('formulario_respuesta', datos, null);
  if f.aviso_correo and coalesce(f.aviso_a, '') <> '' then
    for e in select distinct lower(btrim(x)) from regexp_split_to_table(f.aviso_a, '[,;\s]+') x where btrim(x) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' loop
      insert into public.avisos_cola (evento, datos, email, modo) values ('formulario_respuesta', datos, e, 'al_momento');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists avisos_formulario on public.ac_formulario_respuestas;
create trigger avisos_formulario after insert on public.ac_formulario_respuestas for each row execute procedure public.avisos_tg_formulario();

-- nueva solicitud de tutoría (de las familias)
create or replace function public.avisos_tg_tutoria_solicitud() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.avisos_evento('tutoria_solicitud', jsonb_build_object('solicitud_id', new.id, 'alumno', coalesce(new.alumno_texto, ''), 'adulto', coalesce(new.adulto_texto, ''),
    'email', coalesce(new.email, ''), 'tema', coalesce(new.tema, ''), 'fecha', to_char(new.created_at at time zone 'Europe/Madrid', 'DD/MM/YYYY HH24:MI')), null);
  return new;
end $$;
drop trigger if exists avisos_tutoria_solicitud on public.ac_tutorias_solicitudes;
create trigger avisos_tutoria_solicitud after insert on public.ac_tutorias_solicitudes for each row execute procedure public.avisos_tg_tutoria_solicitud();

-- formación o evento asignado a una persona (la «persona afectada» es la asignada)
create or replace function public.avisos_tg_evento_asignado() returns trigger language plpgsql security definer set search_path = public as $$
declare e record;
begin
  select tipo, titulo, fecha, hora_inicio, lugar, pide_asistencia into e from public.ac_calendario_eventos where id = new.evento_id;
  perform public.avisos_evento('evento_asignado', jsonb_build_object('evento_id', new.evento_id, 'tipo', coalesce(e.tipo, ''), 'titulo', coalesce(e.titulo, ''),
    'fecha', to_char(e.fecha, 'DD/MM/YYYY'), 'hora', coalesce(to_char(e.hora_inicio, 'HH24:MI'), ''), 'lugar', coalesce(e.lugar, ''),
    'pide_asistencia', coalesce(e.pide_asistencia, false)), new.profile_id);
  return new;
end $$;
drop trigger if exists avisos_evento_asignado on public.ac_evento_asignados;
create trigger avisos_evento_asignado after insert on public.ac_evento_asignados for each row execute procedure public.avisos_tg_evento_asignado();

-- reglas de inicio (se pueden cambiar o apagar desde Configuración › Avisos por email)
insert into public.avisos_reglas (nombre, evento, destinatarios, modo, asunto, cuerpo)
select * from (values
  ('Nueva respuesta de un formulario', 'formulario_respuesta', '{"roles":["admin"]}'::jsonb, 'al_momento', 'Nueva respuesta: {{formulario}}', 'Ha llegado una respuesta al formulario «{{formulario}}» ({{fecha}}). {{nombre}} {{email}}'),
  ('Nueva solicitud de tutoría', 'tutoria_solicitud', '{"roles":["admin"]}'::jsonb, 'al_momento', 'Solicitud de tutoría: {{alumno}}', '{{adulto}} pide una tutoría para {{alumno}}. Tema: {{tema}}. Contacto: {{email}}'),
  ('Te han asignado una formación o evento', 'evento_asignado', '{"afectado":true}'::jsonb, 'al_momento', 'Tienes asignado: {{titulo}} ({{fecha}})', 'Te han asignado «{{titulo}}» el {{fecha}} {{hora}} {{lugar}}.')
) v(nombre, evento, destinatarios, modo, asunto, cuerpo)
where not exists (select 1 from public.avisos_reglas);

-- la cola se vacía cada 5 minutos (avisos «al momento»)
select cron.unschedule('avisos-email-cola') where exists (select 1 from cron.job where jobname = 'avisos-email-cola');
select cron.schedule('avisos-email-cola', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://dpnacxuavulpyyaobuev.supabase.co/functions/v1/avisos-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-avisos-secreto', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_secreto')),
    body := '{"accion":"cola"}'::jsonb, timeout_milliseconds := 60000)
  where exists (select 1 from public.avisos_cola where enviado_at is null and modo = 'al_momento' and intentos < 3);
$cron$);
