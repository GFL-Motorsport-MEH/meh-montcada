-- Documentos base (plantillas en blanco para imprimir): autorización de recogida, salida de menores, salidas del centro, imágenes…
-- Se ven en Autorizaciones › «📄 Documentos base». ruta: 'od:<id>' (archivo de OneDrive, carpeta «1. Gestion Academica») o ruta de Storage (bucket recogidas-docs, carpeta plantillas/).
-- ambito: recogidas | extraescolares | salidas | general (general sale en todas las pestañas). Para las que haya en el futuro basta con subirlas desde la app.
create table if not exists public.ac_plantillas (
  id uuid primary key default gen_random_uuid(),
  ambito text not null default 'general' check (ambito in ('recogidas', 'extraescolares', 'salidas', 'general')),
  titulo text not null,
  ruta text not null,
  nombre_archivo text,
  orden int not null default 0,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.ac_plantillas enable row level security;
drop policy if exists leer on public.ac_plantillas;
create policy leer on public.ac_plantillas for select to authenticated using (public.perm_ve('ac_recogidas'));
drop policy if exists escribir on public.ac_plantillas;
create policy escribir on public.ac_plantillas for all to authenticated using (public.perm_edita_todo('ac_recogidas')) with check (public.perm_edita_todo('ac_recogidas'));

-- documentos base que ya están en OneDrive (MEH/1. Gestion Academica/0. MEH Montcada/Autorizaciones), solo los PDF
insert into public.ac_plantillas (ambito, titulo, ruta, nombre_archivo, orden)
select * from (values
  ('recogidas', 'Autorización de recogida (Mas Rampinyo)', 'od:ADA5CED378932B01!s3f164d6507204f41be05a4e1f82aa7a4', 'AUTORIZACIÓN RECOGIDA MAS RAMPINYO.pdf', 1),
  ('extraescolares', 'Autorización de recogida (Mas Rampinyo)', 'od:ADA5CED378932B01!s3f164d6507204f41be05a4e1f82aa7a4', 'AUTORIZACIÓN RECOGIDA MAS RAMPINYO.pdf', 1),
  ('salidas', 'Autorización de salida de menores sin acompañamiento', 'od:ADA5CED378932B01!sf0a0ac15a5104a0d93ebe02dfbfcbd2e', 'AUTORIZACIÓN SALIDA DE MENORES DE LA ACADEMIA SIN ACOMPAÑAMIENTO.pdf', 1),
  ('general', 'Autorización de salidas del centro', 'od:ADA5CED378932B01!s0c964305bc2344c4bbaf7e9478b6bc66', 'AUTORIZACION SALIDAS DEL CENTRO.pdf', 10),
  ('general', 'Autorización de publicación de imágenes (días especiales)', 'od:ADA5CED378932B01!s5d8dd51778ca4b5ab0fb352e59ae0394', 'autorización publicaciones de imágenes dias especiales.pdf', 11)
) v(ambito, titulo, ruta, nombre_archivo, orden)
where not exists (select 1 from public.ac_plantillas);
