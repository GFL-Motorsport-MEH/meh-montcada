-- 0172: borradores de horario. Copia de todo lo de Horarios (grupos, sesiones, alumnos en grupos, apuntados a mano / lista de espera,
-- horas de las profesoras y uso de aulas) para probar cambios sin tocar el horario real. Solo administradores (acceso total).
-- datos = estado del borrador; base = cómo estaba el horario real al crearlo (para aplicar solo lo que se cambió en el borrador).
create table if not exists public.ac_horario_borradores (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    nombre text not null check (length(btrim(nombre)) > 0),
    datos jsonb not null default '{}'::jsonb,
    base jsonb not null default '{}'::jsonb,
    aplicado_at timestamptz,
    aplicado_por uuid references public.profiles(id),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_horario_borradores_curso_idx on public.ac_horario_borradores (curso_id);
drop trigger if exists ac_horario_borradores_set_updated on public.ac_horario_borradores;
create trigger ac_horario_borradores_set_updated before update on public.ac_horario_borradores for each row execute procedure public.set_updated_audit();
alter table public.ac_horario_borradores enable row level security;
drop policy if exists solo_admin on public.ac_horario_borradores;
create policy solo_admin on public.ac_horario_borradores for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant all on public.ac_horario_borradores to authenticated;
