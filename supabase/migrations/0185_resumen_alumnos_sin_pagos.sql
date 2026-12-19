-- 0185: el resumen de Alumnos (matriculados, matrículas del curso, bajas, cuadre) salía a 0 para quien no ve Pagos/Remesas ni Bajas
-- (p. ej. Coordinación): ac_inscripciones lleva cuotas y descuentos y solo la leen Pagos/Remesas; ac_bajas, Bajas/Resumen.
-- Estas dos funciones dan solo lo necesario para contar (qué alumnos están matriculados en el curso y las fechas de baja),
-- sin importes ni motivos, a quien puede ver Alumnos. El filtro de centro se sigue aplicando (alumno_centro_ok).
create or replace function public.ac_matriculas_curso(p_curso uuid)
returns table (alumno_id uuid) language sql stable security definer set search_path = public as $$
  select i.alumno_id from public.ac_inscripciones i
   where i.curso_id = p_curso and public.perm_ve('ac_alumnos')
     and (public.mi_centro() is null or public.alumno_centro_ok(i.alumno_id))
$$;
create or replace function public.ac_bajas_fechas()
returns table (alumno_id uuid, fecha_baja date) language sql stable security definer set search_path = public as $$
  select b.alumno_id, b.fecha_baja from public.ac_bajas b
   where public.perm_ve('ac_alumnos') and (public.mi_centro() is null or public.alumno_centro_ok(b.alumno_id))
$$;
grant execute on function public.ac_matriculas_curso(uuid) to authenticated;
grant execute on function public.ac_bajas_fechas() to authenticated;
