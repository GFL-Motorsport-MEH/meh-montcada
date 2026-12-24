-- Permisos por «datos compartidos» (24-dic-2026). Muchos módulos usan datos de otros (Recogidas necesita los alumnos,
-- Horarios los grupos…). Antes, cada tabla llevaba su propia lista de permisos escrita a mano, y al faltar uno en una
-- lista aparecían fallos como el de Recogidas. Ahora cada grupo de datos tiene UNA lista, en la tabla perm_dominios:
--   ve      = con este permiso y alcance «todo» se ven todos los datos
--   propio  = con este permiso y alcance «propio» se ven los suyos (sus grupos, sus alumnos…)
--   alguno  = con este permiso, sea cual sea el alcance
--   edita   = con este permiso, alcance «todo» y editar
-- Las políticas de las tablas llaman a dom_ve / dom_propio / dom_alguno / dom_edita('<dominio>'). Esta migración solo crea
-- el registro y las funciones, con las mismas listas que había: no cambia lo que puede hacer nadie.
create table if not exists public.dominios (
  dominio text primary key,
  nombre text not null,
  descripcion text,
  tablas text[] not null default '{}',
  orden int not null default 0
);
create table if not exists public.perm_dominios (
  dominio text not null references public.dominios(dominio) on update cascade on delete cascade,
  accion text not null check (accion in ('ve','propio','alguno','edita')),
  permiso text not null,
  primary key (dominio, accion, permiso)
);
alter table public.dominios enable row level security;
alter table public.perm_dominios enable row level security;
create policy leer on public.dominios for select using ((select usuario_habilitado()));
create policy escribir on public.dominios for all using ((select es_admin())) with check ((select es_admin()));
create policy leer on public.perm_dominios for select using ((select usuario_habilitado()));
create policy escribir on public.perm_dominios for all using ((select es_admin())) with check ((select es_admin()));

insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('alumnos', 'Alumnos', 'Fichas de los alumnos.', '{ac_alumnos}', 1) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('alumnos_grupos', 'Alumnos en grupos', 'Qué alumno está en qué grupo.', '{ac_alumno_grupo}', 2) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('anotaciones', 'Anotaciones', 'Anotaciones sobre alumnos.', '{ac_anotaciones}', 3) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('seguimientos', 'Seguimientos', 'Seguimientos de alumnos.', '{ac_seguimientos}', 4) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('aulas', 'Aulas', 'Aulas, su uso y los bloqueos de horario de las profesoras.', '{ac_aula_usos,ac_aulas,ac_profesora_bloqueos}', 5) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('bajas', 'Bajas', 'Registro de bajas.', '{ac_bajas}', 6) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('calendario', 'Calendario y talleres', 'Calendario, colegios, lecciones y talleres.', '{ac_calendario_dias,ac_calendario_marcas,ac_colegio_dias,ac_colegios_ref,ac_evento_asignados,ac_lecciones_plan,ac_taller_compras,ac_taller_fichas,ac_taller_materiales,ac_taller_notas,ac_talleres_config,ac_talleres_plan}', 7) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('cuotas', 'Cuotas y remesas', 'Cuotas, domiciliaciones, remesas y precios de Welcome Pack.', '{ac_cuota_cambios,ac_cuotas,ac_domiciliacion_notas,ac_domiciliaciones,ac_remesa_cambios,ac_remesa_envio_lineas,ac_remesa_envio_resumen,ac_remesa_envios,ac_remesas,ac_remesas_lista,ac_wp_precios}', 8) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('descuentos', 'Descuentos', 'Descuentos de las cuotas.', '{ac_descuentos}', 9) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('tarifas', 'Tarifas', 'Tarifas de las cuotas.', '{ac_cuotas_tarifa}', 10) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('familias', 'Familias', 'Responsables (padres, madres, tutores).', '{ac_responsables}', 11) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('vinculos', 'Hermanos y vínculos', 'Vínculos entre alumnos.', '{ac_vinculos}', 12) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('grupo_pendientes', 'Pendientes de grupo', 'Alumnos pendientes de asignar a un grupo.', '{ac_grupo_pendientes}', 13) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('grupos', 'Grupos y sesiones', 'Grupos y sus horarios.', '{ac_grupos,ac_sesiones}', 14) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('inscripciones', 'Inscripciones', 'Inscripción de cada alumno en el curso (cuota, Welcome Pack, descuento).', '{ac_inscripciones}', 15) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('listas', 'Listas', 'Listas de opciones de la academia.', '{ac_listas}', 16) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('profesoras', 'Profesoras', 'Fichas de las profesoras.', '{ac_profesoras}', 17) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('recogidas_pagos', 'Pagos de recogidas', 'Pagos de las recogidas.', '{ac_recogidas_pagos}', 18) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.dominios (dominio, nombre, descripcion, tablas, orden) values ('tutorias', 'Tutorías', 'Tutorías con familias.', '{ac_tutorias}', 19) on conflict (dominio) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, tablas = excluded.tablas, orden = excluded.orden;
insert into public.perm_dominios (dominio, accion, permiso) values
  ('alumnos','edita','ac_alumnos'),
  ('alumnos','edita','ac_bajas'),
  ('alumnos','propio','ac_grupos'),
  ('alumnos','propio','ac_seguimiento'),
  ('alumnos','propio','ac_tutorias'),
  ('alumnos','ve','ac_alumnos'),
  ('alumnos','ve','ac_bajas'),
  ('alumnos','ve','ac_grupos'),
  ('alumnos','ve','ac_pagos'),
  ('alumnos','ve','ac_recogidas'),
  ('alumnos','ve','ac_remesas'),
  ('alumnos','ve','ac_seguimiento'),
  ('alumnos','ve','ac_tutorias'),
  ('alumnos_grupos','edita','ac_alumnos'),
  ('alumnos_grupos','edita','ac_bajas'),
  ('alumnos_grupos','edita','ac_grupos'),
  ('alumnos_grupos','propio','ac_grupos'),
  ('alumnos_grupos','ve','ac_alumnos'),
  ('alumnos_grupos','ve','ac_bajas'),
  ('alumnos_grupos','ve','ac_grupos'),
  ('alumnos_grupos','ve','ac_pagos'),
  ('alumnos_grupos','ve','ac_recogidas'),
  ('alumnos_grupos','ve','ac_remesas'),
  ('alumnos_grupos','ve','ac_resumen'),
  ('anotaciones','edita','ac_alumnos'),
  ('anotaciones','edita','ac_seguimiento'),
  ('anotaciones','propio','ac_seguimiento'),
  ('anotaciones','propio','ac_tutorias'),
  ('anotaciones','ve','ac_alumnos'),
  ('anotaciones','ve','ac_seguimiento'),
  ('aulas','alguno','ac_calendario'),
  ('aulas','alguno','ac_grupos'),
  ('aulas','edita','ac_calendario'),
  ('aulas','edita','ac_grupos'),
  ('bajas','ve','ac_bajas'),
  ('bajas','ve','ac_resumen'),
  ('calendario','alguno','ac_calendario'),
  ('calendario','alguno','ac_grupos'),
  ('cuotas','edita','ac_pagos'),
  ('cuotas','edita','ac_remesas'),
  ('cuotas','ve','ac_pagos'),
  ('cuotas','ve','ac_remesas'),
  ('descuentos','alguno','ac_alumnos'),
  ('descuentos','alguno','ac_pagos'),
  ('descuentos','alguno','fact'),
  ('descuentos','edita','ac_pagos'),
  ('descuentos','edita','fact'),
  ('familias','edita','ac_alumnos'),
  ('familias','edita','ac_pagos'),
  ('familias','ve','ac_alumnos'),
  ('familias','ve','ac_pagos'),
  ('familias','ve','ac_recogidas'),
  ('familias','ve','ac_remesas'),
  ('grupo_pendientes','edita','ac_calendario'),
  ('grupo_pendientes','edita','ac_grupos'),
  ('grupo_pendientes','propio','ac_calendario'),
  ('grupo_pendientes','propio','ac_grupos'),
  ('grupo_pendientes','ve','ac_alumnos'),
  ('grupo_pendientes','ve','ac_calendario'),
  ('grupo_pendientes','ve','ac_grupos'),
  ('grupos','edita','ac_calendario'),
  ('grupos','edita','ac_grupos'),
  ('grupos','propio','ac_calendario'),
  ('grupos','propio','ac_grupos'),
  ('grupos','ve','ac_alumnos'),
  ('grupos','ve','ac_bajas'),
  ('grupos','ve','ac_calendario'),
  ('grupos','ve','ac_grupos'),
  ('grupos','ve','ac_pagos'),
  ('grupos','ve','ac_recogidas'),
  ('grupos','ve','ac_remesas'),
  ('grupos','ve','ac_resumen'),
  ('inscripciones','edita','ac_bajas'),
  ('inscripciones','edita','ac_pagos'),
  ('inscripciones','ve','ac_pagos'),
  ('inscripciones','ve','ac_remesas'),
  ('listas','edita','ac_alumnos'),
  ('listas','edita','ac_grupos'),
  ('profesoras','ve','ac_alumnos'),
  ('profesoras','ve','ac_calendario'),
  ('profesoras','ve','ac_grupos'),
  ('profesoras','ve','ac_resumen'),
  ('profesoras','ve','ac_seguimiento'),
  ('profesoras','ve','ac_tutorias'),
  ('recogidas_pagos','edita','ac_recogidas'),
  ('recogidas_pagos','edita','fact'),
  ('recogidas_pagos','ve','ac_recogidas'),
  ('recogidas_pagos','ve','fact'),
  ('seguimientos','edita','ac_alumnos'),
  ('seguimientos','edita','ac_seguimiento'),
  ('seguimientos','edita','ac_tutorias'),
  ('seguimientos','propio','ac_seguimiento'),
  ('seguimientos','propio','ac_tutorias'),
  ('seguimientos','ve','ac_alumnos'),
  ('seguimientos','ve','ac_seguimiento'),
  ('seguimientos','ve','ac_tutorias'),
  ('tarifas','alguno','ac_pagos'),
  ('tarifas','alguno','fact'),
  ('tarifas','edita','ac_pagos'),
  ('tarifas','edita','fact'),
  ('tutorias','propio','ac_tutorias'),
  ('tutorias','ve','ac_alumnos'),
  ('tutorias','ve','ac_resumen'),
  ('tutorias','ve','ac_tutorias'),
  ('vinculos','ve','ac_alumnos'),
  ('vinculos','ve','ac_pagos'),
  ('vinculos','ve','ac_remesas')
