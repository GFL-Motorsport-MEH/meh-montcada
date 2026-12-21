-- 0195: ALUMNOS · Business (alumnos cuya empresa paga el curso; informe de progreso MCER, pruebas online y asistencia FUNDAE).
-- Solo CREATE / INSERT (sin borrados).
create table if not exists public.al_business (
    id uuid primary key default gen_random_uuid(),
    alumno_id uuid not null unique references public.ac_alumnos(id) on delete cascade,
    empresa text,
    docente_id uuid references public.ac_profesoras(id),
    coordinacion text,
    inicio date not null default '2026-09-07',
    anios smallint not null default 2,                 -- el nivel B2 se consigue en 2 cursos
    sesiones_anio smallint not null default 70,
    horas_sesion numeric(3,1) not null default 1.5,
    fundae boolean not null default true,
    min_fundae smallint not null default 75,
    min_empresa smallint not null default 85,
    valoraciones jsonb not null default '{}'::jsonb,   -- { "1-t1": { participacion, autonomo, evolucion, fuertes, mejora, plan } }
    valoracion_final text,
    hojas jsonb not null default '[]'::jsonb,          -- hojas de firma escaneadas (bucket alumnos-material)
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create table if not exists public.al_business_pruebas (
    id uuid primary key default gen_random_uuid(),
    clave text not null unique,
    titulo text not null,
    definicion jsonb not null,                         -- incluye las respuestas correctas (k): nunca salen en la web pública
    activa boolean not null default true
);
create table if not exists public.al_business_intentos (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.al_business(id) on delete cascade,
    alumno_id uuid not null references public.ac_alumnos(id) on delete cascade,
    prueba_id uuid references public.al_business_pruebas(id),
    anio smallint not null default 1,
    momento text not null check (momento in ('inicial','t1','t2','final')),
    fecha date,
    token uuid not null unique default gen_random_uuid(),
    estado text not null default 'pendiente' check (estado in ('pendiente','entregada','corregida')),
    respuestas jsonb,
    redaccion text,
    puntos jsonb not null default '{}'::jsonb,         -- { uoe, read, listen, writing, speaking } en puntos
    rubricas jsonb not null default '{}'::jsonb,       -- { writing:[4], speaking:[4] }
    observaciones text,
    entregada_at timestamptz,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    unique (business_id, anio, momento)
);
create table if not exists public.al_business_sesiones (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.al_business(id) on delete cascade,
    alumno_id uuid not null references public.ac_alumnos(id) on delete cascade,
    fecha date not null,
    crm boolean,                                        -- registro del CRM (null = sin registro)
    firmada boolean,                                    -- hoja de firma FUNDAE (null = sin revisar)
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id),
    unique (business_id, fecha)
);

do $$
declare t text;
begin
    foreach t in array array['al_business', 'al_business_intentos', 'al_business_sesiones'] loop
        execute format('create trigger %I before update on public.%I for each row execute procedure public.set_updated_audit()', t || '_set_updated', t);
        execute format('alter table public.%I enable row level security', t);
        execute format('grant all on public.%I to authenticated', t);
        execute format('create policy leer on public.%I for select to authenticated using (public.perm_ve(''al_business'') or (public.perm_alcance(''al_business'') = ''propio'' and public.es_mi_alumno(alumno_id)))', t);
        execute format('create policy insertar on public.%I for insert to authenticated with check (public.perm_edita_todo(''al_business'') or (public.perm_edita(''al_business'') and public.perm_alcance(''al_business'') = ''propio'' and public.es_mi_alumno(alumno_id)))', t);
        execute format('create policy modificar on public.%I for update to authenticated using (public.perm_edita_todo(''al_business'') or (public.perm_edita(''al_business'') and public.perm_alcance(''al_business'') = ''propio'' and public.es_mi_alumno(alumno_id))) with check (public.perm_edita_todo(''al_business'') or (public.perm_edita(''al_business'') and public.perm_alcance(''al_business'') = ''propio'' and public.es_mi_alumno(alumno_id)))', t);
        execute format('create policy borrar on public.%I for delete to authenticated using (public.perm_edita_todo(''al_business''))', t);
        execute format('create policy centro on public.%I as restrictive for all to authenticated using ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id)) with check ((select public.mi_centro()) is null or public.alumno_centro_ok(alumno_id))', t);
    end loop;
end $$;

alter table public.al_business_pruebas enable row level security;
grant select on public.al_business_pruebas to authenticated;
create policy leer on public.al_business_pruebas for select to authenticated using (public.perm_alcance('al_business') is not null);

-- hojas de firma en «alumnos-material»: quien tenga Business puede leerlas y subirlas
create policy "alumnos-material business lee" on storage.objects for select to authenticated using (bucket_id = 'alumnos-material' and public.al_archivo_ok(name, 'al_business', false));
create policy "alumnos-material business sube" on storage.objects for insert to authenticated with check (bucket_id = 'alumnos-material' and public.al_archivo_ok(name, 'al_business', true));

alter publication supabase_realtime add table public.al_business, public.al_business_sesiones;

insert into public.rol_permisos (rol, permiso, alcance, editar) values
    ('direccion', 'al_business', 'todo', true), ('coordinacion', 'al_business', 'todo', true), ('profesora', 'al_business', 'propio', true)
on conflict (rol, permiso) do nothing;
