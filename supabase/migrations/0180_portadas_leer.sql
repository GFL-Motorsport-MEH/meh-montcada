-- Fotos de portada (bucket «portadas»): para BORRAR un archivo, Storage necesita poder verlo (select). Sin esta política, al cambiar
-- o quitar una foto el archivo antiguo no se borraba (sin error visible). Lectura solo para quien ve la Biblioteca.
drop policy if exists "biblioteca ve portadas" on storage.objects;
create policy "biblioteca ve portadas" on storage.objects for select to authenticated
    using (bucket_id = 'portadas' and public.perm_ve('ac_biblioteca'));
