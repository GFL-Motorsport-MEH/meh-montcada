-- 0212: Protocolos de la academia con fichas rellenables.
-- · ac_documentos pasa a tener tipo (informativo / ficha), curso, orden, módulo vinculado, original (ruta en OneDrive) y confidencialidad.
--   Una «ficha» guarda su definición como texto sencillo en la columna ficha (se edita desde la app, ver app/js/academia/fichas-dsl.js).
-- · ac_fichas: cada ficha rellenada (datos en jsonb), con estado, vínculos (alumno, profesora, tutoría, seguimiento), firmas y estado de la firma de la familia.
-- · Permiso nuevo ac_fichas. Bucket privado academia-fichas para las hojas firmadas escaneadas.
-- · Cada profesora puede subir y usar su propia firma (bucket academia-firmas, docente-<id>.png).

alter table public.ac_documentos
    add column if not exists tipo text not null default 'informativo' check (tipo in ('informativo', 'ficha')),
    add column if not exists curso text,
    add column if not exists orden integer not null default 0,
    add column if not exists modulo text,
    add column if not exists original text,
    add column if not exists confidencial boolean not null default false,
    add column if not exists ficha text,
    add column if not exists ficha_de uuid references public.ac_documentos(id) on delete set null;

-- una ficha confidencial solo la ve quien edita todos los protocolos (dirección y coordinación)
drop policy if exists "confidencial" on public.ac_documentos;
create policy "confidencial" on public.ac_documentos as restrictive for select to authenticated
    using (not confidencial or (select public.perm_edita_todo('ac_documentos')));

create or replace function public.doc_ficha_visible(d uuid)
returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.ac_documentos x where x.id = d and (not x.confidencial or public.perm_edita_todo('ac_documentos')))
$$;

create table if not exists public.ac_fichas (
    id uuid primary key default gen_random_uuid(),
    documento_id uuid not null references public.ac_documentos(id) on delete restrict,
    titulo text not null default '',
    datos jsonb not null default '{}'::jsonb,
    estado text not null default 'borrador' check (estado in ('borrador', 'enviada', 'revisada', 'cerrada')),
    alumno_id uuid references public.ac_alumnos(id) on delete set null,
    profile_id uuid references public.profiles(id) on delete set null,
    tutoria_id uuid references public.ac_tutorias(id) on delete set null,
    seguimiento_id uuid references public.ac_seguimientos(id) on delete set null,
    firmas jsonb not null default '[]'::jsonb,
    firma_familia text not null default 'no_requiere' check (firma_familia in ('no_requiere', 'pendiente_imprimir', 'pendiente_escanear', 'firmada')),
    firmado_ruta text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_fichas_doc_idx on public.ac_fichas (documento_id, estado);
create index if not exists ac_fichas_alumno_idx on public.ac_fichas (alumno_id);
create index if not exists ac_fichas_firma_idx on public.ac_fichas (firma_familia) where firma_familia in ('pendiente_imprimir', 'pendiente_escanear');
create or replace trigger ac_fichas_set_updated before update on public.ac_fichas for each row execute procedure public.set_updated_audit();

alter table public.ac_fichas enable row level security;
create policy "leer" on public.ac_fichas for select to authenticated using (
    public.doc_ficha_visible(documento_id)
    and ((select public.perm_ve('ac_fichas')) or ((select public.perm_edita('ac_fichas')) and created_by = auth.uid())));
create policy "insertar" on public.ac_fichas for insert to authenticated with check (
    public.doc_ficha_visible(documento_id)
    and ((select public.perm_edita_todo('ac_fichas')) or ((select public.perm_edita('ac_fichas')) and (alumno_id is null or public.es_mi_alumno(alumno_id)))));
create policy "modificar" on public.ac_fichas for update to authenticated
    using (public.doc_ficha_visible(documento_id) and ((select public.perm_edita_todo('ac_fichas')) or ((select public.perm_edita('ac_fichas')) and created_by = auth.uid())))
    with check (public.doc_ficha_visible(documento_id) and ((select public.perm_edita_todo('ac_fichas')) or ((select public.perm_edita('ac_fichas')) and created_by = auth.uid())));
create policy "borrar" on public.ac_fichas for delete to authenticated using (
    (select public.perm_edita_todo('ac_fichas')) or ((select public.perm_edita('ac_fichas')) and created_by = auth.uid() and estado = 'borrador'));
create policy "centro" on public.ac_fichas as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id))
    with check ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id));

-- permiso nuevo: dirección y coordinación ven y editan todas; la profesora, las suyas
insert into public.rol_permisos (rol, permiso, alcance, editar) values
    ('direccion', 'ac_fichas', 'todo', true), ('coordinacion', 'ac_fichas', 'todo', true), ('profesora', 'ac_fichas', 'propio', true)
on conflict (rol, permiso) do nothing;

-- hojas firmadas escaneadas (privado)
insert into storage.buckets (id, name, public) values ('academia-fichas', 'academia-fichas', false) on conflict (id) do nothing;
create policy "fichas lee" on storage.objects for select to authenticated using (bucket_id = 'academia-fichas' and (select public.perm_edita('ac_fichas')));
create policy "fichas sube" on storage.objects for insert to authenticated with check (bucket_id = 'academia-fichas' and (select public.perm_edita('ac_fichas')));
create policy "fichas cambia" on storage.objects for update to authenticated using (bucket_id = 'academia-fichas' and (select public.perm_edita('ac_fichas'))) with check (bucket_id = 'academia-fichas');
create policy "fichas borra" on storage.objects for delete to authenticated using (bucket_id = 'academia-fichas' and (select public.perm_edita_todo('ac_fichas')));

-- cada profesora sube y usa SU firma (docente-<id de su ficha de profesora>.png); dirección/coordinación (al_business) siguen gestionando las de todos
create or replace function public.mi_profesora_id() returns uuid language sql stable security definer set search_path = public as $$ select id from public.ac_profesoras where profile_id = auth.uid() limit 1 $$;
create policy "firma propia lee" on storage.objects for select to authenticated using (bucket_id = 'academia-firmas' and name = 'docente-' || (select public.mi_profesora_id())::text || '.png');
create policy "firma propia sube" on storage.objects for insert to authenticated with check (bucket_id = 'academia-firmas' and name = 'docente-' || (select public.mi_profesora_id())::text || '.png');
create policy "firma propia cambia" on storage.objects for update to authenticated using (bucket_id = 'academia-firmas' and name = 'docente-' || (select public.mi_profesora_id())::text || '.png') with check (bucket_id = 'academia-firmas' and name = 'docente-' || (select public.mi_profesora_id())::text || '.png');
-- quien edita fichas puede ver las firmas de las profesoras para imprimirlas
create policy "firma fichas lee" on storage.objects for select to authenticated using (bucket_id = 'academia-firmas' and name like 'docente-%' and (select public.perm_edita_todo('ac_fichas')));
