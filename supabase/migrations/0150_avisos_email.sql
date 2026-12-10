-- 0150: base de los avisos por email. Solo estructura: configuración por usuario y registro de envíos.
-- Los avisos los calculará y enviará una función programada (pendiente); aquí no se envía nada.
create table if not exists public.avisos_config (
    user_id uuid primary key references public.profiles(id) on delete cascade,
    email text,
    resumen_diario boolean not null default true,
    hora_resumen smallint not null default 8 check (hora_resumen between 0 and 23),
    solo_laborables boolean not null default true,
    recordatorios_citas boolean not null default true,
    tipos jsonb not null default '{"remesa":true,"conciliacion":true,"gestoria":true,"tareas":true,"alumnos":true}'::jsonb,
    updated_at timestamptz not null default now()
);
create table if not exists public.avisos_log (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.profiles(id) on delete set null,
    tipo text not null,            -- 'resumen' | 'cita'
    clave text,                    -- evita repetir (p. ej. cita + fecha)
    enviado_el timestamptz not null default now(),
    ok boolean not null default true,
    detalle text
);
create unique index if not exists avisos_log_clave_uq on public.avisos_log (user_id, tipo, clave) where clave is not null;
alter table public.avisos_config enable row level security;
alter table public.avisos_log enable row level security;
create policy avisos_config_propio on public.avisos_config for all to authenticated
    using (user_id = (select auth.uid()) or (select public.es_admin())) with check (user_id = (select auth.uid()) or (select public.es_admin()));
create policy avisos_log_ver on public.avisos_log for select to authenticated
    using (user_id = (select auth.uid()) or (select public.es_admin()));
