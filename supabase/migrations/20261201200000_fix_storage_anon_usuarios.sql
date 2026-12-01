-- Corrige "permission denied for table usuarios" al subir la foto del alta pública.
--
-- Causa: las tres políticas del bucket 'bug-reports-digest' estaban concedidas a
-- `public` (que incluye a `anon`) y su expresión consulta `public.usuarios`. `anon`
-- no tiene NINGÚN privilegio sobre `usuarios` (y `authenticated` solo a nivel de
-- columna), así que Postgres fallaba al planear CUALQUIER operación de `anon` sobre
-- `storage.objects` con "permission denied for table usuarios", aunque la política
-- fuera de otro bucket. Eso tumbaba la subida anónima de la foto en /registro-personal.
--
-- 1) Las políticas del digest son de Administrador: van a `authenticated`.
-- 2) El alta pública sube la foto como anónimo al bucket público 'avatars', que solo
--    tenía política de INSERT para `authenticated`.

begin;

drop policy if exists "Admins pueden leer el digest de reportes de bug" on storage.objects;
create policy "Admins pueden leer el digest de reportes de bug" on storage.objects
  for select to authenticated
  using (bucket_id = 'bug-reports-digest'::text and exists (
    select 1 from usuarios
    where usuarios.id = auth.uid() and usuarios.rol = 'Administrador'::text));

drop policy if exists "Admins pueden subir el digest de reportes de bug" on storage.objects;
create policy "Admins pueden subir el digest de reportes de bug" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'bug-reports-digest'::text and exists (
    select 1 from usuarios
    where usuarios.id = auth.uid() and usuarios.rol = 'Administrador'::text));

drop policy if exists "Admins pueden actualizar el digest de reportes de bug" on storage.objects;
create policy "Admins pueden actualizar el digest de reportes de bug" on storage.objects
  for update to authenticated
  using (bucket_id = 'bug-reports-digest'::text and exists (
    select 1 from usuarios
    where usuarios.id = auth.uid() and usuarios.rol = 'Administrador'::text));

drop policy if exists "Publico puede subir avatares del alta" on storage.objects;
create policy "Publico puede subir avatares del alta" on storage.objects
  for insert to public
  with check (bucket_id = 'avatars'::text);

drop policy if exists "Publico puede actualizar avatares del alta" on storage.objects;
create policy "Publico puede actualizar avatares del alta" on storage.objects
  for update to public
  using (bucket_id = 'avatars'::text)
  with check (bucket_id = 'avatars'::text);

commit;
