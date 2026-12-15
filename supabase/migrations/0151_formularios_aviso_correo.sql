-- Aviso por correo de cada respuesta de un formulario: se marca en el editor y se indican los destinatarios.
-- Van en columnas propias (no en config) porque config se devuelve en la web pública y los correos no deben verse.
alter table public.ac_formularios add column if not exists aviso_correo boolean not null default false;
alter table public.ac_formularios add column if not exists aviso_a text;
