-- Stocks → Merchandising: movimientos de unidades. Cada entrada, venta, canje de puntos o recuento queda apuntado,
-- y las unidades del artículo (ac_biblioteca_items.ejemplares) se mueven solas con cada apunte (y se deshacen al borrarlo).
-- Las ventas NO se pasan a Ingresos (decisión de Gustavo). De los puntos solo se guarda lo GASTADO en cada canje, no el saldo.
-- ac_biblioteca_items.coste = lo que nos cobra la franquicia SIN IVA (como sale en meharic); la app le suma el 21 % para el margen.
comment on column public.ac_biblioteca_items.coste is 'Coste unitario sin IVA (precio de la franquicia en meharic). La app suma el 21 % de IVA.';

create table if not exists public.ac_merch_movimientos (
    id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.ac_biblioteca_items(id) on delete cascade,
    fecha date not null default current_date,
    tipo text not null check (tipo in ('entrada', 'venta', 'canje', 'ajuste')),
    cantidad integer not null check (cantidad <> 0 and (tipo = 'ajuste' or cantidad > 0)),  -- ajuste: + o − (recuento)
    alumno_id uuid references public.ac_alumnos(id) on delete set null,
    alumno_texto text,                                   -- nombre escrito a mano si no está en la lista
    puntos numeric(8,1) check (puntos is null or puntos >= 0),  -- puntos gastados (canjes)
    notas text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id)
);
create index if not exists ac_merch_mov_item_idx on public.ac_merch_movimientos (item_id, fecha);
create index if not exists ac_merch_mov_alumno_idx on public.ac_merch_movimientos (alumno_id);

alter table public.ac_merch_movimientos enable row level security;
create policy leer on public.ac_merch_movimientos for select to authenticated using (public.perm_ve('ac_biblioteca'));
create policy insertar on public.ac_merch_movimientos for insert to authenticated with check (public.perm_edita_todo('ac_biblioteca'));
create policy modificar on public.ac_merch_movimientos for update to authenticated using (public.perm_edita_todo('ac_biblioteca')) with check (public.perm_edita_todo('ac_biblioteca'));
create policy borrar on public.ac_merch_movimientos for delete to authenticated using (public.perm_edita_todo('ac_biblioteca'));

create or replace function public.ac_merch_mov_delta(t text, c integer) returns integer language sql immutable as
$$ select case when t in ('entrada', 'ajuste') then c else -c end $$;

create or replace function public.ac_merch_mov_stock() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update ac_biblioteca_items set ejemplares = ejemplares - ac_merch_mov_delta(old.tipo, old.cantidad) where id = old.item_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update ac_biblioteca_items set ejemplares = ejemplares + ac_merch_mov_delta(new.tipo, new.cantidad) where id = new.item_id;
    if not found then raise exception 'Artículo no encontrado'; end if;
  end if;
  return coalesce(new, old);
exception when check_violation then
  raise exception 'No hay unidades suficientes en el stock para este movimiento' using errcode = 'check_violation';
end $$;

create trigger ac_merch_mov_stock after insert or update or delete on public.ac_merch_movimientos
for each row execute procedure public.ac_merch_mov_stock();
