-- Endurecimiento del Control de Asistencia (anti-fraude)
-- 1) columnas de auditoría
alter table public.asist_eventos add column if not exists ip text;
alter table public.asist_eventos add column if not exists user_agent text;
alter table public.asist_incidencias add column if not exists resuelto_at timestamptz;

-- 2) resuelto_at siempre con la hora del servidor
create or replace function public.asist_incidencia_resuelto_at()
returns trigger language plpgsql as $$
begin
  if new.estado in ('resuelta','descartada') and old.estado is distinct from new.estado then
    new.resuelto_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_asist_inc_resuelto on public.asist_incidencias;
create trigger trg_asist_inc_resuelto before update on public.asist_incidencias
  for each row execute function public.asist_incidencia_resuelto_at();

-- 3) función de marcaje endurecida (auditoría + ubicación obligatoria + anti-ráfaga; hora del servidor)
CREATE OR REPLACE FUNCTION public.asist_marcar_core(p_uid uuid, p_tipo text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_precision integer DEFAULT NULL::integer, p_origen text DEFAULT 'web'::text, p_message_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_perfil public.asist_perfiles%ROWTYPE;
  v_jornada public.asist_jornadas%ROWTYPE;
  v_jcfg jsonb;
  v_of public.oficinas%ROWTYPE;
  v_rs public.asist_razones_sociales%ROWTYPE;
  v_dentro boolean := NULL;
  v_headers jsonb;
  v_ip text;
  v_ua text;
  v_ultimo timestamptz;
BEGIN
  IF p_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_SESION');
  END IF;

  -- Idempotencia: el mismo mensaje de WhatsApp no crea dos marcas
  IF p_message_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.asist_eventos WHERE message_id = p_message_id) THEN
    RETURN jsonb_build_object('ok', true, 'duplicado', true, 'mensaje', 'Ese marcaje ya había quedado registrado.');
  END IF;

  SELECT * INTO v_perfil FROM public.asist_perfiles WHERE usuario_id = p_uid;
  IF NOT FOUND OR NOT v_perfil.activo THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERFIL', 'mensaje', 'El control de asistencia no está activo para tu cuenta. Contacta a Recursos Humanos.');
  END IF;

  -- Contexto de auditoría: PostgREST expone las cabeceras de la request.
  BEGIN
    v_headers := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN v_headers := NULL; END;
  IF v_headers IS NOT NULL THEN
    v_ip := coalesce(v_headers->>'x-forwarded-for', v_headers->>'x-real-ip');
    IF v_ip IS NOT NULL THEN v_ip := btrim(split_part(v_ip, ',', 1)); END IF;
    v_ua := left(coalesce(v_headers->>'user-agent', ''), 300);
  END IF;

  -- Anti-ráfaga: no permitir dos marcas del mismo tipo muy seguidas (evita toggles para inflar horas).
  SELECT max(ocurrido_at) INTO v_ultimo FROM public.asist_eventos
   WHERE usuario_id = p_uid AND tipo = p_tipo AND ocurrido_at > now() - interval '2 minutes';
  IF v_ultimo IS NOT NULL AND now() - v_ultimo < interval '30 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DEMASIADO_PRONTO',
      'mensaje', 'Ya registraste una ' || p_tipo || ' hace unos segundos. Espera un momento antes de reintentar.');
  END IF;

  -- Ubicación obligatoria en la web cuando el perfil la exige (no se puede saltar llamando al RPC).
  IF p_origen = 'web' AND v_perfil.requiere_ubicacion AND v_perfil.modalidad <> 'remoto'
     AND (p_lat IS NULL OR p_lng IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'UBICACION_REQUERIDA',
      'mensaje', 'Debes permitir el acceso a tu ubicación para registrar la marca.');
  END IF;

  -- La oficina se toma del perfil del usuario (dato existente); sede_id queda de respaldo.
  SELECT o.* INTO v_of
    FROM public.usuarios u JOIN public.oficinas o ON o.id = u.oficina_id
   WHERE u.id = p_uid;
  IF NOT FOUND AND v_perfil.sede_id IS NOT NULL THEN
    SELECT * INTO v_of FROM public.oficinas WHERE id = v_perfil.sede_id;
  END IF;

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND v_of.ubicacion_lat IS NOT NULL AND v_of.ubicacion_lng IS NOT NULL THEN
    v_dentro := public.asist_haversine(
      p_lat, p_lng,
      v_of.ubicacion_lat::double precision, v_of.ubicacion_lng::double precision
    ) <= coalesce(v_perfil.radio_m, 150);
  END IF;

  SELECT to_jsonb(c) - 'id' - 'updated_at' - 'actualizado_por' INTO v_jcfg
    FROM public.configuracion_jornada c LIMIT 1;

  IF p_tipo = 'entrada' THEN
    SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = p_uid AND estado = 'abierta' LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', 'JORNADA_ABIERTA',
        'mensaje', 'Ya tienes una jornada abierta desde las ' ||
          to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') || '.');
    END IF;

    SELECT * INTO v_rs FROM public.asist_razones_sociales WHERE id = v_perfil.razon_social_id;

    INSERT INTO public.asist_jornadas (
      usuario_id, razon_social_id, razon_social_nombre, modalidad,
      sede_id, sede_nombre, horario_snapshot, entrada_at, estado)
    VALUES (
      p_uid, v_perfil.razon_social_id, v_rs.nombre, v_perfil.modalidad,
      v_of.id, v_of.nombre, v_jcfg, now(), 'abierta')
    RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, message_id, registrado_por, ip, user_agent)
    VALUES (v_jornada.id, p_uid, 'entrada', p_origen, p_lat, p_lng, p_precision, v_dentro, p_message_id, p_uid, v_ip, v_ua);

    IF v_dentro IS FALSE THEN
      INSERT INTO public.asist_incidencias (usuario_id, jornada_id, tipo, severidad, descripcion)
      VALUES (p_uid, v_jornada.id, 'fuera_de_sede', 'media', 'Entrada registrada fuera del radio de la oficina.');
    END IF;

    RETURN jsonb_build_object('ok', true, 'accion', 'entrada',
      'mensaje', 'Entrada registrada ' || to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') || '. Folio ' || v_jornada.folio,
      'folio', v_jornada.folio, 'dentro_sede', v_dentro);

  ELSIF p_tipo = 'salida' THEN
    SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = p_uid AND estado = 'abierta' LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.asist_incidencias (usuario_id, tipo, severidad, descripcion)
      VALUES (p_uid, 'salida_sin_entrada', 'alta', 'Se intentó registrar una salida por WhatsApp sin una jornada abierta.');
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_JORNADA',
        'mensaje', 'No tienes una jornada abierta. Envía JORNADA ENTRADA para iniciarla, o JORNADA CORRECCION si te faltó marcar.');
    END IF;

    UPDATE public.asist_jornadas SET salida_at = now(), estado = 'cerrada' WHERE id = v_jornada.id
      RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, message_id, registrado_por, ip, user_agent)
    VALUES (v_jornada.id, p_uid, 'salida', p_origen, p_lat, p_lng, p_precision, v_dentro, p_message_id, p_uid, v_ip, v_ua);

    RETURN jsonb_build_object('ok', true, 'accion', 'salida',
      'mensaje', 'Salida registrada ' || to_char(v_jornada.salida_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') || '. Folio ' || v_jornada.folio,
      'folio', v_jornada.folio);

  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'TIPO_INVALIDO');
  END IF;
END $function$;

-- 4) Cerrar funciones internas: solo service_role (antes ejecutables por cualquier usuario con sesión)
revoke execute on function public.asist_marcar_core(uuid,text,double precision,double precision,integer,text,text) from public, anon, authenticated;
revoke execute on function public.asist_comando_whatsapp(text,text,text) from public, anon, authenticated;
revoke execute on function public.asist_resolver_usuario_telefono(text) from public, anon, authenticated;
revoke execute on function public.asist_resolver_usuario_por_celular(text) from public, anon, authenticated;
grant execute on function public.asist_marcar_core(uuid,text,double precision,double precision,integer,text,text) to service_role;
grant execute on function public.asist_comando_whatsapp(text,text,text) to service_role;
grant execute on function public.asist_resolver_usuario_telefono(text) to service_role;
grant execute on function public.asist_resolver_usuario_por_celular(text) to service_role;


-- 5) Hora del servidor (autoritativa) expuesta al cliente
create or replace function public.asist_hora_servidor() returns timestamptz
language sql stable as $$ select now(); $$;
revoke execute on function public.asist_hora_servidor() from public, anon;
grant execute on function public.asist_hora_servidor() to authenticated, service_role;
