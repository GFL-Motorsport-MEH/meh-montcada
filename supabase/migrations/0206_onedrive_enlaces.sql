-- Carpetas de OneDrive que usa la app, enlazadas por su IDENTIFICADOR (no cambia aunque la carpeta se renombre o se mueva).
-- Cada fila es un «hueco»: lo que la app necesita (facturas, programaciones, fichas…) y la carpeta que lo cubre.
--   uso = 'en_uso': la app ya lo usa hoy. Sin carpeta enlazada, la función busca ruta_defecto y, si la encuentra, la enlaza sola.
--   uso = 'futuro': hueco preparado para un módulo que aún no lee OneDrive; se puede dejar sin enlazar o enlazar ya, y la app no lo usa.
-- Solo administradores (Configuración › OneDrive › Carpetas). La función «onedrive» lo lee con la clave de servicio.
create table if not exists public.od_enlaces (
    clave text primary key check (clave ~ '^[a-z0-9][a-z0-9_.\-]{1,60}$'),
    modulo text not null,
    titulo text not null,
    descripcion text,
    uso text not null default 'futuro' check (uso in ('en_uso', 'futuro')),
    ruta_defecto text,          -- ruta desde la raíz del OneDrive, solo para encontrarla la primera vez
    item_id text,               -- carpeta enlazada
    ruta text,                  -- dónde estaba la última vez que se comprobó
    estado text check (estado in ('ok', 'no_encontrada')),
    comprobado timestamptz,
    orden int not null default 100,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
alter table public.od_enlaces enable row level security;
drop policy if exists "admin gestiona enlaces onedrive" on public.od_enlaces;
create policy "admin gestiona enlaces onedrive" on public.od_enlaces for all to authenticated using (public.es_admin()) with check (public.es_admin());

insert into public.od_enlaces (clave, modulo, titulo, descripcion, uso, ruta_defecto, orden) values
  ('gestoria.facturas', 'Facturación', 'Facturas & Nóminas', 'Facturas de gastos y nóminas por trimestre (escáner, gastos, envío a la gestoría).', 'en_uso', 'MEH/0. Gestoria/Facturas & Nominas', 10),
  ('academia.programaciones', 'Academia', 'Programaciones & recursos', 'Pestaña Programaciones: lo que ven, bajan y suben las profesoras.', 'en_uso', 'MEH/1. Gestion Academica/1. Programaciones & recursos', 20),
  ('academia.fichas.montcada', 'Academia', 'Fichas de inscripción · Montcada', 'Alumnos › Fichas de inscripción (una subcarpeta por curso, AAAA-AA).', 'en_uso', 'MEH/1. Gestion Academica/0. MEH Montcada/Fichas de inscripcion', 30),
  ('web.subidas', 'General', 'Archivos subidos desde la web', 'Lo que se sube desde la app (portal del trabajador, documentos de alumnos…), en subcarpetas por área.', 'en_uso', 'MEH Web', 40),
  ('academia.fichas.alcantarilla', 'Academia', 'Fichas de inscripción · Alcantarilla', 'Para cuando Alcantarilla tenga alumnos.', 'futuro', null, 110),
  ('academia.autorizaciones.montcada', 'Academia', 'Autorizaciones · Montcada', 'Autorizaciones para salir solos, recogidas, fotos…', 'futuro', 'MEH/1. Gestion Academica/0. MEH Montcada/Autorizaciones', 120),
  ('academia.informes.montcada', 'Academia', 'Informes académicos · Montcada', 'Informes de alumnos (Business, progreso…).', 'futuro', 'MEH/1. Gestion Academica/0. MEH Montcada/Informes Academicos', 130),
  ('academia.protocolos', 'Academia', 'Protocolos', 'Protocolos de la academia.', 'futuro', 'MEH/1. Gestion Academica/6. Protocolos', 140),
  ('academia.level_test', 'Academia', 'Level test', 'Pruebas de nivel.', 'futuro', 'MEH/1. Gestion Academica/5. Level test', 150),
  ('academia.talleres', 'Academia', 'Talleres (fotos y materiales)', 'Fotos de los talleres y de los packs.', 'futuro', 'MEH/1. Gestion Academica/1. Programaciones & recursos/Talleres', 160),
  ('academia.formacion', 'Teachers', 'Formación para Teachers', 'Material de formación de las profesoras.', 'futuro', 'MEH/1. Gestion Academica/4. Formacion para Teachers', 170),
  ('teachers.documentos', 'Teachers', 'Trabajadores (contratos, nóminas, documentos)', 'Una carpeta por persona: Contratos, Nominas, Documentos personales.', 'futuro', 'MEH/0. Gestoria/1. Trabajadores', 180),
  ('gestoria.banco', 'Facturación', 'Banco y financiación', 'Extractos, N43 y PDF del banco.', 'futuro', 'MEH/0. Gestoria/Banco y Financiacion', 190),
  ('gestoria.modelos', 'Facturación', 'Modelos de Hacienda y SS', 'Modelos trimestrales y Seguridad Social.', 'futuro', 'MEH/0. Gestoria/Modelos Hacienda y SS', 200),
  ('marketing.logos', 'Marketing', 'Logos y firmas', 'Logos para informes y documentos de la app.', 'futuro', 'MEH/4. Marketing/26-27/2. Logos y firmas digitales', 210),
  ('marketing.merchandising', 'Marketing', 'Merchandising', 'Fotos del catálogo de merchandising (Stocks).', 'futuro', 'MEH/4. Marketing/26-27/5. Merchandising', 220)
on conflict (clave) do nothing;
