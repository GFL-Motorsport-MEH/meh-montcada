-- 0186: historial de cambios de IBAN (ficha del responsable y domiciliación) y cambio atómico en los dos sitios.
-- El IBAN de la ficha y el de la domiciliación deben ser el mismo: ac_cambiar_iban() actualiza ambos y los triggers
-- dejan en ac_iban_historial quién lo cambió, cuándo, dónde y cuál era el IBAN anterior y el nuevo.
create table if not exists public.ac_iban_historial (
    id bigserial primary key,
    at timestamptz not null default now(),
    usuario uuid default auth.uid() references public.profiles(id),
    origen text not null check (origen in ('ficha', 'domiciliacion')),
    responsable_id uuid,
    domiciliacion_id uuid,
    alumno_id uuid,
    antes text,
    despues text
);
create index if not exists ac_iban_historial_alumno_idx on public.ac_iban_historial (alumno_id, at desc);
alter table public.ac_iban_historial enable row level security;
create policy leer on public.ac_iban_historial for select to authenticated using (public.perm_ve('ac_pagos'));

create or replace function public.ac_log_iban() returns trigger language plpgsql security definer set search_path = public as $$
declare v_alumno uuid; v_resp uuid; v_dom uuid; v_origen text;
begin
  if tg_op = 'UPDATE' and old.iban is not distinct from new.iban then return new; end if;
  if tg_table_name = 'ac_responsables_priv' then
    v_origen := 'ficha'; v_resp := new.responsable_id;
    select id into v_alumno from public.ac_alumnos where responsable_id = new.responsable_id order by num limit 1;
  else
    v_origen := 'domiciliacion'; v_dom := new.domiciliacion_id;
    select d.alumno_id, a.responsable_id into v_alumno, v_resp from public.ac_domiciliaciones d join public.ac_alumnos a on a.id = d.alumno_id where d.id = new.domiciliacion_id;
  end if;
  insert into public.ac_iban_historial (origen, responsable_id, domiciliacion_id, alumno_id, antes, despues)
  values (v_origen, v_resp, v_dom, v_alumno, case when tg_op = 'UPDATE' then old.iban end, new.iban);
  return new;
end $$;
drop trigger if exists ac_responsables_priv_iban_log on public.ac_responsables_priv;
create trigger ac_responsables_priv_iban_log after insert or update on public.ac_responsables_priv for each row execute procedure public.ac_log_iban();
drop trigger if exists ac_domiciliaciones_priv_iban_log on public.ac_domiciliaciones_priv;
create trigger ac_domiciliaciones_priv_iban_log after insert or update on public.ac_domiciliaciones_priv for each row execute procedure public.ac_log_iban();

-- Cambia el IBAN en la ficha del responsable y en las domiciliaciones del alumno, y en las de sus hermanos que tuvieran
-- el IBAN anterior (o ninguno). Las domiciliaciones de otros alumnos con un IBAN distinto no se tocan.
create or replace function public.ac_cambiar_iban(p_alumno uuid, p_iban text) returns void language plpgsql as $$
declare v_resp uuid; v_old text;
begin
  select responsable_id into v_resp from public.ac_alumnos where id = p_alumno;
  if v_resp is not null then
    select iban into v_old from public.ac_responsables_priv where responsable_id = v_resp;
    insert into public.ac_responsables_priv (responsable_id, iban) values (v_resp, p_iban)
      on conflict (responsable_id) do update set iban = excluded.iban;
  end if;
  insert into public.ac_domiciliaciones_priv (domiciliacion_id, iban)
    select d.id, p_iban from public.ac_domiciliaciones d where d.alumno_id = p_alumno
    on conflict (domiciliacion_id) do update set iban = excluded.iban;
  update public.ac_domiciliaciones_priv dp set iban = p_iban
    from public.ac_domiciliaciones d join public.ac_alumnos a on a.id = d.alumno_id
    where dp.domiciliacion_id = d.id and a.responsable_id = v_resp and a.id <> p_alumno
      and (dp.iban is null or dp.iban = '' or dp.iban = v_old);
end $$;
