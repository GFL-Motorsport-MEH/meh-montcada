-- (En Supabase se aplicó con el nombre «0219_welcome_packs»; el archivo se renombró por choque con 0219_talleres_nota_receta de otra sesión.)
-- Stocks › Welcome Packs (28-dic-2026). Control de los packs de material y los libros de cada nivel.
-- Talleres: Día 1 = lunes y martes (y Elvira), Día 2 = miércoles, jueves y viernes (y Fedac). Un mismo pack de materiales sirve a un
-- alumno de Día 1 y a otro de Día 2 (al segundo solo se le piden libros); los que vienen 2 días tienen su pack.
--   ac_wp_alumnos      alumno ↔ pack (número de pack por nivel) y el día con el que se asignó; entregado.
--   ac_wp_movimientos  stock por nivel: completos (materiales + libros), packs de materiales sueltos y libros (L+M): stock anterior,
--                      pedidos a la franquicia (enlazables con su factura de Gastos), ajustes y devoluciones.
--   ac_wp_registro     comentarios y registro de cambios (los cambios los apunta un trigger).
-- Permiso: el de Stocks (ac_biblioteca).
create table if not exists public.ac_wp_alumnos (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null,
    alumno_id uuid not null references public.ac_alumnos(id) on delete cascade,
    nivel text not null,
    pack integer check (pack is null or pack > 0),
    dia text check (dia in ('dos', 'd1', 'd2')),
    entregado boolean not null default false,
    fecha_entrega date,
    nota text,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id) on delete set null,
    unique (curso_id, alumno_id, nivel)
);
create index if not exists ac_wp_alumnos_pack_idx on public.ac_wp_alumnos (curso_id, nivel, pack);

create table if not exists public.ac_wp_movimientos (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null,
    nivel text not null,
    articulo text not null check (articulo in ('completo', 'materiales', 'libros')),
    cantidad integer not null check (cantidad <> 0),
    tipo text not null default 'pedido' check (tipo in ('stock_anterior', 'pedido', 'ajuste', 'devolucion')),
    fecha date not null default current_date,
    gasto_id uuid references public.gastos(id) on delete set null,
    nota text,
    revisar boolean not null default false,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists ac_wp_mov_idx on public.ac_wp_movimientos (curso_id, nivel);

create table if not exists public.ac_wp_registro (
    id uuid primary key default gen_random_uuid(),
    curso_id uuid not null references public.cursos(id) on delete cascade,
    centro_id uuid references public.centros(id) on delete set null,
    nivel text,
    tipo text not null default 'comentario' check (tipo in ('comentario', 'cambio')),
    texto text not null check (length(btrim(texto)) > 0),
    fecha date not null default current_date,
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id) on delete set null
);
create index if not exists ac_wp_registro_idx on public.ac_wp_registro (curso_id, nivel, created_at desc);

do $$ declare t text; begin
  foreach t in array array['ac_wp_alumnos', 'ac_wp_movimientos', 'ac_wp_registro'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy leer on public.%I for select to authenticated using (public.perm_ve(''ac_biblioteca''))', t);
    execute format('create policy insertar on public.%I for insert to authenticated with check (public.perm_edita_todo(''ac_biblioteca''))', t);
    execute format('create policy modificar on public.%I for update to authenticated using (public.perm_edita_todo(''ac_biblioteca'')) with check (public.perm_edita_todo(''ac_biblioteca''))', t);
    execute format('create policy borrar on public.%I for delete to authenticated using (public.perm_edita_todo(''ac_biblioteca''))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
create trigger ac_wp_alumnos_set_updated before update on public.ac_wp_alumnos for each row execute procedure public.set_updated_audit();
create trigger ac_wp_mov_set_updated before update on public.ac_wp_movimientos for each row execute procedure public.set_updated_audit();

-- Registro automático de cambios (se apaga con set local meh.wp_sin_registro = 'on', p. ej. al importar)
create or replace function public.ac_wp_registrar() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; nom text; txt text; dtx jsonb := '{"dos":"2 días","d1":"Día 1","d2":"Día 2"}'; art jsonb := '{"completo":"completos","materiales":"packs de materiales","libros":"libros (L+M)"}';
        tip jsonb := '{"stock_anterior":"Stock anterior","pedido":"Pedido","ajuste":"Ajuste","devolucion":"Devolución"}';
begin
  if coalesce(current_setting('meh.wp_sin_registro', true), '') = 'on' then return coalesce(new, old); end if;
  r := coalesce(new, old);
  if tg_table_name = 'ac_wp_alumnos' then
    select trim(coalesce(nombre, '') || ' ' || coalesce(apellidos, '')) into nom from ac_alumnos where id = r.alumno_id;
    if tg_op = 'INSERT' then txt := format('%s: asignado%s%s', nom, case when new.pack is not null then ' al pack ' || new.pack else ' sin pack' end, coalesce(' (' || (dtx->>new.dia) || ')', ''));
    elsif tg_op = 'DELETE' then txt := format('%s: quitado%s', nom, coalesce(' del pack ' || old.pack, ''));
    else
      txt := concat_ws(' · ',
        case when new.pack is distinct from old.pack then format('pack %s → %s', coalesce(old.pack::text, '—'), coalesce(new.pack::text, 'sin pack')) end,
        case when new.dia is distinct from old.dia then format('%s → %s', coalesce(dtx->>old.dia, '—'), coalesce(dtx->>new.dia, '—')) end,
        case when new.entregado is distinct from old.entregado then case when new.entregado then 'entregado' else 'marcado como no entregado' end end,
        case when new.nivel is distinct from old.nivel then format('nivel %s → %s', old.nivel, new.nivel) end);
      if txt = '' then return new; end if;
      txt := nom || ': ' || txt;
    end if;
  else
    if tg_op = 'UPDATE' and new.cantidad = old.cantidad and new.articulo = old.articulo and new.tipo = old.tipo then return new; end if;
    txt := format('%s%s: %s %s%s', case tg_op when 'DELETE' then 'Borrado · ' when 'UPDATE' then 'Corregido · ' else '' end,
      tip->>r.tipo, case when r.cantidad > 0 then '+' else '' end || r.cantidad, art->>r.articulo, coalesce(' · ' || nullif(r.nota, ''), ''));
  end if;
  insert into ac_wp_registro (curso_id, centro_id, nivel, tipo, texto, created_by) values (r.curso_id, r.centro_id, r.nivel, 'cambio', txt, auth.uid());
  return coalesce(new, old);
end $$;
create trigger ac_wp_alumnos_registro after insert or update or delete on public.ac_wp_alumnos for each row execute procedure public.ac_wp_registrar();
create trigger ac_wp_mov_registro after insert or update or delete on public.ac_wp_movimientos for each row execute procedure public.ac_wp_registrar();
