-- Ficha de cada taller (edición + nivel + unidad + taller), como el Excel «KIDS Talleres»: nombre del taller, receta (Cooking),
-- fotos (con miniatura) y enlaces. La lista de la compra sigue en ac_taller_materiales (ahora con «lugar» de compra) y las
-- notas en ac_taller_notas. Todo editable desde Calendario › Talleres.
create table if not exists public.ac_taller_fichas (
    id uuid primary key default gen_random_uuid(),
    edicion smallint not null check (edicion in (1, 2)),
    nivel smallint not null check (nivel between 1 and 9),
    unidad text not null,
    taller text not null check (taller in ('arts', 'cooking', 'drama', 'science', 'writers')),
    nombre text,
    receta text,
    enlaces jsonb not null default '[]'::jsonb,   -- [{ url, texto }]
    fotos jsonb not null default '[]'::jsonb,     -- [ruta en el bucket «talleres»]
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    unique (edicion, nivel, unidad, taller)
);
drop trigger if exists ac_taller_fichas_set_updated on public.ac_taller_fichas;
create trigger ac_taller_fichas_set_updated before update on public.ac_taller_fichas for each row execute procedure public.set_updated_audit();
alter table public.ac_taller_fichas enable row level security;
drop policy if exists leer on public.ac_taller_fichas;
create policy leer on public.ac_taller_fichas for select to authenticated using (public.perm_alguno('ac_grupos', 'ac_calendario'));
drop policy if exists escribir on public.ac_taller_fichas;
create policy escribir on public.ac_taller_fichas for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_taller_fichas to authenticated;

-- dónde se compra cada material de la lista
alter table public.ac_taller_materiales add column if not exists lugar text;

-- fotos de los talleres (manualidades, recetas: sin datos personales) → bucket público de lectura, como «portadas»
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('talleres', 'talleres', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "talleres ve fotos" on storage.objects;
create policy "talleres ve fotos" on storage.objects for select to authenticated using (bucket_id = 'talleres' and public.perm_alguno('ac_grupos', 'ac_calendario'));
drop policy if exists "talleres sube fotos" on storage.objects;
create policy "talleres sube fotos" on storage.objects for insert to authenticated with check (bucket_id = 'talleres' and public.perm_edita_todo('ac_calendario'));
drop policy if exists "talleres cambia fotos" on storage.objects;
create policy "talleres cambia fotos" on storage.objects for update to authenticated using (bucket_id = 'talleres' and public.perm_edita_todo('ac_calendario'));
drop policy if exists "talleres borra fotos" on storage.objects;
create policy "talleres borra fotos" on storage.objects for delete to authenticated using (bucket_id = 'talleres' and public.perm_edita_todo('ac_calendario'));
