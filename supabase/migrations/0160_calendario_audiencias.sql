-- Calendario por capas: cada marca dice quién la ve.
--   interno  = solo quien edita el calendario (administración)
--   equipo   = el equipo (profesoras) y administración
--   familias = también familias/alumnos (lo que sale en los enlaces públicos de suscripción)
alter table public.ac_calendario_marcas add column if not exists audiencia text not null default 'familias' check (audiencia in ('interno', 'equipo', 'familias'));

-- las marcas internas no las ven las profesoras aunque puedan ver el calendario
drop policy if exists leer on public.ac_calendario_marcas;
create policy leer on public.ac_calendario_marcas for select to authenticated
    using (public.perm_alguno('ac_grupos', 'ac_calendario') and (audiencia <> 'interno' or public.perm_edita_todo('ac_calendario')));

-- enlaces de suscripción (.ics) por capa: el token es el secreto; solo administración los crea y los ve
create table if not exists public.ac_calendario_feeds (
    id uuid primary key default gen_random_uuid(),
    token uuid not null default gen_random_uuid() unique,
    nombre text not null,
    audiencia text not null check (audiencia in ('equipo', 'familias')),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id)
);
alter table public.ac_calendario_feeds enable row level security;
create policy gestionar on public.ac_calendario_feeds for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_calendario_feeds to authenticated;
