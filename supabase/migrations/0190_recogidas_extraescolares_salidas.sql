-- 0190: autorizaciones de salida de menores (listado y agenda) y enlaces a carpetas de OneDrive de Recogidas
-- (extraescolares por centro y autorizaciones de salida). Mismos permisos que Recogidas.
create table if not exists public.ac_autorizaciones_salida (
    id uuid primary key default gen_random_uuid(),
    alumno_id uuid not null references public.ac_alumnos(id) on delete cascade,
    curso_id uuid not null references public.cursos(id),
    tipo text not null default 'persona' check (tipo in ('persona', 'sola')),  -- persona: la recoge alguien que no son sus padres · sola: sale solo
    persona text,
    parentesco text,
    telefono text,
    dias int[] not null default '{}',
    hora time,
    firmada boolean not null default false,
    fecha_firma date,
    enlace text,           -- enlace al documento firmado (OneDrive)
    observaciones text,
    activa boolean not null default true,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_autorizaciones_salida_alumno_idx on public.ac_autorizaciones_salida (alumno_id);
create index if not exists ac_autorizaciones_salida_curso_idx on public.ac_autorizaciones_salida (curso_id, activa);
create trigger ac_autorizaciones_salida_set_updated before update on public.ac_autorizaciones_salida for each row execute procedure public.set_updated_audit();
alter table public.ac_autorizaciones_salida enable row level security;
create policy leer on public.ac_autorizaciones_salida for select to authenticated using (public.perm_ve('ac_recogidas'));
create policy insertar on public.ac_autorizaciones_salida for insert to authenticated with check (public.perm_edita_todo('ac_recogidas'));
create policy modificar on public.ac_autorizaciones_salida for update to authenticated using (public.perm_edita_todo('ac_recogidas')) with check (public.perm_edita_todo('ac_recogidas'));
create policy borrar on public.ac_autorizaciones_salida for delete to authenticated using (public.perm_edita_todo('ac_recogidas'));
create policy centro on public.ac_autorizaciones_salida as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id))
    with check ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id));

create table if not exists public.ac_enlaces_carpeta (
    clave text primary key,   -- extra_mas_rampinyo · extra_elvira_cuyas · extra_fedac · salidas…
    url text,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create trigger ac_enlaces_carpeta_set_updated before update on public.ac_enlaces_carpeta for each row execute procedure public.set_updated_audit();
alter table public.ac_enlaces_carpeta enable row level security;
create policy leer on public.ac_enlaces_carpeta for select to authenticated using (public.perm_ve('ac_recogidas'));
create policy insertar on public.ac_enlaces_carpeta for insert to authenticated with check (public.perm_edita_todo('ac_recogidas'));
create policy modificar on public.ac_enlaces_carpeta for update to authenticated using (public.perm_edita_todo('ac_recogidas')) with check (public.perm_edita_todo('ac_recogidas'));
create policy borrar on public.ac_enlaces_carpeta for delete to authenticated using (public.perm_edita_todo('ac_recogidas'));
