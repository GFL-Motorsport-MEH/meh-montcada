-- 0155: documentos de cada alumno (fichas de inscripción, autorizaciones para salir solos…).
-- Los archivos están en OneDrive («od:<id>», p. ej. la carpeta «Fichas de Inscripcion» ya existente) o, si no hay OneDrive, en el bucket privado «alumnos-docs».
create table if not exists public.ac_alumno_docs (
    id uuid primary key default gen_random_uuid(),
    alumno_id uuid references public.ac_alumnos(id) on delete cascade,   -- null = archivo de la carpeta que aún no se ha podido relacionar con nadie
    curso_id uuid references public.cursos(id),
    tipo text not null default 'Ficha de inscripción',
    nombre text not null,
    ruta text not null,
    tamano bigint,
    origen text not null default 'subida' check (origen in ('subida', 'carpeta')),
    revisar boolean not null default false,
    nota text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create unique index if not exists ac_alumno_docs_ruta_uq on public.ac_alumno_docs (ruta);
create index if not exists ac_alumno_docs_alumno_idx on public.ac_alumno_docs (alumno_id);
create index if not exists ac_alumno_docs_curso_idx on public.ac_alumno_docs (curso_id, tipo);

create or replace trigger ac_alumno_docs_set_updated before update on public.ac_alumno_docs for each row execute procedure public.set_updated_audit();

alter table public.ac_alumno_docs enable row level security;
create policy "leer" on public.ac_alumno_docs for select to authenticated using ((select public.perm_ve('ac_alumnos')));
create policy "insertar" on public.ac_alumno_docs for insert to authenticated with check ((select public.perm_edita('ac_alumnos')));
create policy "modificar" on public.ac_alumno_docs for update to authenticated using ((select public.perm_edita('ac_alumnos'))) with check ((select public.perm_edita('ac_alumnos')));
create policy "borrar" on public.ac_alumno_docs for delete to authenticated using ((select public.perm_edita('ac_alumnos')));
create policy "centro" on public.ac_alumno_docs as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id))
    with check ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('alumnos-docs', 'alumnos-docs', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
create policy "leer alumnos-docs" on storage.objects for select to authenticated using (bucket_id = 'alumnos-docs' and (select public.perm_ve('ac_alumnos')));
create policy "subir alumnos-docs" on storage.objects for insert to authenticated with check (bucket_id = 'alumnos-docs' and (select public.perm_edita('ac_alumnos')));
create policy "borrar alumnos-docs" on storage.objects for delete to authenticated using (bucket_id = 'alumnos-docs' and (select public.perm_edita('ac_alumnos')));
