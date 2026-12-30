-- Aula Virtual: público por rol, oficina o persona (las selecciones se suman).

-- ¿El usuario de la sesión puede ver esta clase segmentada? SECURITY DEFINER
-- porque aula_eventos_permisos no es legible por un usuario normal.
create or replace function public.aula_tiene_permiso(p_evento uuid)
returns boolean language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select exists (
    select 1 from usuarios u
    where u.id = auth.uid() and (
      u.rol = 'Administrador'
      or (u.rol = 'Gerente' and tiene_permiso_admin_en_modulo(u.id, 'seguros_education'))
      or exists (select 1 from aula_evento_hosts h where h.evento_id = p_evento and h.usuario_id = u.id)
      or exists (
        select 1 from aula_eventos_permisos p
        where p.evento_id = p_evento
          and (p.todos is true or p.usuario_id = u.id or p.rol = u.rol or p.oficina_id = u.oficina_id)
      )
    )
  );
$$;

-- A quién se invita, se recuerda y se deja entrar. Solo para las edge functions.
create or replace function public.aula_audiencia(p_evento uuid)
returns table (usuario_id uuid) language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select u.id from usuarios u, aula_eventos e
  where e.id = p_evento
    and u.activo is true and u.deleted_at is null
    and u.rol in ('Agente', 'Empleado', 'Gerente', 'Administrador')
    and (
      e.visible_para_todos is true
      or exists (select 1 from aula_evento_hosts h where h.evento_id = e.id and h.usuario_id = u.id)
      or exists (
        select 1 from aula_eventos_permisos p
        where p.evento_id = e.id
          and (p.todos is true or p.usuario_id = u.id or p.rol = u.rol or p.oficina_id = u.oficina_id)
      )
    );
$$;

revoke all on function public.aula_tiene_permiso(uuid) from public, anon;
grant execute on function public.aula_tiene_permiso(uuid) to authenticated, service_role;
revoke all on function public.aula_audiencia(uuid) from public, anon, authenticated;
grant execute on function public.aula_audiencia(uuid) to service_role;

-- creado_por va directo en la política: el INSERT ... RETURNING lo necesita.
drop policy if exists "Usuarios pueden ver eventos autorizados" on public.aula_eventos;
create policy "Usuarios pueden ver eventos autorizados" on public.aula_eventos
  for select to authenticated
  using (visible_para_todos is true or creado_por = (select auth.uid()) or public.aula_tiene_permiso(id));

-- Un gerente que edita la clase necesita leer el público actual.
drop policy if exists "Gerentes pueden ver permisos" on public.aula_eventos_permisos;
create policy "Gerentes pueden ver permisos" on public.aula_eventos_permisos
  for select to authenticated
  using ((select public.usuario_tiene_rol(array['Gerente'::text])));
