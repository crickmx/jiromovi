-- ═══════════════════════════════════════════════════════════════════════════
-- Control de Asistencia — jornadas y días laborales relacionados con los
-- módulos existentes: configuracion_jornada (jornada laboral global) y
-- dias_no_habiles (festivos/excepciones).
-- Elimina el catálogo propio asist_horarios.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) Quitar el horario propio del perfil y el catálogo asist_horarios
ALTER TABLE public.asist_perfiles DROP CONSTRAINT IF EXISTS asist_perfiles_horario_id_fkey;
ALTER TABLE public.asist_perfiles DROP COLUMN IF EXISTS horario_id;
DROP TABLE IF EXISTS public.asist_horarios CASCADE;

-- 2) Helper: ¿es día laboral? (L–V y no marcado en dias_no_habiles como cerrado)
CREATE OR REPLACE FUNCTION public.asist_es_dia_habil(p_fecha date)
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT extract(isodow FROM p_fecha) < 6
     AND NOT EXISTS (
       SELECT 1 FROM public.dias_no_habiles d
        WHERE d.fecha = p_fecha AND d.activo AND NOT d.es_media_jornada
     );
$$;
GRANT EXECUTE ON FUNCTION public.asist_es_dia_habil(date) TO authenticated, service_role;

-- 3) asist_marcar: snapshot de la jornada laboral GLOBAL (configuracion_jornada)
CREATE OR REPLACE FUNCTION public.asist_marcar(
  p_tipo text,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_precision integer DEFAULT NULL,
  p_origen text DEFAULT 'web'
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perfil public.asist_perfiles%ROWTYPE;
  v_jornada public.asist_jornadas%ROWTYPE;
  v_jcfg jsonb;
  v_of public.oficinas%ROWTYPE;
  v_rs public.asist_razones_sociales%ROWTYPE;
  v_dentro boolean := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_SESION');
  END IF;

  SELECT * INTO v_perfil FROM public.asist_perfiles WHERE usuario_id = v_uid;
  IF NOT FOUND OR NOT v_perfil.activo THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERFIL', 'mensaje', 'El control de asistencia no está activo para tu cuenta.');
  END IF;

  IF v_perfil.sede_id IS NOT NULL THEN
    SELECT * INTO v_of FROM public.oficinas WHERE id = v_perfil.sede_id;
  END IF;

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND v_of.ubicacion_lat IS NOT NULL AND v_of.ubicacion_lng IS NOT NULL THEN
    v_dentro := public.asist_haversine(
      p_lat, p_lng,
      v_of.ubicacion_lat::double precision, v_of.ubicacion_lng::double precision
    ) <= coalesce(v_perfil.radio_m, 150);
  END IF;

  -- Jornada laboral vigente (global)
  SELECT to_jsonb(c) - 'id' - 'updated_at' - 'actualizado_por' INTO v_jcfg
    FROM public.configuracion_jornada c LIMIT 1;

  IF p_tipo = 'entrada' THEN
    SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = v_uid AND estado = 'abierta' LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', 'JORNADA_ABIERTA',
        'mensaje', 'Ya tienes una jornada abierta desde las ' ||
          to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI'),
        'jornada', to_jsonb(v_jornada));
    END IF;

    SELECT * INTO v_rs FROM public.asist_razones_sociales WHERE id = v_perfil.razon_social_id;

    INSERT INTO public.asist_jornadas (
      usuario_id, razon_social_id, razon_social_nombre, modalidad,
      sede_id, sede_nombre, horario_snapshot, entrada_at, estado)
    VALUES (
      v_uid, v_perfil.razon_social_id, v_rs.nombre, v_perfil.modalidad,
      v_perfil.sede_id, v_of.nombre, v_jcfg, now(), 'abierta')
    RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, registrado_por)
    VALUES (v_jornada.id, v_uid, 'entrada', p_origen, p_lat, p_lng, p_precision, v_dentro, v_uid);

    IF v_dentro IS FALSE THEN
      INSERT INTO public.asist_incidencias (usuario_id, jornada_id, tipo, severidad, descripcion)
      VALUES (v_uid, v_jornada.id, 'fuera_de_sede', 'media', 'Entrada registrada fuera del radio de la oficina.');
    END IF;

    RETURN jsonb_build_object('ok', true, 'accion', 'entrada',
      'mensaje', 'Entrada registrada ' || to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI'),
      'folio', v_jornada.folio, 'dentro_sede', v_dentro, 'jornada', to_jsonb(v_jornada));

  ELSIF p_tipo = 'salida' THEN
    SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = v_uid AND estado = 'abierta' LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.asist_incidencias (usuario_id, tipo, severidad, descripcion)
      VALUES (v_uid, 'salida_sin_entrada', 'alta', 'Se intentó registrar una salida sin una jornada abierta.');
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_JORNADA',
        'mensaje', 'No hay una jornada abierta. Se creó una incidencia.');
    END IF;

    UPDATE public.asist_jornadas SET salida_at = now(), estado = 'cerrada' WHERE id = v_jornada.id
      RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, registrado_por)
    VALUES (v_jornada.id, v_uid, 'salida', p_origen, p_lat, p_lng, p_precision, v_dentro, v_uid);

    RETURN jsonb_build_object('ok', true, 'accion', 'salida',
      'mensaje', 'Salida registrada ' || to_char(v_jornada.salida_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI'),
      'folio', v_jornada.folio, 'jornada', to_jsonb(v_jornada));
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'TIPO_INVALIDO');
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.asist_marcar(text, double precision, double precision, integer, text) TO authenticated, service_role;

