-- 0153: «Cambios del mes» de Remesas: marcar cada cambio como hecho con un clic, guardando quién y cuándo.
alter table public.ac_remesa_cambios
    add column if not exists hecho_at timestamptz,
    add column if not exists hecho_por uuid references public.profiles(id),
    add column if not exists hecho_por_nombre text;
