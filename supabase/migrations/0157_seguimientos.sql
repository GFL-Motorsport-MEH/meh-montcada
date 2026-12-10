-- 0157: Seguimiento de alumnos como «hilo»: se abre un seguimiento a un alumno y se le van añadiendo comentarios en distintas fechas
-- (los comentarios son filas de ac_anotaciones con seguimiento_id). Puede tener una periodicidad y una persona responsable: con eso, más
-- adelante, se añadirá al calendario de esa persona y se le enviará un aviso/correo el día que toque (proxima).
create table if not exists public.ac_seguimientos (
    id uuid primary key default gen_random_uuid(),
    alumno_id uuid not null references public.ac_alumnos(id) on delete cascade,
    titulo text not null,
    estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
    responsable_id uuid references public.profiles(id) on delete set null,
    periodo_valor integer check (periodo_valor is null or periodo_valor > 0),
    periodo_unidad text check (periodo_unidad is null or periodo_unidad in ('dias', 'semanas', 'meses')),
    proxima date,
    ultima_revision date,
    cerrado_at timestamptz,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_seguimientos_alumno_idx on public.ac_seguimientos (alumno_id, estado);
create index if not exists ac_seguimientos_proxima_idx on public.ac_seguimientos (proxima) where estado = 'abierto';
create or replace trigger ac_seguimientos_set_updated before update on public.ac_seguimientos for each row execute procedure public.set_updated_audit();

alter table public.ac_anotaciones add column if not exists seguimiento_id uuid references public.ac_seguimientos(id) on delete cascade;
create index if not exists ac_anotaciones_seguimiento_idx on public.ac_anotaciones (seguimiento_id, fecha);

alter table public.ac_seguimientos enable row level security;
create policy "leer" on public.ac_seguimientos for select to authenticated using (
    (select public.perm_ve_alguno(variadic array['ac_seguimiento', 'ac_alumnos']))
    or ((select public.perm_propio_alguno(variadic array['ac_seguimiento', 'ac_tutorias'])) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())));
create policy "insertar" on public.ac_seguimientos for insert to authenticated with check (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos'))
    or ((select public.perm_edita('ac_seguimiento')) and public.es_mi_alumno(alumno_id)));
create policy "modificar" on public.ac_seguimientos for update to authenticated using (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos'))
    or ((select public.perm_edita('ac_seguimiento')) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())))
  with check (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos'))
    or ((select public.perm_edita('ac_seguimiento')) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())));
create policy "borrar" on public.ac_seguimientos for delete to authenticated using (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos'))
    or ((select public.perm_edita('ac_seguimiento')) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid())));
create policy "centro" on public.ac_seguimientos as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id))
    with check ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id));
