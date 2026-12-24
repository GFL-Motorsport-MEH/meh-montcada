-- Dos casos en que la pantalla deja hacer algo y la base de datos lo ignoraba sin avisar:
-- 1) Quitar una sesión de un grupo (Horarios o ficha del grupo): solo dejaba al administrador; ahora, quien puede
--    modificar la sesión (dominio «grupos»: Grupos u Horarios con editar, o la profesora en su propio grupo).
-- 2) El orden de las tablas compartido por todo el equipo solo funcionaba para quien veía Contabilidad; ahora, para
--    cualquier usuario activo.
alter policy borrar on public.ac_sesiones
  using ((select dom_edita('grupos')) or (((select perm_edita('ac_grupos')) or (select perm_edita('ac_calendario'))) and es_mi_grupo(grupo_id)));
alter policy "orden tablas lectura" on public.ui_orden_tablas using ((select usuario_habilitado()));
alter policy "orden tablas alta" on public.ui_orden_tablas with check ((select usuario_habilitado()));
alter policy "orden tablas cambio" on public.ui_orden_tablas using ((select usuario_habilitado())) with check ((select usuario_habilitado()));
