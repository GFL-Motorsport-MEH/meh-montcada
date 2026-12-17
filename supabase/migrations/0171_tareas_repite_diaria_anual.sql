-- 0171: tareas periódicas diaria y anual, y fecha de fin opcional (Agenda, 17-dic-2026)
alter table public.ac_tareas drop constraint if exists ac_tareas_repite_check;
alter table public.ac_tareas add constraint ac_tareas_repite_check check (repite in ('diaria', 'semanal', 'mensual', 'anual'));
alter table public.ac_tareas add column if not exists repite_hasta date;
