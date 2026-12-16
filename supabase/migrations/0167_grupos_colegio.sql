-- 0167: colegio de las extraescolares (en Montcada: Mas Rampinyo, Elvira Cuyàs y FEDAC). Las extraescolares se dan fuera del centro
-- y cada hora cuenta como 1,5 h para la profesora (desplazamiento).
alter table public.ac_grupos add column if not exists colegio text;
