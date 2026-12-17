-- Calendario de TALLERES (17-dic-2026). Kids: 5 talleres = 5 aulas (Arts & Crafts, Cooking & Gardening, Drama & Media,
-- Science & Robotics, Writers & Readers). Cada día cada nivel (L1–L5) está en un taller distinto y van rotando por bloques
-- (lunes–martes / miércoles–viernes); una unidad = los 5 talleres. Halloween (/H) y Christmas (/C) son unidades intercaladas.
-- Un festivo da el taller por hecho (no mueve la rotación). «variante»: academia o extraescolar de un colegio (p. ej. elvira).
create table if not exists public.ac_talleres_plan (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null default public.centro_principal(),
    variante text not null default 'academia',
    nivel smallint not null check (nivel between 1 and 9),
    fecha date not null,
    taller text not null check (taller in ('arts', 'cooking', 'drama', 'science', 'writers')),
    unidad text,
    nota text,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    unique (curso_id, variante, nivel, fecha)
);
create index if not exists ac_talleres_plan_fecha_idx on public.ac_talleres_plan (curso_id, fecha);
drop trigger if exists ac_talleres_plan_set_updated on public.ac_talleres_plan;
create trigger ac_talleres_plan_set_updated before update on public.ac_talleres_plan for each row execute procedure public.set_updated_audit();

-- materiales de cada unidad y taller (sirven de un curso a otro): pack del welcome pack, a comprar o lista del súper
create table if not exists public.ac_taller_materiales (
    id uuid primary key default gen_random_uuid(),
    nivel smallint not null check (nivel between 1 and 9),
    unidad text not null,
    taller text not null check (taller in ('arts', 'cooking', 'drama', 'science', 'writers')),
    material text not null check (length(btrim(material)) > 0),
    cantidad text,
    tipo text not null default 'comprar' check (tipo in ('pack', 'comprar', 'super', 'aula')),
    nota text,
    orden int not null default 0,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id)
);
create index if not exists ac_taller_materiales_idx on public.ac_taller_materiales (nivel, unidad, taller);

alter table public.ac_talleres_plan enable row level security;
alter table public.ac_taller_materiales enable row level security;
drop policy if exists leer on public.ac_talleres_plan;
create policy leer on public.ac_talleres_plan for select to authenticated using (public.perm_alguno('ac_grupos', 'ac_calendario'));
drop policy if exists escribir on public.ac_talleres_plan;
create policy escribir on public.ac_talleres_plan for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
drop policy if exists centro on public.ac_talleres_plan;
create policy centro on public.ac_talleres_plan as restrictive for all to authenticated using (public.centro_ok(centro_id)) with check (public.centro_ok(centro_id));
drop policy if exists leer on public.ac_taller_materiales;
create policy leer on public.ac_taller_materiales for select to authenticated using (public.perm_alguno('ac_grupos', 'ac_calendario'));
drop policy if exists escribir on public.ac_taller_materiales;
create policy escribir on public.ac_taller_materiales for all to authenticated using (public.perm_edita_todo('ac_calendario')) with check (public.perm_edita_todo('ac_calendario'));
grant all on public.ac_talleres_plan, public.ac_taller_materiales to authenticated;
