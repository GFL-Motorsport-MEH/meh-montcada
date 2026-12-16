-- 0165: Horario como el Excel.
--  · ac_alumno_grupo.dias: días de la semana (1=L … 5=V) a los que viene el alumno dentro de su grupo; null = todos los del grupo
--    (en el Excel hay alumnos que solo vienen el lunes o solo el miércoles de un grupo L-X).
--  · ac_grupo_pendientes: lo que en el Excel va en amarillo. tipo 'alta' = alumno apuntado a mano en el grupo mientras trae la ficha
--    (se ve en la lista del grupo resaltado en amarillo); tipo 'espera' = lista de espera debajo del grupo (nombre, teléfono, nuevo/cambio).
--    Puede llevar alumno_id si ya existe la ficha, o solo el nombre.
--  · ac_profesora_bloqueos: horas en que una profesora no está disponible (se ven en gris oscuro en «Por profesora»).
alter table public.ac_alumno_grupo add column if not exists dias smallint[];

create table if not exists public.ac_grupo_pendientes (
    id uuid primary key default gen_random_uuid(),
    grupo_id uuid not null references public.ac_grupos(id) on delete cascade,
    tipo text not null default 'espera' check (tipo in ('alta', 'espera')),
    alumno_id uuid references public.ac_alumnos(id) on delete set null,
    nombre text,
    telefono text,
    nota text,
    dias smallint[],
    orden integer not null default 0,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    check (alumno_id is not null or coalesce(trim(nombre), '') <> '')
);
create index if not exists ac_grupo_pendientes_grupo_idx on public.ac_grupo_pendientes (grupo_id, tipo, orden);
create or replace trigger ac_grupo_pendientes_set_updated before update on public.ac_grupo_pendientes for each row execute procedure public.set_updated_audit();
alter table public.ac_grupo_pendientes enable row level security;
create policy "leer" on public.ac_grupo_pendientes for select to authenticated using (
    (select public.perm_ve_alguno(variadic array['ac_grupos', 'ac_calendario', 'ac_alumnos']))
    or ((select public.perm_propio_alguno(variadic array['ac_grupos', 'ac_calendario'])) and public.es_mi_grupo(grupo_id)));
create policy "insertar" on public.ac_grupo_pendientes for insert to authenticated with check (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "modificar" on public.ac_grupo_pendientes for update to authenticated
    using ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')))
    with check ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "borrar" on public.ac_grupo_pendientes for delete to authenticated using (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "centro" on public.ac_grupo_pendientes as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or public.grupo_centro_ok(grupo_id))
    with check ((select public.mi_centro()) is null or public.grupo_centro_ok(grupo_id));

create table if not exists public.ac_profesora_bloqueos (
    id uuid primary key default gen_random_uuid(),
    profesora_id uuid not null references public.ac_profesoras(id) on delete cascade,
    curso_id uuid references public.cursos(id) on delete cascade,
    dia smallint not null check (dia between 1 and 7),
    hora_inicio time not null,
    hora_fin time not null check (hora_fin > hora_inicio),
    nota text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_profesora_bloqueos_prof_idx on public.ac_profesora_bloqueos (profesora_id, dia);
create or replace trigger ac_profesora_bloqueos_set_updated before update on public.ac_profesora_bloqueos for each row execute procedure public.set_updated_audit();
alter table public.ac_profesora_bloqueos enable row level security;
create policy "leer" on public.ac_profesora_bloqueos for select to authenticated using (
    (select public.perm_alguno(variadic array['ac_grupos', 'ac_calendario'])));
create policy "insertar" on public.ac_profesora_bloqueos for insert to authenticated with check (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "modificar" on public.ac_profesora_bloqueos for update to authenticated
    using ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')))
    with check ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "borrar" on public.ac_profesora_bloqueos for delete to authenticated using (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
