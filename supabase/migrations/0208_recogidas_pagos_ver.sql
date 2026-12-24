-- Recogidas: quien tiene «Autorizaciones» (ac_recogidas) ya podía apuntar pagos (0207), pero no verlos: la lectura pedía
-- ver Contabilidad (usuario_activo() = perm_ve('fact')). Ahora ve los pagos también quien ve Autorizaciones.
drop policy if exists leer on public.ac_recogidas_pagos;
create policy leer on public.ac_recogidas_pagos for select
  using ((select public.usuario_activo()) or (select public.perm_ve('ac_recogidas')));
