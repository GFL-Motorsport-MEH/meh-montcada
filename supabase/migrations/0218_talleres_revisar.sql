-- Talleres › «📝 Cosas a revisar»: lista compartida (pendiente / revisado), editable por quien edita el calendario (Paula Alcalá, coordinación).
create table if not exists public.ac_talleres_revisar (
  id uuid primary key default gen_random_uuid(),
  texto text not null check (btrim(texto) <> ''),
  hecho boolean not null default false,
  hecho_por uuid references public.profiles(id) on delete set null,
  hecho_at timestamptz,
  orden int not null default 0,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ac_talleres_revisar enable row level security;
drop policy if exists leer on public.ac_talleres_revisar;
create policy leer on public.ac_talleres_revisar for select to authenticated using ((select perm_ve('ac_calendario')));
drop policy if exists escribir on public.ac_talleres_revisar;
create policy escribir on public.ac_talleres_revisar for all to authenticated
  using ((select perm_edita('ac_calendario'))) with check ((select perm_edita('ac_calendario')));
do $$ begin
  alter publication supabase_realtime add table public.ac_talleres_revisar;
exception when duplicate_object then null; end $$;
