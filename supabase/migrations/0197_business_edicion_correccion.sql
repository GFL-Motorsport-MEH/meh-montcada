-- 0197: Business · editar las pruebas desde la app y corregir el examen (solo ADD / CREATE).
alter table public.al_business_intentos add column if not exists definicion jsonb;   -- copia de la prueba tal como la hizo el alumno
alter table public.al_business_intentos add column if not exists correccion text;    -- redacción corregida por el docente
alter table public.al_business_intentos add column if not exists propuesta jsonb;    -- nota propuesta por Claude para el writing
grant insert, update on public.al_business_pruebas to authenticated;
create policy insertar on public.al_business_pruebas for insert to authenticated with check (public.perm_edita_todo('al_business'));
create policy modificar on public.al_business_pruebas for update to authenticated using (public.perm_edita_todo('al_business')) with check (public.perm_edita_todo('al_business'));
