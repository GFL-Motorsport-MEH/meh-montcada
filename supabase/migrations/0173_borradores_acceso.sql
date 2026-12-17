-- 0173: borradores de horario también para personas concretas a las que el administrador dé acceso (además de los administradores).
create table if not exists public.ac_borradores_acceso (
    profile_id uuid primary key references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id)
);
alter table public.ac_borradores_acceso enable row level security;
drop policy if exists leer on public.ac_borradores_acceso;
create policy leer on public.ac_borradores_acceso for select to authenticated using (profile_id = (select auth.uid()) or public.es_admin());
drop policy if exists escribir on public.ac_borradores_acceso;
create policy escribir on public.ac_borradores_acceso for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant all on public.ac_borradores_acceso to authenticated;

create or replace function public.puede_borradores() returns boolean language sql stable security definer set search_path = public as $$
    select public.es_admin() or exists (select 1 from public.ac_borradores_acceso a where a.profile_id = auth.uid());
$$;
grant execute on function public.puede_borradores() to authenticated;
drop policy if exists solo_admin on public.ac_horario_borradores;
drop policy if exists con_acceso on public.ac_horario_borradores;
create policy con_acceso on public.ac_horario_borradores for all to authenticated using (public.puede_borradores()) with check (public.puede_borradores());
