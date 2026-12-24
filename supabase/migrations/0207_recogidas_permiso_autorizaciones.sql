-- Recogidas: los pagos de recogida y los documentos (autorizaciones, DNI de autorizados) pedían el permiso de Facturación
-- (puede_editar() = editar «fact»), que solo tiene el administrador. La pantalla deja editar a quien tiene «Autorizaciones»
-- (ac_recogidas) con editar y alcance «todo» (Dirección y Coordinación), pero la base de datos lo rechazaba.
-- Ahora vale cualquiera de los dos: Facturación (como antes) o Autorizaciones con editar.

drop policy if exists insertar on public.ac_recogidas_pagos;
drop policy if exists modificar on public.ac_recogidas_pagos;
drop policy if exists borrar on public.ac_recogidas_pagos;
create policy insertar on public.ac_recogidas_pagos for insert
  with check (puede_editar() or (select perm_edita_todo('ac_recogidas')));
create policy modificar on public.ac_recogidas_pagos for update
  using (puede_editar() or (select perm_edita_todo('ac_recogidas')))
  with check (puede_editar() or (select perm_edita_todo('ac_recogidas')));
create policy borrar on public.ac_recogidas_pagos for delete
  using ((puede_editar() or (select perm_edita_todo('ac_recogidas'))) and traspasado_at is null);

drop policy if exists "subir recogidas-docs" on storage.objects;
drop policy if exists "leer recogidas-docs" on storage.objects;
drop policy if exists "actualizar recogidas-docs" on storage.objects;
drop policy if exists "borrar recogidas-docs" on storage.objects;
create policy "subir recogidas-docs" on storage.objects for insert
  with check (bucket_id = 'recogidas-docs' and (puede_editar() or perm_edita_todo('ac_recogidas')));
create policy "leer recogidas-docs" on storage.objects for select
  using (bucket_id = 'recogidas-docs' and (puede_editar() or perm_edita_todo('ac_recogidas')));
create policy "actualizar recogidas-docs" on storage.objects for update
  using (bucket_id = 'recogidas-docs' and (puede_editar() or perm_edita_todo('ac_recogidas')));
create policy "borrar recogidas-docs" on storage.objects for delete
  using (bucket_id = 'recogidas-docs' and (puede_editar() or perm_edita_todo('ac_recogidas')));
