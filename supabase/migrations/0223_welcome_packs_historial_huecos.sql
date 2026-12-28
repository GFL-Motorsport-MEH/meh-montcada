-- Welcome Packs: quién estuvo antes en un hueco o pack libre. El registro guarda el alumno y el pack que deja
-- (al salir por baja o cambio de nivel, o al moverse de pack). Se rellena lo ya apuntado a partir del texto.
alter table public.ac_wp_registro add column if not exists alumno_id uuid; -- sin clave ajena: el alumno puede borrarse en la misma operación
alter table public.ac_wp_registro add column if not exists pack_deja integer;
create index if not exists ac_wp_registro_pack_idx on public.ac_wp_registro (curso_id, nivel, pack_deja) where pack_deja is not null;

create or replace function public.ac_wp_registrar() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; nom text; txt text; dtx jsonb := '{"dos":"2 días","d1":"Día 1","d2":"Día 2"}'; art jsonb := '{"completo":"completos","materiales":"packs de materiales","libros":"libros (L+M)"}';
        tip jsonb := '{"stock_anterior":"Stock anterior","pedido":"Pedido","ajuste":"Ajuste","devolucion":"Devolución"}'; quedan int; v_al uuid; v_pack int;
begin
  if coalesce(current_setting('meh.wp_sin_registro', true), '') = 'on' then return coalesce(new, old); end if;
  r := coalesce(new, old);
  if tg_table_name = 'ac_wp_alumnos' then
    select trim(coalesce(nombre, '') || ' ' || coalesce(apellidos, '')) into nom from ac_alumnos where id = r.alumno_id;
    v_al := r.alumno_id;
    -- pack (y hueco) que deja: al salir, al moverse de pack o al cambiar de día dentro del mismo pack
    if tg_op = 'DELETE' then v_pack := old.pack; elsif tg_op = 'UPDATE' and (new.pack is distinct from old.pack or new.dia is distinct from old.dia) then v_pack := old.pack; end if;
    if tg_op = 'INSERT' then
      txt := format('%s: entra%s%s', nom, case when new.pack is not null then ' en el pack ' || new.pack else '' end, coalesce(' (' || (dtx->>new.dia) || ')', ''));
    elsif tg_op = 'DELETE' then
      if old.pack is not null then
        select count(*) into quedan from ac_wp_alumnos where curso_id = old.curso_id and nivel = old.nivel and pack = old.pack and id <> old.id;
        txt := format('%s: sale (baja o cambio de nivel) · %s', nom, case when quedan = 0 then 'PACK ' || old.pack || ' DISPONIBLE' else 'hueco de ' || coalesce(dtx->>old.dia, '') || ' libre en el pack ' || old.pack end);
      else txt := format('%s: sale (baja o cambio de nivel)', nom); end if;
    else
      txt := concat_ws(' · ',
        case when new.dia is distinct from old.dia then format('cambia de %s a %s', coalesce(dtx->>old.dia, '—'), coalesce(dtx->>new.dia, '—')) end,
        case when new.pack is distinct from old.pack then format('pack %s → %s', coalesce(old.pack::text, '—'), coalesce(new.pack::text, 'sin pack')) end,
        case when new.entregado is distinct from old.entregado then case when new.entregado then 'entregado' else 'marcado como no entregado' end end,
        case when new.nivel is distinct from old.nivel then format('nivel %s → %s', old.nivel, new.nivel) end);
      if txt = '' then return new; end if;
      txt := nom || ': ' || txt;
    end if;
  elsif tg_table_name = 'ac_wp_packs' then
    if tg_op <> 'UPDATE' then return coalesce(new, old); end if;
    txt := concat_ws(' · ',
      case when new.pedido is distinct from old.pedido then case when new.pedido then 'pedido' || coalesce(' el ' || to_char(new.pedido_at, 'DD/MM/YYYY'), '') else 'quitado «pedido»' end end,
      case when new.recibido is distinct from old.recibido then case when new.recibido then 'recibido' || coalesce(' el ' || to_char(new.recibido_at, 'DD/MM/YYYY'), '') else 'quitado «recibido»' end end);
    if txt = '' then return new; end if;
    txt := format('Pack %s: %s', new.numero, txt);
  else
    if tg_op = 'UPDATE' and new.cantidad = old.cantidad and new.articulo = old.articulo and new.tipo = old.tipo then return new; end if;
    txt := format('%s%s: %s %s%s', case tg_op when 'DELETE' then 'Borrado · ' when 'UPDATE' then 'Corregido · ' else '' end,
      tip->>r.tipo, case when r.cantidad > 0 then '+' else '' end || r.cantidad, art->>r.articulo, coalesce(' · ' || nullif(r.nota, ''), ''));
  end if;
  insert into ac_wp_registro (curso_id, centro_id, nivel, tipo, texto, created_by, alumno_id, pack_deja) values (r.curso_id, r.centro_id, r.nivel, 'cambio', txt, auth.uid(), v_al, v_pack);
  return coalesce(new, old);
end $$;

-- lo ya apuntado: el pack que se deja sale del texto
update public.ac_wp_registro set pack_deja = coalesce(substring(texto from 'PACK ([0-9]+) DISPONIBLE'), substring(texto from 'libre en el pack ([0-9]+)'), substring(texto from 'pack ([0-9]+) →'))::int
where tipo = 'cambio' and pack_deja is null and texto ~ '(PACK [0-9]+ DISPONIBLE|libre en el pack [0-9]+|pack [0-9]+ →)';

-- cambios de día ya apuntados (sin número de pack en el texto) y el alumno de lo ya apuntado, por su nombre
update public.ac_wp_registro r set alumno_id = w.alumno_id, pack_deja = coalesce(r.pack_deja, case when r.texto ~ ': cambia de' then w.pack end)
from public.ac_wp_alumnos w join public.ac_alumnos a on a.id = w.alumno_id
where r.tipo = 'cambio' and r.alumno_id is null and r.nivel = w.nivel and r.curso_id = w.curso_id
  and r.texto like trim(coalesce(a.nombre, '') || ' ' || coalesce(a.apellidos, '')) || ':%';
