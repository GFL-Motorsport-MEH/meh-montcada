-- Notas de taller de tipo «receta» (recetas de repostería): en la ficha solo se ven al pasar el ratón y al imprimir.
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.ac_taller_notas'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo%';
  if c is not null then execute format('alter table public.ac_taller_notas drop constraint %I', c); end if;
end $$;
alter table public.ac_taller_notas add constraint ac_taller_notas_tipo_check check (tipo = any (array['nota', 'cuidado', 'cambio', 'receta']));
-- Recetas de repostería (muffins, cakes, pancakes, cookies, biscuits, brownies…): la lista con cantidades que había en «receta» pasa a nota de tipo receta
insert into public.ac_taller_notas (edicion, nivel, unidad, taller, tipo, texto)
select f.edicion, f.nivel, f.unidad, 'cooking', 'receta', btrim(f.receta)
from public.ac_taller_fichas f
where f.taller = 'cooking' and coalesce(btrim(f.receta), '') <> ''
  and f.nombre ~* '(cupcake|cake|pancake|muffin|cookie|biscuit|brownie|gingerbread|tartlet|donut|doughnut|banana bread|\mbars\M|torrijas|yorkshire|chocolate chips)'
  and f.nombre !~* '(chicken|zucchini)'
  and not exists (select 1 from public.ac_taller_notas n where n.edicion = f.edicion and n.nivel = f.nivel and n.unidad = f.unidad and n.taller = 'cooking' and n.tipo = 'receta');
