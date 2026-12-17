-- 0175: cambios en vivo (Supabase Realtime). Las tablas de trabajo se añaden a la publicación supabase_realtime para que la app
-- vea al poco lo que guardan otras personas y repinte la pantalla sin moverse. Realtime respeta las políticas RLS: a cada
-- persona solo le llegan las filas que ya puede leer. Fuera: datos privados (*_priv), tokens/ajustes de OneDrive, auditoría y
-- registros, copias (bk_*), tablas temporales (tmp_*, imp_*), preferencias personales y los borradores de horario (jsonb grande).
do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
      and c.relname !~ '(_priv$|^bk_|^tmp_|^imp_|^onedrive_|^auditoria$|^avisos_log$|^importaciones$|^ui_preferencias$|^ac_horario_borradores$)'
      and not exists (select 1 from pg_publication_tables p where p.pubname = 'supabase_realtime' and p.schemaname = 'public' and p.tablename = c.relname)
  loop
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
