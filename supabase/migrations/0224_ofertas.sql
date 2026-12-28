-- ALUMNOS › Ofertas: promociones y precios especiales (sobre todo para adultos), para tenerlas controladas
-- y poder imprimirlas o hacer una captura de pantalla para enseñarlas. Permiso al_ofertas (tipo «todo»):
-- dirección y coordinación ven y editan; las profesoras solo las ven. Cada oferta es de un centro o común (centro_id vacío).
create table if not exists public.al_ofertas (
    id uuid primary key default gen_random_uuid(),
    titulo text not null,
    subtitulo text,
    descripcion text,
    publico text not null default 'adultos' check (publico in ('adultos', 'teens', 'ninos', 'empresas', 'todos')),
    etiqueta text,                       -- lo que se destaca: «-20 %», «2x1», «Matrícula gratis»…
    precio_antes numeric(8, 2),
    precio numeric(8, 2),
    precio_unidad text,                  -- «/mes», «/trimestre», «curso completo»…
    condiciones text,
    codigo text,
    fecha_inicio date,
    fecha_fin date,
    color text,
    destacada boolean not null default false,
    activa boolean not null default true,
    notas_internas text,                 -- solo para nosotros: no sale al imprimir
    orden integer not null default 0,
    centro_id uuid references public.centros(id),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid() references public.profiles(id),
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
create trigger al_ofertas_set_updated before update on public.al_ofertas for each row execute procedure public.set_updated_audit();
alter table public.al_ofertas enable row level security;
grant all on public.al_ofertas to authenticated;
create policy leer on public.al_ofertas for select to authenticated using (public.perm_alcance('al_ofertas') is not null);
create policy escribir on public.al_ofertas for all to authenticated using (public.perm_edita_todo('al_ofertas')) with check (public.perm_edita_todo('al_ofertas'));
create policy centro on public.al_ofertas as restrictive for all to authenticated using ((select public.mi_centro()) is null or public.centro_ok(centro_id)) with check ((select public.mi_centro()) is null or public.centro_ok(centro_id));

insert into public.rol_permisos (rol, permiso, alcance, editar) values
    ('direccion', 'al_ofertas', 'todo', true), ('coordinacion', 'al_ofertas', 'todo', true), ('profesora', 'al_ofertas', 'todo', false)
on conflict (rol, permiso) do nothing;
