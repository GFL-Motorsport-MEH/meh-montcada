-- Eventos del calendario: formaciones, eventos e hitos.
-- A diferencia de las marcas de día (ac_calendario_marcas, una por día y tipo), aquí puede haber varios eventos el mismo día,
-- con hora, lugar y descripción. Mismas capas (audiencia) y mismos permisos que las marcas.
create table if not exists public.ac_calendario_eventos (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id),
    tipo text not null check (tipo in ('formacion', 'evento', 'hito')),
    titulo text not null check (length(btrim(titulo)) > 0),
    fecha date not null,
    fecha_fin date,                       -- null = un solo día
    hora_inicio time,
    hora_fin time,
    lugar text,
    descripcion text,
    audiencia text not null default 'equipo' check (audiencia in ('interno', 'equipo', 'familias')),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    check (fecha_fin is null or fecha_fin >= fecha),
    check (hora_fin is null or hora_inicio is null or hora_fin >= hora_inicio)
);
create index if not exists ac_calendario_eventos_curso_idx on public.ac_calendario_eventos (curso_id, fecha);
drop trigger if exists ac_calendario_eventos_set_updated on public.ac_calendario_eventos;
create trigger ac_calendario_eventos_set_updated before update on public.ac_calendario_eventos for each row execute procedure public.set_updated_audit();
alter table public.ac_calendario_eventos enable row level security;
drop policy if exists leer on public.ac_calendario_eventos;
create policy leer on public.ac_calendario_eventos for select to authenticated
    using (public.perm_alguno('ac_grupos', 'ac_calendario') and (audiencia <> 'interno' or public.perm_edita_todo('ac_calendario')));
drop policy if exists escribir on public.ac_calendario_eventos;
create policy escribir on public.ac_calendario_eventos for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_calendario_eventos to authenticated;
