-- Cada formulario (edición) recuerda de qué plantilla sale: al abrir una plantilla se listan todas sus ediciones por fecha.
alter table public.ac_formularios add column if not exists plantilla_id uuid references public.ac_formularios(id) on delete set null;
create index if not exists ac_formularios_plantilla_idx on public.ac_formularios (plantilla_id);
