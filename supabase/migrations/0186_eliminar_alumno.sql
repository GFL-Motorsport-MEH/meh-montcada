-- 0186: eliminar un alumno del todo (alumnos de prueba como «Paco Pepe»): solo administración.
-- p_ver = true solo cuenta lo que se borraría (para enseñarlo antes de confirmar). Al borrar, se va el alumno con su historial de nivel
-- y todo lo que cuelga de él con borrado en cascada (matrículas, grupos, cuotas, bajas, domiciliaciones, recogidas, tutorías, notas…);
-- lo que solo lo nombra (respuestas de formularios, préstamos, movimientos de merchandising, impagos, líneas de remesas ya enviadas…) se queda sin alumno.
create or replace function public.ac_eliminar_alumno(p_alumno uuid, p_ver boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; v_nombre text;
begin
  if not public.es_admin() then raise exception 'Solo administración puede eliminar alumnos.'; end if;
  select trim(coalesce(nombre, '') || ' ' || coalesce(apellidos, '')) into v_nombre from public.ac_alumnos where id = p_alumno;
  if v_nombre is null then raise exception 'Ese alumno no existe.'; end if;
  r := jsonb_build_object('alumno', v_nombre,
    'matriculas', (select count(*) from public.ac_inscripciones where alumno_id = p_alumno),
    'grupos', (select count(*) from public.ac_alumno_grupo where alumno_id = p_alumno),
    'cuotas', (select count(*) from public.ac_cuotas where alumno_id = p_alumno),
    'cuotas_pagadas', (select count(*) from public.ac_cuotas where alumno_id = p_alumno and estado = 'pagado'),
    'bajas', (select count(*) from public.ac_bajas where alumno_id = p_alumno),
    'domiciliaciones', (select count(*) from public.ac_domiciliaciones where alumno_id = p_alumno),
    'tutorias', (select count(*) from public.ac_tutorias where alumno_id = p_alumno),
    'remesas_enviadas', (select count(*) from public.ac_remesa_envio_lineas where alumno_id = p_alumno));
  if p_ver then return r; end if;
  delete from public.ac_nivel_historial where alumno_id = p_alumno;
  delete from public.ac_alumnos where id = p_alumno;
  return r || jsonb_build_object('eliminado', true);
end $$;
grant execute on function public.ac_eliminar_alumno(uuid, boolean) to authenticated;
