-- Seguimiento: contactos archivados (se ocultan de la lista; se pueden restaurar o borrar más adelante)
alter table public.ac_contactos add column if not exists archivado boolean not null default false;
alter table public.ac_contactos add column if not exists archivado_en timestamptz;
create index if not exists ac_contactos_archivado_idx on public.ac_contactos (archivado);
