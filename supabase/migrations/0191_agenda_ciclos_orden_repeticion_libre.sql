-- 0191 (19-dic-2026): Agenda.
--  · orden: orden manual de las Tareas generales (se arrastran y sueltan).
--  · ciclo: listas que se repiten cada curso: 'inicio' (inicio de curso), 'prematriculas', 'final' (final de curso).
--  · categoria: categoría libre de una tarea (además del área).
--  · Repetición personalizable: repite_cada (cada N días/semanas/meses/años) y repite = 'fechas' con repite_fechas (fechas a mano).
alter table public.ac_tareas add column if not exists orden numeric;
alter table public.ac_tareas add column if not exists ciclo text;
alter table public.ac_tareas add column if not exists categoria text;
alter table public.ac_tareas add column if not exists repite_cada smallint not null default 1;
alter table public.ac_tareas add column if not exists repite_fechas date[] not null default '{}';
alter table public.ac_tareas drop constraint if exists ac_tareas_ciclo_check;
alter table public.ac_tareas add constraint ac_tareas_ciclo_check check (ciclo is null or ciclo in ('inicio', 'prematriculas', 'final'));
alter table public.ac_tareas drop constraint if exists ac_tareas_repite_cada_check;
alter table public.ac_tareas add constraint ac_tareas_repite_cada_check check (repite_cada between 1 and 365);
alter table public.ac_tareas drop constraint if exists ac_tareas_repite_check;
alter table public.ac_tareas add constraint ac_tareas_repite_check check (repite in ('diaria', 'semanal', 'mensual', 'anual', 'fechas'));
