-- Business: las pruebas pasan a ser formularios (familia «Business Reports») con un enlace común por prueba.
-- La respuesta se vincula al alumno desde Alumnos › Business.
alter table public.al_business_intentos add column if not exists respuesta_id uuid references public.ac_formulario_respuestas(id) on delete set null;
create unique index if not exists al_business_intentos_respuesta_uq on public.al_business_intentos (respuesta_id) where respuesta_id is not null;

insert into public.ac_formularios (slug, titulo, descripcion, mensaje_final, tipo, familia, activo, config, campos)
select v.slug, v.titulo,
  'This test follows the Common European Framework of Reference for Languages (CEFR). It is not a pass or fail exam: answer as naturally as you can. You have about 60 minutes. Do not use dictionaries or translators. Your teacher will do the listening and speaking parts with you in class.',
  'Thank you! Your test has been sent. Your teacher will go through the results with you.',
  'generico', 'Business Reports', true,
  jsonb_build_object('test', true, 'mostrar_nota', false, 'business', p.clave),
  jsonb_build_array(
    jsonb_build_object('id','nombre','tipo','texto','etiqueta','Name and surname','requerido',true),
    jsonb_build_object('id','email','tipo','email','etiqueta','Email','requerido',true),
    jsonb_build_object('id','empresa','tipo','texto','etiqueta','Company','requerido',true),
    jsonb_build_object('id','acepto','tipo','acepto','etiqueta','I agree that My English House may use my answers to assess my level and prepare my training report, which is shared with my company.','requerido',true),
    jsonb_build_object('id','sec_uoe','tipo','seccion','etiqueta','Part 1 · Use of English'))
  || (select jsonb_agg(jsonb_build_object('id',q->>'id','tipo','radio','area','uoe','etiqueta',q->>'q','opciones',q->'ops','correcta',q->'ops'->>((q->>'k')::int),'puntos',1,'requerido',false) order by n)
      from jsonb_array_elements(p.definicion->'uoe') with ordinality t(q,n))
  || jsonb_build_array(
    jsonb_build_object('id','sec_read','tipo','seccion','etiqueta','Part 2 · Reading'),
    jsonb_build_object('id','texto_read','tipo','info','etiqueta',p.definicion->'read'->>'titulo','ayuda',(select string_agg(x, E'\n\n' order by n) from jsonb_array_elements_text(p.definicion->'read'->'texto') with ordinality t(x,n))))
  || (select jsonb_agg(jsonb_build_object('id',q->>'id','tipo','radio','area','read','etiqueta',q->>'q','opciones',q->'ops','correcta',q->'ops'->>((q->>'k')::int),'puntos',1,'requerido',false) order by n)
      from jsonb_array_elements(p.definicion->'read'->'preguntas') with ordinality t(q,n))
  || jsonb_build_array(
    jsonb_build_object('id','sec_writing','tipo','seccion','etiqueta','Part 3 · Writing'),
    jsonb_build_object('id','writing','tipo','textarea','etiqueta','Writing','ayuda',p.definicion->>'writing','requerido',true,'max',3000))
from (values ('b2-inicial','b2-initial-test','B2 - Initial test'), ('b2-trim1','b2-1st-q-test','B2 - 1st Q test')) v(clave, slug, titulo)
join public.al_business_pruebas p on p.clave = v.clave
on conflict (slug) do nothing;
