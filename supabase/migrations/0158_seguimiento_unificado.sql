-- 0158: «Anotaciones de alumnos» y «Seguimientos» pasan a ser una sola cosa («Seguimiento de alumnos»).
-- Las anotaciones sueltas que ya existían se agrupan, por alumno, en un seguimiento «Seguimiento general» (sin periodicidad).
insert into public.ac_seguimientos (alumno_id, titulo, estado, created_at, created_by)
select a.alumno_id, 'Seguimiento general', 'abierto', min(a.created_at), (array_agg(a.created_by order by a.created_at))[1]
from public.ac_anotaciones a
where a.seguimiento_id is null
  and not exists (select 1 from public.ac_seguimientos s where s.alumno_id = a.alumno_id and s.titulo = 'Seguimiento general')
group by a.alumno_id;

update public.ac_anotaciones a
set seguimiento_id = s.id
from public.ac_seguimientos s
where a.seguimiento_id is null and s.alumno_id = a.alumno_id and s.titulo = 'Seguimiento general';
