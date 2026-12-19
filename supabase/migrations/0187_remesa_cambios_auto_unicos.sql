-- 0187: quita los cambios automáticos repetidos (se quedan los más antiguos) y evita que vuelvan a crearse
-- cuando Remesas se abre a la vez en dos sitios.
delete from public.ac_remesa_cambios c using public.ac_remesa_cambios o
where c.auto and o.auto and c.curso_id is not distinct from o.curso_id and c.mes = o.mes and c.alumno_id is not distinct from o.alumno_id
  and c.cambio is not distinct from o.cambio and c.info is not distinct from o.info
  and (o.created_at, o.id::text) < (c.created_at, c.id::text) and c.hecho_at is null and c.tarea_id is null;
create unique index if not exists ac_remesa_cambios_auto_unico on public.ac_remesa_cambios (curso_id, mes, alumno_id, cambio, md5(coalesce(info, ''))) where auto;
