-- Columnas propias de las respuestas (no salen en el formulario público): notas, importe, método de pago, casillas «Pagado»,
-- «Confirmado»… La definición va en el formulario (columnas) y los valores en cada respuesta (extra).
alter table public.ac_formularios add column if not exists columnas jsonb not null default '[]'::jsonb;
alter table public.ac_formulario_respuestas add column if not exists extra jsonb not null default '{}'::jsonb;
