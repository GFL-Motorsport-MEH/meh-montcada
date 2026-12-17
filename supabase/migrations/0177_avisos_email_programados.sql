-- 0177: avisos por email programados. Cada hora de lunes a viernes, pg_cron llama a la función «avisos-email»,
-- que envía el resumen a quien tenga esa hora (Madrid) en Configuración › Avisos por email.
-- La llamada lleva un secreto aleatorio guardado en Vault; la función lo comprueba con avisos_comprobar_secreto (solo service_role).
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'avisos_secreto') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'avisos_secreto', 'Secreto de la llamada programada a avisos-email');
  end if;
end $$;

create or replace function public.avisos_comprobar_secreto(p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'avisos_secreto' and decrypted_secret = p);
$$;
revoke all on function public.avisos_comprobar_secreto(text) from public, anon, authenticated;
grant execute on function public.avisos_comprobar_secreto(text) to service_role;

-- quien activa su resumen por primera vez: formaciones/eventos y tutorías/reuniones activados
alter table public.avisos_config alter column tipos set default '{"formaciones":true,"citas":true}'::jsonb;

select cron.unschedule('avisos-email-cada-hora') where exists (select 1 from cron.job where jobname = 'avisos-email-cada-hora');
select cron.schedule('avisos-email-cada-hora', '0 * * * 1-5', $cron$
  select net.http_post(
    url := 'https://dpnacxuavulpyyaobuev.supabase.co/functions/v1/avisos-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-avisos-secreto', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_secreto')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cron$);
