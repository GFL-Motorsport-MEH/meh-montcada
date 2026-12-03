-- Devoluciones: un ingreso del banco enlazado con el pago original (movimiento negativo) que devuelve. Ya aplicada en Supabase.
create table if not exists public.movimiento_devoluciones (
    id uuid primary key default gen_random_uuid(),
    movimiento_id uuid not null references public.movimientos_banco(id) on delete cascade,
    pago_id uuid not null references public.movimientos_banco(id) on delete cascade,
    importe numeric(12,2) not null check (importe > 0),
    created_at timestamptz not null default now(),
    created_by uuid default auth.uid(),
    unique (movimiento_id, pago_id)
);
-- RLS: mismas políticas que movimiento_gastos (leer/crear/editar/quitar para usuario_activo + restricción por centro).
