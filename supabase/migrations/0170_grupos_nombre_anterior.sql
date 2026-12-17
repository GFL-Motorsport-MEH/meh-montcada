-- 0170: los grupos pasan a llamarse «MODALIDAD · DÍAS · HORA · NIVEL» (p. ej. «KIDS · L-X · 17:00 · L1»).
-- Se guarda el nombre que tenían (KIDS 1, TEENS 5 · A2…) para poder buscarlos y para casar importaciones del Excel antiguo.
alter table public.ac_grupos add column if not exists nombre_anterior text;
