-- Stocks (antes «Biblioteca y Mascotas»): además de libros y mascotas viajeras, el MERCHANDISING oficial de MEH.
-- Cada artículo de merchandising tiene precio de venta, los puntos que cuesta (los alumnos ganan puntos por cómo lo hacen),
-- lo que nos cuesta a nosotros (cuando se sepa) y si aún es «próximamente». «ejemplares» = unidades en stock.
alter table public.ac_biblioteca_items drop constraint if exists ac_biblioteca_items_tipo_check;
alter table public.ac_biblioteca_items add constraint ac_biblioteca_items_tipo_check check (tipo in ('libro', 'mascota', 'merch'));
alter table public.ac_biblioteca_items add column if not exists precio numeric(10,2) check (precio is null or precio >= 0);
alter table public.ac_biblioteca_items add column if not exists puntos numeric(8,1) check (puntos is null or puntos >= 0);
alter table public.ac_biblioteca_items add column if not exists coste numeric(10,2) check (coste is null or coste >= 0);
alter table public.ac_biblioteca_items add column if not exists proximamente boolean not null default false;
