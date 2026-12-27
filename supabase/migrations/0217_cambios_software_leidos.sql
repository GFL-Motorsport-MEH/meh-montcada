-- Registro de cambios: cada usuario marca como «leído» lo que ya ha visto (se le archiva solo a él).
create table if not exists public.ac_cambios_leidos (
    cambio_id uuid not null references public.ac_cambios_software(id) on delete cascade,
    user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
    leido_at timestamptz not null default now(),
    primary key (cambio_id, user_id)
);
alter table public.ac_cambios_leidos enable row level security;
create policy "mios_leer" on public.ac_cambios_leidos for select using (user_id = auth.uid());
create policy "mios_insertar" on public.ac_cambios_leidos for insert with check (user_id = auth.uid() and public.perm_ve('ac_tareas'));
create policy "mios_borrar" on public.ac_cambios_leidos for delete using (user_id = auth.uid());
grant select, insert, delete on public.ac_cambios_leidos to authenticated;

-- (aplicado aparte) entrada del registro de este cambio
insert into public.ac_cambios_software (fecha, modulo, pestana, texto, created_at)
select '2026-12-27','academia','Tareas','Registro de cambios agrupado por pestaña; cada usuario marca «Leído» y se le archiva solo a él.', '2026-12-27 12:17+01'
where not exists (select 1 from public.ac_cambios_software where texto like 'Registro de cambios agrupado por pestaña%');
