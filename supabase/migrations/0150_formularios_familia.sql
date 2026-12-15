-- Familias de formularios (Camps, Fun Days, Encuestas, Gestión académica, Level test, Intensivos, Prematrículas):
-- solo sirven para ordenar y filtrar la lista en Academia > Formularios. La lista de familias vive en la app (formplantillas.js).
alter table public.ac_formularios add column if not exists familia text;
update public.ac_formularios set familia = 'Gestión académica' where slug = 'tutoria' and familia is null;
