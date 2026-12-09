-- Pagos de recogidas como en el Excel (hoja RECOGIDAS): una casilla por alumno y mes (septiembre-junio), cada pago 10 € en efectivo.
-- Cada pago pasa a tener su mes; solo puede haber un pago por recogida y mes.
alter table public.ac_recogidas_pagos add column if not exists mes text;
update public.ac_recogidas_pagos set mes = (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from fecha)::int] where mes is null;
alter table public.ac_recogidas_pagos alter column mes set not null;
alter table public.ac_recogidas_pagos add constraint ac_recogidas_pagos_mes_chk check (mes in ('enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'));
create unique index if not exists ac_recogidas_pagos_unico_mes on public.ac_recogidas_pagos (recogida_id, mes);
