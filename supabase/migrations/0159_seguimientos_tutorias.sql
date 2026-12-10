-- 0159: quien gestiona Tutorías también puede ver y crear el «Seguimiento general» del alumno (donde cae la anotación de la tutoría hecha),
-- igual que antes podía crear anotaciones de tipo tutoría.
drop policy if exists "leer" on public.ac_seguimientos;
drop policy if exists "insertar" on public.ac_seguimientos;
drop policy if exists "modificar" on public.ac_seguimientos;
create policy "leer" on public.ac_seguimientos for select to authenticated using (
    (select public.perm_ve_alguno(variadic array['ac_seguimiento', 'ac_alumnos', 'ac_tutorias']))
    or ((select public.perm_propio_alguno(variadic array['ac_seguimiento', 'ac_tutorias'])) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())));
create policy "insertar" on public.ac_seguimientos for insert to authenticated with check (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos')) or (select public.perm_edita_todo('ac_tutorias'))
    or (((select public.perm_edita('ac_seguimiento')) or (select public.perm_edita('ac_tutorias'))) and public.es_mi_alumno(alumno_id)));
create policy "modificar" on public.ac_seguimientos for update to authenticated using (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos')) or (select public.perm_edita_todo('ac_tutorias'))
    or (((select public.perm_edita('ac_seguimiento')) or (select public.perm_edita('ac_tutorias'))) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())))
  with check (
    (select public.perm_edita_todo('ac_seguimiento')) or (select public.perm_edita_todo('ac_alumnos')) or (select public.perm_edita_todo('ac_tutorias'))
    or (((select public.perm_edita('ac_seguimiento')) or (select public.perm_edita('ac_tutorias'))) and (public.es_mi_alumno(alumno_id) or created_by = auth.uid() or responsable_id = auth.uid())));
