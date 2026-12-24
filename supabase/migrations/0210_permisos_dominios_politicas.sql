-- Pasa las políticas de las tablas compartidas entre módulos a los dominios de perm_dominios (0209). Cada lista de
-- permisos escrita a mano en una política se sustituye por la llamada a su dominio (dom_ve/dom_propio/dom_alguno/dom_edita).
-- Las listas de los dominios son exactamente las que había, así que nadie gana ni pierde acceso. Se guarda una copia de las
-- políticas anteriores en auditoria.politicas_0210 para comprobarlo y, si hiciera falta, volver atrás.
create schema if not exists auditoria;
revoke all on schema auditoria from public, anon, authenticated;
create table if not exists auditoria.politicas_0210 as
  select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public';

create temp table _frag (dominio text, viejo text, nuevo text) on commit drop;
insert into _frag values
 ('alumnos', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_grupos''::text, ''ac_tutorias''::text, ''ac_seguimiento''::text, ''ac_recogidas''::text, ''ac_pagos''::text, ''ac_remesas''::text, ''ac_bajas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''alumnos''::text) AS dom_ve)'),
 ('alumnos', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_tutorias''::text, ''ac_seguimiento''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''alumnos''::text) AS dom_propio)'),
 ('alumnos', '( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_bajas''::text) AS perm_edita_todo)', '( SELECT dom_edita(''alumnos''::text) AS dom_edita)'),
 ('alumnos_grupos', '( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_bajas''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_grupos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''alumnos_grupos''::text) AS dom_edita)'),
 ('alumnos_grupos', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_grupos''::text, ''ac_resumen''::text, ''ac_pagos''::text, ''ac_remesas''::text, ''ac_bajas''::text, ''ac_recogidas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''alumnos_grupos''::text) AS dom_ve)'),
 ('alumnos_grupos', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_grupos''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''alumnos_grupos''::text) AS dom_propio)'),
 ('anotaciones', '( SELECT perm_edita_todo(''ac_seguimiento''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''anotaciones''::text) AS dom_edita)'),
 ('anotaciones', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_seguimiento''::text, ''ac_tutorias''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''anotaciones''::text) AS dom_propio)'),
 ('anotaciones', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_seguimiento''::text, ''ac_alumnos''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''anotaciones''::text) AS dom_ve)'),
 ('aulas', '( SELECT perm_edita_todo(''ac_grupos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_calendario''::text) AS perm_edita_todo)', '( SELECT dom_edita(''aulas''::text) AS dom_edita)'),
 ('aulas', '( SELECT perm_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text]) AS perm_alguno)', '( SELECT dom_alguno(''aulas''::text) AS dom_alguno)'),
 ('aulas', 'perm_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text])', 'dom_alguno(''aulas''::text)'),
 ('bajas', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_bajas''::text, ''ac_resumen''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''bajas''::text) AS dom_ve)'),
 ('calendario', '( SELECT perm_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text]) AS perm_alguno)', '( SELECT dom_alguno(''calendario''::text) AS dom_alguno)'),
 ('calendario', 'perm_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text])', 'dom_alguno(''calendario''::text)'),
 ('cuotas', '( SELECT perm_edita_todo(''ac_pagos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_remesas''::text) AS perm_edita_todo)', '( SELECT dom_edita(''cuotas''::text) AS dom_edita)'),
 ('cuotas', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_pagos''::text, ''ac_remesas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''cuotas''::text) AS dom_ve)'),
 ('descuentos', '( SELECT perm_edita_todo(''fact''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_pagos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''descuentos''::text) AS dom_edita)'),
 ('descuentos', '( SELECT perm_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_pagos''::text, ''fact''::text]) AS perm_alguno)', '( SELECT dom_alguno(''descuentos''::text) AS dom_alguno)'),
 ('descuentos', 'perm_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_pagos''::text, ''fact''::text])', 'dom_alguno(''descuentos''::text)'),
 ('familias', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_pagos''::text, ''ac_remesas''::text, ''ac_recogidas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''familias''::text) AS dom_ve)'),
 ('familias', '( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_pagos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''familias''::text) AS dom_edita)'),
 ('grupo_pendientes', '( SELECT perm_edita_todo(''ac_grupos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_calendario''::text) AS perm_edita_todo)', '( SELECT dom_edita(''grupo_pendientes''::text) AS dom_edita)'),
 ('grupo_pendientes', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text, ''ac_alumnos''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''grupo_pendientes''::text) AS dom_ve)'),
 ('grupo_pendientes', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''grupo_pendientes''::text) AS dom_propio)'),
 ('grupos', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text, ''ac_alumnos''::text, ''ac_resumen''::text, ''ac_pagos''::text, ''ac_remesas''::text, ''ac_bajas''::text, ''ac_recogidas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''grupos''::text) AS dom_ve)'),
 ('grupos', '( SELECT perm_edita_todo(''ac_grupos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_calendario''::text) AS perm_edita_todo)', '( SELECT dom_edita(''grupos''::text) AS dom_edita)'),
 ('grupos', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''grupos''::text) AS dom_propio)'),
 ('inscripciones', '( SELECT perm_edita_todo(''ac_pagos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_bajas''::text) AS perm_edita_todo)', '( SELECT dom_edita(''inscripciones''::text) AS dom_edita)'),
 ('inscripciones', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_pagos''::text, ''ac_remesas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''inscripciones''::text) AS dom_ve)'),
 ('listas', '( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_grupos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''listas''::text) AS dom_edita)'),
 ('profesoras', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_grupos''::text, ''ac_calendario''::text, ''ac_alumnos''::text, ''ac_resumen''::text, ''ac_tutorias''::text, ''ac_seguimiento''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''profesoras''::text) AS dom_ve)'),
 ('recogidas_pagos', '( SELECT perm_ve(''ac_recogidas''::text) AS perm_ve)', '( SELECT dom_ve(''recogidas_pagos''::text) AS dom_ve)'),
 ('recogidas_pagos', '( SELECT usuario_activo() AS usuario_activo)', '( SELECT dom_ve(''recogidas_pagos''::text) AS dom_ve)'),
 ('recogidas_pagos', 'puede_editar()', '( SELECT dom_edita(''recogidas_pagos''::text) AS dom_edita)'),
 ('seguimientos', '( SELECT perm_edita_todo(''ac_seguimiento''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_tutorias''::text) AS perm_edita_todo)', '( SELECT dom_edita(''seguimientos''::text) AS dom_edita)'),
 ('seguimientos', '( SELECT perm_edita_todo(''ac_seguimiento''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_alumnos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''seguimientos''::text) AS dom_edita)'),
 ('seguimientos', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_seguimiento''::text, ''ac_alumnos''::text, ''ac_tutorias''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''seguimientos''::text) AS dom_ve)'),
 ('seguimientos', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_seguimiento''::text, ''ac_tutorias''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''seguimientos''::text) AS dom_propio)'),
 ('tarifas', '( SELECT perm_edita_todo(''fact''::text) AS perm_edita_todo) OR ( SELECT perm_edita_todo(''ac_pagos''::text) AS perm_edita_todo)', '( SELECT dom_edita(''tarifas''::text) AS dom_edita)'),
 ('tarifas', '( SELECT perm_alguno(VARIADIC ARRAY[''ac_pagos''::text, ''fact''::text]) AS perm_alguno)', '( SELECT dom_alguno(''tarifas''::text) AS dom_alguno)'),
 ('tarifas', 'perm_alguno(VARIADIC ARRAY[''ac_pagos''::text, ''fact''::text])', 'dom_alguno(''tarifas''::text)'),
 ('tutorias', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_tutorias''::text, ''ac_alumnos''::text, ''ac_resumen''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''tutorias''::text) AS dom_ve)'),
 ('tutorias', '( SELECT perm_propio_alguno(VARIADIC ARRAY[''ac_tutorias''::text]) AS perm_propio_alguno)', '( SELECT dom_propio(''tutorias''::text) AS dom_propio)'),
 ('vinculos', '( SELECT perm_ve_alguno(VARIADIC ARRAY[''ac_alumnos''::text, ''ac_pagos''::text, ''ac_remesas''::text]) AS perm_ve_alguno)', '( SELECT dom_ve(''vinculos''::text) AS dom_ve)');

do $$
declare p record; f record; q text; w text; q0 text; w0 text;
begin
  for p in select pp.tablename, pp.policyname, pp.cmd, pp.qual, pp.with_check, d.dominio
             from pg_policies pp join public.dominios d on pp.tablename = any (d.tablas)
            where pp.schemaname = 'public' and pp.permissive = 'PERMISSIVE' loop
    q := regexp_replace(p.qual, '\s+', ' ', 'g'); w := regexp_replace(p.with_check, '\s+', ' ', 'g'); q0 := q; w0 := w;
    for f in select * from _frag where dominio = p.dominio order by length(viejo) desc loop
      q := replace(q, f.viejo, f.nuevo); w := replace(w, f.viejo, f.nuevo);
    end loop;
    if q is distinct from q0 or w is distinct from w0 then
      execute format('alter policy %I on public.%I', p.policyname, p.tablename)
        || case when q is not null then format(' using (%s)', q) else '' end
        || case when w is not null then format(' with check (%s)', w) else '' end;
    end if;
  end loop;
end $$;
