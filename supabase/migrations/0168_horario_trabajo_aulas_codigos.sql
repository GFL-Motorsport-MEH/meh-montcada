-- 0168: Horario (17-dic-2026).
--  · ac_profesora_bloqueos.tipo: además de «no disponible» (gris oscuro) guarda horas de trabajo que no son clase:
--    reunión, coordinación, marketing u otro. Estas sí suman en las horas de la profesora.
--  · ac_aula_usos: uso de las aulas tal cual el Excel «Uso clases 2026» (cada bloque: aula, día, horas y texto),
--    independiente de las sesiones de los grupos (los Kids rotan por las aulas).
--  · ac_sesiones.codigo: código de grupo LX-Y (K/T/A/E/B + nivel + número), uno distinto por sesión (día).
alter table public.ac_profesora_bloqueos add column if not exists tipo text not null default 'no_disponible';
alter table public.ac_profesora_bloqueos drop constraint if exists ac_profesora_bloqueos_tipo_check;
alter table public.ac_profesora_bloqueos add constraint ac_profesora_bloqueos_tipo_check
    check (tipo in ('no_disponible', 'reunion', 'coordinacion', 'marketing', 'otro'));

alter table public.ac_sesiones add column if not exists codigo text;

create table if not exists public.ac_aula_usos (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid references public.cursos(id) on delete cascade,
    aula_id uuid not null references public.ac_aulas(id) on delete cascade,
    dia smallint not null check (dia between 1 and 7),
    hora_inicio time not null,
    hora_fin time not null check (hora_fin > hora_inicio),
    etiqueta text not null,
    color text,
    nota text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_aula_usos_aula_idx on public.ac_aula_usos (curso_id, aula_id, dia);
create or replace trigger ac_aula_usos_set_updated before update on public.ac_aula_usos for each row execute procedure public.set_updated_audit();
alter table public.ac_aula_usos enable row level security;
create policy "leer" on public.ac_aula_usos for select to authenticated using (
    (select public.perm_alguno(variadic array['ac_grupos', 'ac_calendario'])));
create policy "insertar" on public.ac_aula_usos for insert to authenticated with check (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "modificar" on public.ac_aula_usos for update to authenticated
    using ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')))
    with check ((select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
create policy "borrar" on public.ac_aula_usos for delete to authenticated using (
    (select public.perm_edita_todo('ac_grupos')) or (select public.perm_edita_todo('ac_calendario')));
