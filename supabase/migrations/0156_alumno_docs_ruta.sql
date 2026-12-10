-- 0156: un mismo archivo (p. ej. la ficha de dos hermanos) puede estar relacionado con varios alumnos: la ruta ya no es única por sí sola.
drop index if exists public.ac_alumno_docs_ruta_uq;
create unique index if not exists ac_alumno_docs_ruta_alumno_uq on public.ac_alumno_docs (ruta, coalesce(alumno_id, '00000000-0000-0000-0000-000000000000'::uuid));
