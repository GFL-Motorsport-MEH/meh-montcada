-- Talleres (17-dic-2026, 2ª parte). Cada nivel dura 2 cursos, así que libros y materiales van por EDICIÓN (1 o 2): lo que se apunta
-- en un taller (notas y lista de la compra) sirve para dentro de dos años. 2026.27 = edición 2.
-- ac_talleres_config: los datos con los que se genera el calendario de talleres de un curso (comienzo y fin de clases, pausas,
-- unidad y taller de inicio de cada nivel, inicio de Halloween y Christmas, extraescolares) y la edición del curso.
create table if not exists public.ac_talleres_config (
    curso_id uuid primary key references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null default public.centro_principal(),
    edicion smallint not null default 1 check (edicion in (1, 2)),
    config jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
drop trigger if exists ac_talleres_config_set_updated on public.ac_talleres_config;
create trigger ac_talleres_config_set_updated before update on public.ac_talleres_config for each row execute procedure public.set_updated_audit();

-- lista de la compra / materiales: ahora por edición
alter table public.ac_taller_materiales add column if not exists edicion smallint not null default 2 check (edicion in (1, 2));
alter table public.ac_taller_materiales alter column edicion drop default;
drop index if exists ac_taller_materiales_idx;
create index if not exists ac_taller_materiales_idx on public.ac_taller_materiales (edicion, nivel, unidad, taller);

-- notas de cada taller (unidad + taller + nivel + edición): qué tener en cuenta, cuidado con…, cambios en los packs
create table if not exists public.ac_taller_notas (
    id uuid primary key default gen_random_uuid(),
    edicion smallint not null check (edicion in (1, 2)),
    nivel smallint not null check (nivel between 1 and 9),
    unidad text not null,
    taller text not null check (taller in ('arts', 'cooking', 'drama', 'science', 'writers')),
    curso_id uuid references public.cursos(id) on delete set null,
    tipo text not null default 'nota' check (tipo in ('nota', 'cuidado', 'cambio')),
    texto text not null check (length(btrim(texto)) > 0),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id)
);
create index if not exists ac_taller_notas_idx on public.ac_taller_notas (edicion, nivel, unidad, taller);

-- qué se ha comprado ya este curso de la lista de un taller
create table if not exists public.ac_taller_compras (
    material_id uuid not null references public.ac_taller_materiales(id) on delete cascade,
    curso_id uuid not null references public.cursos(id) on delete cascade,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    primary key (material_id, curso_id)
);

alter table public.ac_talleres_config enable row level security;
alter table public.ac_taller_notas enable row level security;
alter table public.ac_taller_compras enable row level security;
do $$ declare t text; begin
  foreach t in array array['ac_talleres_config', 'ac_taller_notas', 'ac_taller_compras'] loop
    execute format('drop policy if exists leer on public.%I', t);
    execute format('create policy leer on public.%I for select to authenticated using (public.perm_alguno(''ac_grupos'', ''ac_calendario''))', t);
    execute format('drop policy if exists escribir on public.%I', t);
    execute format('create policy escribir on public.%I for all to authenticated using (public.perm_edita_todo(''ac_calendario'')) with check (public.perm_edita_todo(''ac_calendario''))', t);
  end loop;
end $$;
drop policy if exists centro on public.ac_talleres_config;
create policy centro on public.ac_talleres_config as restrictive for all to authenticated using (public.centro_ok(centro_id)) with check (public.centro_ok(centro_id));
grant all on public.ac_talleres_config, public.ac_taller_notas, public.ac_taller_compras to authenticated;
