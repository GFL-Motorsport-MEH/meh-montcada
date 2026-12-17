-- 0178 (18-dic-2026): reuniones con apartados.
--  · ac_reunion_plantilla: es_apartado = encabezado de un apartado (p. ej. TALLERES); padre_id = punto fijo dentro de un apartado.
--    Los 6 de Profesoras pasan a ser apartados. Dentro de cada apartado van los «puntos a tratar» (temas), que se pueden hacer fijos.
--  · ac_reunion_temas.apartado_id: apartado al que pertenece un punto a tratar.
--  · ac_reunion_temas.asignados: varias personas por punto (asignado_a = la primera).
alter table public.ac_reunion_plantilla add column if not exists es_apartado boolean not null default false;
alter table public.ac_reunion_plantilla add column if not exists padre_id uuid references public.ac_reunion_plantilla(id) on delete cascade;
update public.ac_reunion_plantilla set es_apartado = true
  where tipo = 'profesoras' and padre_id is null and texto in ('TALLERES', 'PROBLEMAS', 'EXTRAESCOLARES', 'TEENS/ADULTS', 'ALUMNOS POSITIVOS', 'IDEAS/SUGERENCIAS');
alter table public.ac_reunion_temas add column if not exists apartado_id uuid references public.ac_reunion_plantilla(id) on delete set null;
alter table public.ac_reunion_temas add column if not exists asignados uuid[] not null default '{}';
update public.ac_reunion_temas set asignados = array[asignado_a] where asignado_a is not null and cardinality(asignados) = 0;