on conflict do nothing;

create or replace function public.dom_ve(d text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or exists (select 1 from public.perm_dominios x join public.rol_permisos rp on rp.permiso = x.permiso and rp.rol = pr.rol
                    where x.dominio = d and x.accion = 've' and rp.alcance = 'todo')
                   from public.profiles pr where pr.id = auth.uid() and pr.activo), false) $$;
create or replace function public.dom_propio(d text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol <> 'admin' and exists (select 1 from public.perm_dominios x join public.rol_permisos rp on rp.permiso = x.permiso and rp.rol = pr.rol
                    where x.dominio = d and x.accion = 'propio' and rp.alcance = 'propio')
                   from public.profiles pr where pr.id = auth.uid() and pr.activo), false) $$;
create or replace function public.dom_alguno(d text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or exists (select 1 from public.perm_dominios x join public.rol_permisos rp on rp.permiso = x.permiso and rp.rol = pr.rol
                    where x.dominio = d and x.accion = 'alguno' and rp.alcance is not null)
                   from public.profiles pr where pr.id = auth.uid() and pr.activo), false) $$;
create or replace function public.dom_edita(d text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pr.rol = 'admin' or exists (select 1 from public.perm_dominios x join public.rol_permisos rp on rp.permiso = x.permiso and rp.rol = pr.rol
                    where x.dominio = d and x.accion = 'edita' and rp.alcance = 'todo' and rp.editar)
                   from public.profiles pr where pr.id = auth.uid() and pr.activo), false) $$;
revoke execute on function public.dom_ve(text), public.dom_propio(text), public.dom_alguno(text), public.dom_edita(text) from anon;

-- nombres claros para lo de Contabilidad (las antiguas siguen funcionando igual)
create or replace function public.ve_contabilidad() returns boolean language sql stable security definer set search_path = public as $$ select public.perm_ve('fact') $$;
create or replace function public.edita_contabilidad() returns boolean language sql stable security definer set search_path = public as $$ select public.perm_edita_todo('fact') $$;
revoke execute on function public.ve_contabilidad(), public.edita_contabilidad() from anon;
comment on function public.usuario_activo() is 'Nombre antiguo y engañoso: es ve_contabilidad() (ver el permiso «fact»). Para «cualquier usuario activo» usar usuario_habilitado().';
comment on function public.puede_editar() is 'Nombre antiguo y engañoso: es edita_contabilidad() (editar «fact» con alcance todo).';
