-- 0154: cada cambio de «Cambios del mes» (Remesas) crea su tarea en Tareas (área «Domiciliaciones y pagos»); aquí se guarda el enlace.
alter table public.ac_remesa_cambios add column if not exists tarea_id uuid references public.ac_tareas(id) on delete set null;
create index if not exists ac_remesa_cambios_tarea_idx on public.ac_remesa_cambios (tarea_id);
