-- Pack del welcome pack de cada taller (Edición 1: hoja «WP_Kids_Organización.xlsx», 22-dic-2026).
-- pack_nombre: nombre del pack; pack_fotos: rutas en el bucket público «talleres»; sin_pack: el taller no lleva pack (la «X» del Excel).
alter table public.ac_taller_fichas add column if not exists pack_nombre text;
alter table public.ac_taller_fichas add column if not exists pack_fotos jsonb not null default '[]'::jsonb;
alter table public.ac_taller_fichas add column if not exists sin_pack boolean not null default false;
