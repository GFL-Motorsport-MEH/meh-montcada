-- Registro de cambios de la app (Tareas › Mejoras software › «Registro de cambios»): qué se ha cambiado y cuándo.
-- Lo añade Claude cuando el usuario lo pide, o el equipo a mano. Mismo permiso que Mejoras software (ac_tareas).
create table if not exists public.ac_cambios_software (
    id uuid primary key default gen_random_uuid(),
    fecha date not null default current_date,
    modulo text not null check (modulo in ('facturacion', 'academia', 'trabajadores')),
    pestana text,
    texto text not null check (length(btrim(texto)) > 0),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists ac_cambios_software_fecha_idx on public.ac_cambios_software (fecha desc, created_at);

alter table public.ac_cambios_software enable row level security;
create policy "leer" on public.ac_cambios_software for select using (public.perm_ve('ac_tareas'));
create policy "insertar" on public.ac_cambios_software for insert with check (public.perm_edita_todo('ac_tareas'));
create policy "modificar" on public.ac_cambios_software for update using (public.perm_edita_todo('ac_tareas')) with check (public.perm_edita_todo('ac_tareas'));
create policy "borrar" on public.ac_cambios_software for delete using (public.perm_edita_todo('ac_tareas'));
grant select, insert, update, delete on public.ac_cambios_software to authenticated;
create trigger ac_cambios_software_set_updated before update on public.ac_cambios_software for each row execute procedure public.set_updated_audit();

-- Cambios del 27-dic-2026 (Autorizaciones: recogidas, salidas de menores, documentos base)
insert into public.ac_cambios_software (fecha, modulo, pestana, texto, created_at, created_by)
select '2026-12-27', 'academia', x.pestana, x.texto, '2026-12-27 12:00+01'::timestamptz + make_interval(mins => x.n), null
from (values
  (1, 'Recogidas', 'Salida menores: se puede subir y cambiar el documento firmado, igual que en Recogidas.'),
  (2, 'Recogidas', 'Salida menores: botones para imprimir el listado y todos los documentos juntos.'),
  (3, 'Recogidas', 'Botón «🔄 Refrescar carpeta» en Salida menores y Extraescolares para buscar archivos nuevos en OneDrive.'),
  (4, 'Recogidas', 'Agenda: al imprimir ya no se cortan los días entre dos páginas.'),
  (5, 'Recogidas', 'Imprimir autorización y DNI juntos de un alumno, o de todos a la vez.'),
  (6, 'Recogidas', 'Tabla de Recogidas: los documentos caben en una línea; cambiar un documento se hace dentro de la ficha.'),
  (7, 'Recogidas', 'Las fichas de Recogidas y Salidas abren la ficha general del alumno («👤 Ver ficha del alumno»).'),
  (8, 'Alumnos', 'Ficha del alumno: sección «Recogidas y salidas» para ver, apuntar o quitar al alumno.'),
  (9, 'Recogidas', 'Documentos base: autorizaciones para imprimir en blanco o ya rellenas con los datos del alumno y del centro.'),
  (10, 'Recogidas', 'Documentos base: textos reales de la salida de menores y de la recogida Mas Rampinyo, con los datos de Montcada.'),
  (11, 'Recogidas', 'OneDrive: una carpeta por alumno («ID - Nombre - Level X») en Recogidas y Salida menores; DNI renombrados.'),
  (12, 'Recogidas', 'Alcantarilla ya no muestra los colegios ni las carpetas de Montcada: cada centro tiene las suyas.'),
  (13, 'Recogidas', 'Recogidas solo muestra la tarde y las extraescolares de Mas Rampinyo; Elvira y Fedac quedan solo en Extraescolares.'),
  (14, 'Recogidas', 'Al dar de alta en Recogidas o Salida menores se crea la carpeta del alumno en OneDrive.'),
  (15, 'Recogidas', 'Traspasar autorizaciones a otro curso, todas a la vez o una a una.'),
  (16, 'Tareas', 'Mejoras software: nuevo «Registro de cambios» con lo que se va cambiando en la app.')
) as x(n, pestana, texto)
where not exists (select 1 from public.ac_cambios_software where fecha = '2026-12-27');
