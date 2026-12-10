-- 0151: Pagos daba «timeout» en la web real. Las políticas de lectura/escritura de las tablas ac_* llamaban a perm_ve_alguno(...),
-- perm_edita_todo(...), etc. UNA VEZ POR FILA (5.300 cuotas x 8 páginas en paralelo = más de 8 s, el límite de Supabase para usuarios).
-- Esas funciones solo dependen de constantes y del usuario, así que se envuelven en (select ...): Postgres las evalúa una sola vez por consulta.
-- El resultado es idéntico; solo cambia la velocidad (ac_cuotas: de ~800 ms por página a unos pocos ms).
do $$
declare
    r record; q text; w text; sql text;
    re text := '(perm_(?:ve_alguno|propio_alguno|alguno)\(VARIADIC ARRAY\[[^\]]*\]\)|perm_(?:ve|edita_todo|edita)\(''[a-z_]+''::text\))';
begin
    for r in
        select p.polrelid::regclass as tabla, p.polname,
               pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as wc
          from pg_policy p join pg_class c on c.oid = p.polrelid
         where c.relname like 'ac\_%' and c.relnamespace = 'public'::regnamespace
           and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ 'perm_'
    loop
        q := r.qual; w := r.wc;
        if q is not null then q := regexp_replace(q, re, '(select \1)', 'g'); end if;
        if w is not null then w := regexp_replace(w, re, '(select \1)', 'g'); end if;
        if q is not distinct from r.qual and w is not distinct from r.wc then continue; end if;
        sql := format('alter policy %I on %s', r.polname, r.tabla);
        if q is not null then sql := sql || ' using (' || q || ')'; end if;
        if w is not null then sql := sql || ' with check (' || w || ')'; end if;
        execute sql;
    end loop;
end $$;
