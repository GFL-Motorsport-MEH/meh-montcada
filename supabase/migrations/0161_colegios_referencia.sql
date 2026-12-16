-- Colegios de referencia de cada localidad y sus días sin cole (lliure disposició, festa local del colegio…).
-- Se muestran en el calendario como capa informativa para la administración y el equipo; no salen en los enlaces públicos.
create table if not exists public.ac_colegios_ref (
    id uuid primary key default gen_random_uuid(),
    nombre text not null,
    localidad text not null,
    web text,
    orden int not null default 0,
    created_at timestamptz not null default now()
);
create table if not exists public.ac_colegio_dias (
    id uuid primary key default gen_random_uuid(),
    colegio_id uuid not null references public.ac_colegios_ref(id) on delete cascade,
    fecha date not null,
    motivo text,
    created_at timestamptz not null default now(),
    unique (colegio_id, fecha)
);
alter table public.ac_colegios_ref enable row level security;
alter table public.ac_colegio_dias enable row level security;
create policy leer on public.ac_colegios_ref for select to authenticated using (public.perm_alguno('ac_grupos', 'ac_calendario'));
create policy leer on public.ac_colegio_dias for select to authenticated using (public.perm_alguno('ac_grupos', 'ac_calendario'));
create policy editar on public.ac_colegios_ref for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
create policy editar on public.ac_colegio_dias for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_colegios_ref, public.ac_colegio_dias to authenticated;

insert into public.ac_colegios_ref (nombre, localidad, web, orden) select * from (values
    ('Escola Elvira Cuyàs', 'Montcada i Reixac', null, 1),
    ('Escola Mas Rampinyó', 'Montcada i Reixac', 'https://agora.xtec.cat/esc-masrampinyo/', 2),
    ('Escola Fedac', 'Montcada i Reixac', 'https://montcada.fedac.cat/', 3),
    ('CEIP Jacinto Benavente', 'Alcantarilla', null, 1)
) v(nombre, localidad, web, orden) where not exists (select 1 from public.ac_colegios_ref);
