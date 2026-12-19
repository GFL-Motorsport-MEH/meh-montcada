-- Programaciones y recursos (19-dic-2026): los archivos viven en OneDrive
-- («MEH/1. Gestion Academica/1. Programaciones & recursos»); la app solo los lista, los descarga y sube nuevos.
-- Aquí se apunta quién sube cada archivo desde la app (lo escribe la función «onedrive» con la clave de servicio).
create table if not exists public.ac_prog_subidas (
  id uuid primary key default gen_random_uuid(),
  od_id text not null,            -- identificador del archivo en OneDrive
  nombre text not null,           -- nombre con el que quedó en OneDrive
  carpeta text not null default '', -- ruta de la carpeta dentro de «1. Programaciones & recursos» ('' = raíz)
  tamano bigint,
  subido_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ac_prog_subidas_fecha on public.ac_prog_subidas (created_at desc);
create index if not exists ac_prog_subidas_carpeta on public.ac_prog_subidas (carpeta);
alter table public.ac_prog_subidas enable row level security;
drop policy if exists ac_prog_subidas_ver on public.ac_prog_subidas;
create policy ac_prog_subidas_ver on public.ac_prog_subidas for select to authenticated
  using ((select public.perm_ve('ac_programaciones')));
-- sin políticas de escritura: solo la función del servidor apunta las subidas
alter table public.ac_prog_subidas add column if not exists carpeta_od text; -- identificador de la carpeta en OneDrive (para abrirla desde «Subido recientemente»)
