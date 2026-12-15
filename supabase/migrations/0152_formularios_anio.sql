-- Año (edición) del formulario: un mismo formulario base (p. ej. Christmas Camp) se repite cada año; cada edición es un
-- formulario único, clasificado por familia + año para filtrar y sacar estadísticas comparando años.
alter table public.ac_formularios add column if not exists anio smallint check (anio is null or anio between 2000 and 2100);
