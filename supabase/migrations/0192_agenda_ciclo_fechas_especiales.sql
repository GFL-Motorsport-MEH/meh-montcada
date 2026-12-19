-- 0192 (19-dic-2026): Agenda: nueva lista de curso «Fechas especiales» (ciclo = 'especiales'), junto a Inicio de curso, Prematrículas y Final de curso.
alter table public.ac_tareas drop constraint if exists ac_tareas_ciclo_check;
alter table public.ac_tareas add constraint ac_tareas_ciclo_check check (ciclo is null or ciclo in ('inicio', 'prematriculas', 'final', 'especiales'));
