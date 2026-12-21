-- Business: fin del curso y tipo (anual = inicial, trimestres y final; periodo = solo inicial y final). Solo ADD.
alter table public.al_business add column if not exists fin date;
alter table public.al_business add column if not exists tipo text not null default 'anual' check (tipo in ('anual', 'periodo'));
