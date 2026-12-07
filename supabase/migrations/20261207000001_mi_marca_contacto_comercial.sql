-- Mi Marca: nombre en Formato Propio (Mayúsculas y minúsculas) y contacto
-- comercial (correo y WhatsApp) para la página pública (/<slug>).
--
-- El contacto comercial vive SOLO en user_web_pages, así que el registro
-- interno del usuario (usuarios.email_laboral / celular_laboral, que usan
-- trámites, avisos y el CRM) queda intacto. La página pública usa el valor
-- comercial si está puesto y, si no, cae al laboral de siempre.

begin;

-- 1) Contacto comercial por página web de usuario (nullable: sin valor = usa el laboral).
alter table public.user_web_pages
  add column if not exists email_comercial    text,
  add column if not exists whatsapp_comercial text;

comment on column public.user_web_pages.email_comercial is
  'Correo que se muestra en la página pública del asesor. No reemplaza usuarios.email_laboral.';
comment on column public.user_web_pages.whatsapp_comercial is
  'WhatsApp/celular que se muestra en la página pública del asesor. No reemplaza usuarios.celular_laboral.';

-- 2) Normalizador de nombres propios (formato Título) consciente del español:
--    "JUAN PÉREZ DE LA CRUZ" -> "Juan Pérez de la Cruz".
create or replace function public.titulo_persona(p_texto text)
 returns text
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
declare
  v_palabras   text[];
  v_salida     text[] := '{}';
  v_palabra    text;
  v_i          int;
  v_particulas text[] := array[
    'de','del','la','las','los','y','e','da','das','do','dos',
    'van','von','der','den','san','santa','mc','mac','le','di','du'
  ];
begin
  if p_texto is null or btrim(p_texto) = '' then
    return p_texto;
  end if;

  v_palabras := string_to_array(regexp_replace(btrim(p_texto), '\s+', ' ', 'g'), ' ');

  for v_i in 1..array_length(v_palabras, 1) loop
    v_palabra := lower(v_palabras[v_i]);
    if v_i > 1 and v_palabra = any (v_particulas) then
      -- Partícula (de, la, y, san…) en minúscula, salvo al inicio del nombre.
      v_salida := v_salida || v_palabra;
    else
      v_salida := v_salida || (upper(left(v_palabra, 1)) || substr(v_palabra, 2));
    end if;
  end loop;

  return array_to_string(v_salida, ' ');
end;
$function$;

comment on function public.titulo_persona(text) is
  'Devuelve el texto en Formato Propio (mayúscula inicial, resto minúscula) respetando partículas del español.';

