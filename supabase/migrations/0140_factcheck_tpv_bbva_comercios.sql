-- TPV del BBVA (LIQUIDACION REMESA DE COMERCIOS) cuenta como cobro por TPV. Ya aplicada en Supabase.
create or replace function public.factcheck_banco_metodo(p_desde date, p_hasta date)
returns table (periodo text, centro_id uuid, metodo text, total numeric)
language sql stable security invoker set search_path = public as $$
  select to_char(m.fecha, 'YYYY-MM'), m.centro_id,
    case when exists (select 1 from public.movimiento_remesas r where r.movimiento_id = m.id) then 'domiciliacion'
         when m.importe > 0 and (m.concepto ~* '\mTPV\M' or m.concepto ~* 'LIQUIDACION REMESA DE COMERCIOS') then 'tpv'
         when m.importe > 0 and m.concepto ~* 'TRANSFERENCIA' then 'transferencia' end,
    coalesce(sum(case when exists (select 1 from public.movimiento_remesas r where r.movimiento_id = m.id)
      then (select sum(r.importe) from public.movimiento_remesas r where r.movimiento_id = m.id) else m.importe end), 0)
  from public.movimientos_banco m
  where m.fecha >= p_desde and m.fecha <= p_hasta and m.estado <> 'ignorado'
    and (exists (select 1 from public.movimiento_remesas r where r.movimiento_id = m.id)
         or (m.importe > 0 and ((m.concepto ~* '\mTPV\M' or m.concepto ~* 'LIQUIDACION REMESA DE COMERCIOS') or m.concepto ~* 'TRANSFERENCIA')))
  group by 1, 2, 3
$$;
grant execute on function public.factcheck_banco_metodo(date, date) to authenticated;
