-- 0179 (18-dic-2026): Remesas deja de crear una tarea por cada cambio del mes (Gustavo, opción B).
--  · Tareas periódicas que se saltan meses: ac_tareas.repite_sin_meses (1-12).
--  · Una sola tarea para María Gómez: «Revisar Cambios del mes en Remesas», el 20 de cada mes salvo julio y agosto
--    (origen 'remesa_revision': la Agenda enseña una vista previa de los cambios pendientes).
--  · Se quitan las tareas pendientes creadas una a una desde Cambios del mes (los cambios siguen en Remesas; tarea_id queda vacío).
alter table public.ac_tareas add column if not exists repite_sin_meses smallint[] not null default '{}';
delete from public.ac_tareas where origen like 'remesa_cambio:%' and estado <> 'hecha';
insert into public.ac_tareas (titulo, notas, area, vence, repite, repite_sin_meses, asignados, asignado_a, origen, centro_id)
select 'Revisar Cambios del mes en Remesas', 'Antes de preparar la remesa: revisar y marcar como hechos los cambios (bajas, IBAN, cuotas…) en Remesas › Cambios del mes.',
       'pagos', date '2026-12-20', 'mensual', '{7,8}', array[p.id], p.id, 'remesa_revision', (select id from public.centros where principal limit 1)
from public.profiles p where p.siglas = 'MG'
  and not exists (select 1 from public.ac_tareas where origen = 'remesa_revision' and estado <> 'hecha');