-- 3) RPC de la página pública: nombre normalizado + contacto comercial con
--    respaldo al laboral. Mismo nombre, mismos argumentos y mismo RETURNS json.
create or replace function public.get_public_web_page_by_slug(p_slug text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_user_id uuid;
v_user_record record;
v_config record;
v_office_record record;
v_result json;
v_insurers json;
v_form_links json;
v_form_templates json;
v_has_featured boolean;
v_user_name text;
v_links_exist boolean;
BEGIN
-- Find user by web_slug
SELECT id, nombre, apellidos, nombre_publico, email_laboral,
celular_laboral, mi_logotipo_url, imagen_perfil_url, oficina_id
INTO v_user_record
FROM usuarios
WHERE web_slug = p_slug
AND activo = true
AND (deleted_at IS NULL)
LIMIT 1;

IF v_user_record.id IS NULL THEN
RETURN NULL;
END IF;

v_user_id := v_user_record.id;

-- Build user display name (normalizado a Formato Propio)
v_user_name := public.titulo_persona(COALESCE(
NULLIF(TRIM(v_user_record.nombre_publico), ''),
TRIM(COALESCE(v_user_record.nombre, '') || ' ' || COALESCE(v_user_record.apellidos, ''))
));

-- Get office info
IF v_user_record.oficina_id IS NOT NULL THEN
SELECT nombre, logo_url
INTO v_office_record
FROM oficinas
WHERE id = v_user_record.oficina_id
LIMIT 1;
END IF;

-- Ensure shared links exist for this user (lazy provision)
SELECT EXISTS(
SELECT 1 FROM shared_quote_form_links
WHERE agent_id = v_user_id AND status = 'active'
LIMIT 1
) INTO v_links_exist;

IF NOT v_links_exist THEN
PERFORM provision_shared_links_for_user(v_user_id);
END IF;

-- Get web page config
SELECT *
INTO v_config
FROM user_web_pages
WHERE user_id = v_user_id
LIMIT 1;

-- Check if user has configured any featured forms
SELECT EXISTS(
SELECT 1 FROM user_web_featured_forms WHERE user_id = v_user_id
) INTO v_has_featured;

-- Get all active form templates with featured status AND public_url from shared links
SELECT COALESCE(json_agg(
json_build_object(
'id', qft.id,
'form_type', qft.form_type,
'title', qft.title,
'category', qft.category,
'icon', qft.icon,
'slug', qft.slug,
'public_url', sqfl.public_url,
'link_slug', sqfl.slug,
'is_featured', CASE
WHEN v_has_featured THEN (uwff.id IS NOT NULL)
ELSE (qft.form_type IN ('auto_individual', 'vida_individual', 'gmm_individual', 'hogar_casa_habitacion', 'accidentes_personales_individual', 'empresa_paquete'))
END,
'featured_order', CASE
WHEN v_has_featured THEN COALESCE(uwff.featured_order, 999)
ELSE CASE qft.form_type
WHEN 'auto_individual' THEN 1
WHEN 'vida_individual' THEN 2
WHEN 'gmm_individual' THEN 3
WHEN 'hogar_casa_habitacion' THEN 4
WHEN 'accidentes_personales_individual' THEN 5
WHEN 'empresa_paquete' THEN 6
ELSE 999
END
END
) ORDER BY
CASE
WHEN v_has_featured THEN COALESCE(uwff.featured_order, 999)
ELSE CASE qft.form_type
WHEN 'auto_individual' THEN 1
WHEN 'vida_individual' THEN 2
WHEN 'gmm_individual' THEN 3
WHEN 'hogar_casa_habitacion' THEN 4
WHEN 'accidentes_personales_individual' THEN 5
WHEN 'empresa_paquete' THEN 6
ELSE 999
END
END,
qft.category, qft.title
), '[]'::json)
INTO v_form_templates
FROM quote_form_templates qft
LEFT JOIN user_web_featured_forms uwff
ON uwff.form_template_id = qft.id AND uwff.user_id = v_user_id
LEFT JOIN shared_quote_form_links sqfl
ON sqfl.quote_form_template_id = qft.id AND sqfl.agent_id = v_user_id AND sqfl.status = 'active'
WHERE qft.is_active = true;

-- Get insurers
SELECT COALESCE(json_agg(
json_build_object(
'id', wpi.id,
'name', wpi.name,
'logo_url', wpi.logo_url
) ORDER BY wpi.name
), '[]'::json)
INTO v_insurers
FROM user_web_page_insurers uwpi
JOIN web_page_insurers wpi ON wpi.id = uwpi.insurer_id
WHERE uwpi.user_web_page_id = (SELECT id FROM user_web_pages WHERE user_id = v_user_id LIMIT 1);

-- Get active shared quote form links (for backward compat)
SELECT COALESCE(json_agg(
json_build_object(
'slug', sqfl.slug,
'form_title', sqfl.form_title,
'form_type', sqfl.form_type,
'form_slug', sqfl.form_slug,
'quote_form_template_id', sqfl.quote_form_template_id,
'featured_on_website', sqfl.featured_on_website,
'featured_order', sqfl.featured_order
) ORDER BY sqfl.created_at
), '[]'::json)
INTO v_form_links
FROM shared_quote_form_links sqfl
WHERE sqfl.agent_id = v_user_id
AND sqfl.status = 'active';

-- Build result
v_result := json_build_object(
'user', json_build_object(
'id', v_user_record.id,
'name', v_user_name,
'email', COALESCE(NULLIF(TRIM(v_config.email_comercial), ''), v_user_record.email_laboral),
'phone', COALESCE(NULLIF(TRIM(v_config.whatsapp_comercial), ''), v_user_record.celular_laboral),
'photo_url', v_user_record.imagen_perfil_url,
'logo_url', v_user_record.mi_logotipo_url,
'office', CASE
WHEN v_office_record.nombre IS NOT NULL THEN
json_build_object(
'name', v_office_record.nombre,
'logo_url', v_office_record.logo_url
)
ELSE NULL
END
),
'config', CASE WHEN v_config IS NOT NULL THEN
json_build_object(
'id', v_config.id,
'primary_color', v_config.primary_color,
'secondary_color', v_config.secondary_color,
'custom_text', v_config.custom_text,
'is_published', v_config.is_published
)
ELSE NULL END,
'insurers', v_insurers,
'form_links', v_form_links,
'form_templates', v_form_templates
);

RETURN v_result;
END;
$function$;

-- 4) Permisos del RPC (idénticos al baseline: es una página pública).
REVOKE ALL ON FUNCTION public.get_public_web_page_by_slug(p_slug text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_web_page_by_slug(p_slug text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_web_page_by_slug(p_slug text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_web_page_by_slug(p_slug text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_web_page_by_slug(p_slug text) TO service_role;

commit;
