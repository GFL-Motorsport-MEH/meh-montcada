-- 0198: sello y firma de dirección en un bucket privado (nunca en el repositorio). Solo quien gestiona Business de todos los alumnos.
insert into storage.buckets (id, name, public) values ('academia-firmas', 'academia-firmas', false) on conflict (id) do nothing;
create policy "firmas lee" on storage.objects for select to authenticated using (bucket_id = 'academia-firmas' and public.perm_edita_todo('al_business'));
create policy "firmas sube" on storage.objects for insert to authenticated with check (bucket_id = 'academia-firmas' and public.perm_edita_todo('al_business'));
create policy "firmas cambia" on storage.objects for update to authenticated using (bucket_id = 'academia-firmas' and public.perm_edita_todo('al_business')) with check (bucket_id = 'academia-firmas' and public.perm_edita_todo('al_business'));
