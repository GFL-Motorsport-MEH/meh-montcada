-- 0152: Remesas — apartado «Cambios del mes» entre el resumen y el listado: ID alumno / Cambio / Info (nuevo IBAN, etc.).
-- Las líneas con auto = true las crea la propia pantalla cuando la cuota de un alumno de remesas cambia de un mes a otro
-- (en Pagos o en la ficha); anterior/nueva evitan repetirlas.
create table if not exists public.ac_remesa_cambios (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id),
    mes text not null check (mes in ('septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto')),
    alumno_id uuid references public.ac_alumnos(id) on delete cascade,
    cambio text,
    info text,
    auto boolean not null default false,
    anterior numeric(8, 2),
    nueva numeric(8, 2),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create index if not exists ac_remesa_cambios_curso_mes_idx on public.ac_remesa_cambios (curso_id, mes);
create index if not exists ac_remesa_cambios_alumno_idx on public.ac_remesa_cambios (alumno_id);

create or replace trigger ac_remesa_cambios_set_updated before update on public.ac_remesa_cambios for each row execute procedure public.set_updated_audit();

alter table public.ac_remesa_cambios enable row level security;
create policy leer on public.ac_remesa_cambios for select to authenticated using ((select public.perm_ve_alguno('ac_pagos', 'ac_remesas')));
create policy insertar on public.ac_remesa_cambios for insert to authenticated with check ((select public.perm_edita_todo('ac_pagos')) or (select public.perm_edita_todo('ac_remesas')));
create policy modificar on public.ac_remesa_cambios for update to authenticated using ((select public.perm_edita_todo('ac_pagos')) or (select public.perm_edita_todo('ac_remesas'))) with check ((select public.perm_edita_todo('ac_pagos')) or (select public.perm_edita_todo('ac_remesas')));
create policy borrar on public.ac_remesa_cambios for delete to authenticated using ((select public.perm_edita_todo('ac_pagos')) or (select public.perm_edita_todo('ac_remesas')));
create policy centro on public.ac_remesa_cambios as restrictive for all to authenticated
    using ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id))
    with check ((select public.mi_centro()) is null or alumno_id is null or public.alumno_centro_ok(alumno_id));
