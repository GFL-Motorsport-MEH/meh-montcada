-- 0148: al cambiar la cuota mensual de un alumno (ac_inscripciones.cuota_mensual) el cambio se propaga a Pagos
-- solo desde el momento del cambio: la mensualidad del mes en curso y las de los meses siguientes del curso,
-- siempre que estén pendientes. No se tocan: meses ya pasados, cuotas pagadas/exentas, importes escritos a mano
-- (importe_manual) ni cuotas ya metidas en una remesa (esas solo llevan el aviso de 0111).
-- Si hoy es anterior al inicio del curso se actualizan todas las pendientes; si es posterior al fin, ninguna.

create or replace function public.ac_propagar_cambio_cuota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    meses text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    hoy date := (now() at time zone 'Europe/Madrid')::date;
    idx_hoy int;   -- 0 = septiembre … 11 = agosto
    f_ini date; f_fin date;
begin
    if new.cuota_mensual is not distinct from old.cuota_mensual or coalesce(new.cuota_mensual, 0) <= 0 then return new; end if;
    select fecha_inicio, fecha_fin into f_ini, f_fin from public.cursos where id = new.curso_id;
    if f_fin is not null and hoy > f_fin then return new; end if;
    idx_hoy := case when f_ini is not null and hoy < f_ini then 0 else (extract(month from hoy)::int + 3) % 12 end;
    update public.ac_cuotas q
       set importe = new.cuota_mensual
     where q.alumno_id = new.alumno_id and q.curso_id = new.curso_id
       and q.concepto = 'mensualidad' and q.estado = 'pendiente'
       and q.remesa_id is null and not q.importe_manual
       and (array_position(meses, q.mes) + 3) % 12 >= idx_hoy
       and q.importe is distinct from new.cuota_mensual;
    return new;
end;
$$;

-- se ejecuta ANTES del aviso de 0111 (orden alfabético de triggers): el aviso solo describe las cuotas que siguen con el importe antiguo
drop trigger if exists ac_a_propagar_cambio_cuota on public.ac_inscripciones;
create trigger ac_a_propagar_cambio_cuota
    after update of cuota_mensual on public.ac_inscripciones
    for each row execute function public.ac_propagar_cambio_cuota();
