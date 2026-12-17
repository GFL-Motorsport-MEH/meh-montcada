-- Días sin cole de los colegios de referencia: la app los PROPONE (calendario escolar oficial + festivos locales + lliure disposició)
-- y la administración los valida uno a uno (o por tramos). Solo los validados salen en el calendario.
alter table public.ac_colegio_dias add column if not exists estado text not null default 'validado' check (estado in ('propuesto', 'validado'));
alter table public.ac_colegio_dias add column if not exists fuente text;

-- los colegios de Montcada se tratan como uno solo (mismos días sin cole para Elvira Cuyàs, Mas Rampinyó y FEDAC)
insert into public.ac_colegios_ref (nombre, localidad, web, orden)
select 'Coles de Montcada (Elvira Cuyàs, Mas Rampinyó, FEDAC)', 'Montcada i Reixac', null, 1
where not exists (select 1 from public.ac_colegios_ref where nombre like 'Coles de Montcada%');
delete from public.ac_colegios_ref c
where c.localidad = 'Montcada i Reixac' and c.nombre not like 'Coles de Montcada%'
  and not exists (select 1 from public.ac_colegio_dias d where d.colegio_id = c.id);
