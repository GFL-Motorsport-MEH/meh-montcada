-- El total mensual de Recogidas (pagos de 10 € marcados en Recogidas → Pagos) se escribe solo en la fila 0.7 «Recogidas» de Pagos,
-- y de ahí pasa a Ingresos (Resumen de Pagos) como el resto de filas 0.x. Importe del mes = suma de los pagos marcados; pagado si es > 0.
create or replace function public.ac_recogidas_sync_mes(p_curso uuid, p_mes text) returns void
language plpgsql security definer set search_path = public as $$
declare v_alumno uuid; v_total numeric; v_n int;
begin
    select id into v_alumno from ac_alumnos where apellidos = 'Recogidas' and num = 0.7 limit 1;
    if v_alumno is null then return; end if;
    if not exists (select 1 from ac_inscripciones where alumno_id = v_alumno and curso_id = p_curso) then return; end if;
    select coalesce(sum(importe), 0) into v_total from ac_recogidas_pagos where curso_id = p_curso and mes = p_mes;
    update ac_cuotas set importe = v_total, estado = case when v_total > 0 then 'pagado' else 'pendiente' end, updated_at = now()
     where alumno_id = v_alumno and curso_id = p_curso and mes = p_mes and concepto = 'otro';
    get diagnostics v_n = row_count;
    if v_n = 0 and v_total > 0 then
        insert into ac_cuotas (alumno_id, curso_id, concepto, mes, importe, estado, comentario)
        values (v_alumno, p_curso, 'otro', p_mes, v_total, 'pagado', 'Actividad Recogidas Mas Rampinyo');
    end if;
end $$;

create or replace function public.ac_recogidas_pagos_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if tg_op in ('UPDATE', 'DELETE') then perform ac_recogidas_sync_mes(old.curso_id, old.mes); end if;
    if tg_op in ('INSERT', 'UPDATE') then perform ac_recogidas_sync_mes(new.curso_id, new.mes); end if;
    return null;
end $$;

drop trigger if exists ac_recogidas_pagos_sync on public.ac_recogidas_pagos;
create trigger ac_recogidas_pagos_sync after insert or update or delete on public.ac_recogidas_pagos for each row execute procedure public.ac_recogidas_pagos_trg();

-- Puesta al día de lo ya marcado
select public.ac_recogidas_sync_mes(curso_id, mes) from (select distinct curso_id, mes from public.ac_recogidas_pagos) s;
