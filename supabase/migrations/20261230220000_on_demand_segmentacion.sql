-- On Demand: público por rol y oficina, como Comunicados (las selecciones se suman).
alter table public.seguros_lessons add column if not exists roles_asignados jsonb not null default '[]'::jsonb;

-- Sin roles ni oficinas la lección es de todos; si no, basta cumplir una regla.
create or replace function public.leccion_dirigida_a_mi(p_roles jsonb, p_oficinas jsonb)
returns boolean language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  with s as (
    select case when jsonb_typeof(p_roles) = 'array' then p_roles else '[]'::jsonb end as roles,
           case when jsonb_typeof(p_oficinas) = 'array' then p_oficinas else '[]'::jsonb end as oficinas
  )
  select (s.roles = '[]'::jsonb and s.oficinas = '[]'::jsonb)
    or exists (
      select 1 from usuarios u
      where u.id = auth.uid() and (s.roles ? u.rol or s.oficinas ? u.oficina_id::text)
    )
  from s;
$$;
revoke all on function public.leccion_dirigida_a_mi(jsonb, jsonb) from public;
grant execute on function public.leccion_dirigida_a_mi(jsonb, jsonb) to anon, authenticated, service_role;

-- Administradores y gestores del módulo siguen viendo todo por su política ALL.
drop policy if exists "Allow anonymous read all lessons" on public.seguros_lessons;
create policy "Allow anonymous read all lessons" on public.seguros_lessons
  for select to anon using (public.leccion_dirigida_a_mi(roles_asignados, oficinas_asignadas));

drop policy if exists "Authenticated users can view lessons" on public.seguros_lessons;
create policy "Authenticated users can view lessons" on public.seguros_lessons
  for select to authenticated
  using (
    creado_por = (select auth.uid())
    or (select public.usuario_tiene_rol(array['Administrador'::text]))
    or public.leccion_dirigida_a_mi(roles_asignados, oficinas_asignadas)
  );

-- Los documentos y transcripciones siguen la visibilidad de su lección.
drop policy if exists "All users can view lesson documents" on public.seguros_lesson_documents;
create policy "All users can view lesson documents" on public.seguros_lesson_documents
  for select to authenticated
  using (exists (select 1 from public.seguros_lessons l where l.id = lesson_id));