-- 4) asist_guardar_perfil: sin horario propio (usa la jornada global)
DROP FUNCTION IF EXISTS public.asist_guardar_perfil(uuid, boolean, uuid, text, uuid, uuid, text, boolean, text, integer);
DROP FUNCTION IF EXISTS public.asist_guardar_perfil(uuid, boolean, uuid, text, uuid, uuid, text, boolean, text);
CREATE OR REPLACE FUNCTION public.asist_guardar_perfil(
  p_usuario_id uuid,
  p_activo boolean,
  p_razon_social_id uuid DEFAULT NULL,
  p_modalidad text DEFAULT 'fijo',
  p_sede_id uuid DEFAULT NULL,
  p_whatsapp_numero text DEFAULT NULL,
  p_requiere_ubicacion boolean DEFAULT true,
  p_notas text DEFAULT NULL,
  p_radio_m integer DEFAULT 150
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid();
BEGIN
  IF NOT public.asist_es_rrhh() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
  END IF;

  INSERT INTO public.asist_perfiles AS ap (
    usuario_id, activo, razon_social_id, modalidad, sede_id,
    whatsapp_numero, requiere_ubicacion, radio_m, notas, actualizado_por, updated_at)
  VALUES (
    p_usuario_id, p_activo, p_razon_social_id, coalesce(p_modalidad,'fijo'), p_sede_id,
    p_whatsapp_numero, coalesce(p_requiere_ubicacion,true), coalesce(p_radio_m,150), p_notas, v_actor, now())
  ON CONFLICT (usuario_id) DO UPDATE SET
    activo = EXCLUDED.activo,
    razon_social_id = EXCLUDED.razon_social_id,
    modalidad = EXCLUDED.modalidad,
    sede_id = EXCLUDED.sede_id,
    whatsapp_numero = EXCLUDED.whatsapp_numero,
    requiere_ubicacion = EXCLUDED.requiere_ubicacion,
    radio_m = EXCLUDED.radio_m,
    notas = EXCLUDED.notas,
    actualizado_por = v_actor,
    updated_at = now();

  IF p_activo THEN
    IF NOT EXISTS (SELECT 1 FROM public.module_visibility
                    WHERE module_key = '/asistencia' AND target_type = 'user' AND target_value = p_usuario_id::text) THEN
      INSERT INTO public.module_visibility (module_key, target_type, target_value, visible)
      VALUES ('/asistencia', 'user', p_usuario_id::text, true);
    ELSE
      UPDATE public.module_visibility SET visible = true, updated_at = now()
       WHERE module_key = '/asistencia' AND target_type = 'user' AND target_value = p_usuario_id::text;
    END IF;
  ELSE
    DELETE FROM public.module_visibility
     WHERE module_key = '/asistencia' AND target_type = 'user' AND target_value = p_usuario_id::text;
  END IF;

  INSERT INTO public.asist_audit (usuario_id, actor_id, accion, detalle)
  VALUES (p_usuario_id, v_actor,
          CASE WHEN p_activo THEN 'perfil_activado' ELSE 'perfil_desactivado' END,
          jsonb_build_object('modalidad', p_modalidad, 'razon_social_id', p_razon_social_id, 'sede_id', p_sede_id));

  RETURN jsonb_build_object('ok', true);
END $$;
GRANT EXECUTE ON FUNCTION public.asist_guardar_perfil(uuid, boolean, uuid, text, uuid, text, boolean, text, integer) TO authenticated, service_role;
