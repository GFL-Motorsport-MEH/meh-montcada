-- Revisión de privacidad (22-dic-2026): ac_recogidas_sync_mes recalcula cuotas y no comprobaba permisos.
-- Solo la usa el disparador de ac_recogidas_pagos (que corre como propietario), así que nadie más necesita llamarla.
revoke execute on function public.ac_recogidas_sync_mes(uuid, text) from public, anon, authenticated;
