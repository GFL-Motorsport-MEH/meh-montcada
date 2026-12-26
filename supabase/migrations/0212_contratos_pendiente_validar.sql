-- Contratos creados como borrador (datos sacados del horario y de los nombres de los documentos): quedan «pendientes de validar» por dirección.
-- Quien tiene alcance «todo» los ve y los valida; cada trabajador solo ve sus contratos ya validados.
alter table public.tr_contratos add column if not exists pendiente_validar boolean not null default false;
alter table public.tr_contratos add column if not exists validado_por uuid references public.profiles(id);
alter table public.tr_contratos add column if not exists validado_el timestamptz;

drop policy if exists leer on public.tr_contratos;
create policy leer on public.tr_contratos for select to authenticated
  using (public.perm_ve('tr_contrato') or (profile_id = auth.uid() and public.perm_alcance('tr_contrato') is not null and not pendiente_validar));
