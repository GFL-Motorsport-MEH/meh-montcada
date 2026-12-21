-- Carpetas (familias) de formularios con nombre editable desde la app.
-- ac_formularios.familia guarda la CLAVE de la carpeta (no cambia nunca: Business la usa para encontrar sus pruebas);
-- el nombre que se ve sale de esta tabla y se puede cambiar sin tocar ningún formulario.
create table if not exists public.ac_form_familias (
  clave text primary key,
  nombre text not null unique check (btrim(nombre) <> ''),
  orden int not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.ac_form_familias (clave, nombre, orden) values
  ('Camps', 'Camps', 1), ('Fun Days', 'Fun Days', 2), ('Encuestas', 'Encuestas', 3), ('Gestión académica', 'Gestión académica', 4),
  ('Level test', 'Level test', 5), ('Business Reports', 'Business Reports', 6), ('Intensivos', 'Intensivos', 7), ('Prematrículas', 'Prematrículas', 8)
on conflict (clave) do nothing;

alter table public.ac_form_familias enable row level security;
drop policy if exists leer on public.ac_form_familias;
create policy leer on public.ac_form_familias for select to authenticated using ((select perm_ve('ac_formularios')));
drop policy if exists modificar on public.ac_form_familias;
create policy modificar on public.ac_form_familias for update to authenticated
  using ((select perm_edita_todo('ac_formularios'))) with check ((select perm_edita_todo('ac_formularios')));

do $$ begin
  alter publication supabase_realtime add table public.ac_form_familias;
exception when duplicate_object then null; end $$;
