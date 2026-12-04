-- ═══════════════════════════════════════════════════════════════════════════
-- Control de Asistencia — comandos por WhatsApp (canal corporativo Wazzup)
-- - Refactor: asist_marcar_core(uid, ...) reutilizable por web (auth.uid) y WhatsApp.
-- - asist_resolver_usuario_telefono(telefono): empleado por número verificado.
-- - asist_comando_whatsapp(telefono, texto, message_id): procesa JORNADA <accion>.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Core de marcaje (sin auth.uid; el llamador resuelve el usuario) ─────────
CREATE OR REPLACE FUNCTION public.asist_marcar_core(
  p_uid uuid,
  p_tipo text,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_precision integer DEFAULT NULL,
  p_origen text DEFAULT 'web',
  p_message_id text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_perfil public.asist_perfiles%ROWTYPE;
  v_jornada public.asist_jornadas%ROWTYPE;
  v_jcfg jsonb;
  v_of public.oficinas%ROWTYPE;
  v_rs public.asist_razones_sociales%ROWTYPE;
  v_dentro boolean := NULL;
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

  IF v_perfil.sede_id IS NOT NULL THEN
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
      v_perfil.sede_id, v_of.nombre, v_jcfg, now(), 'abierta')
    RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, message_id, registrado_por)
    VALUES (v_jornada.id, p_uid, 'entrada', p_origen, p_lat, p_lng, p_precision, v_dentro, p_message_id, p_uid);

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

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, message_id, registrado_por)
    VALUES (v_jornada.id, p_uid, 'salida', p_origen, p_lat, p_lng, p_precision, v_dentro, p_message_id, p_uid);

    RETURN jsonb_build_object('ok', true, 'accion', 'salida',
      'mensaje', 'Salida registrada ' || to_char(v_jornada.salida_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') || '. Folio ' || v_jornada.folio,
      'folio', v_jornada.folio);

  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'TIPO_INVALIDO');
  END IF;
END $$;

-- ── asist_marcar (web) ahora delega en el core ──────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_marcar(
  p_tipo text,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_precision integer DEFAULT NULL,
  p_origen text DEFAULT 'web'
) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.asist_marcar_core(auth.uid(), p_tipo, p_lat, p_lng, p_precision, p_origen, NULL);
$$;
GRANT EXECUTE ON FUNCTION public.asist_marcar(text, double precision, double precision, integer, text) TO authenticated, service_role;

-- ── Resolver empleado por teléfono (perfil verificado > celular del usuario) ─
CREATE OR REPLACE FUNCTION public.asist_resolver_usuario_telefono(p_telefono text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT right(regexp_replace(coalesce(p_telefono,''), '\D', '', 'g'), 10) AS last10)
  SELECT usuario_id FROM public.asist_perfiles, d
   WHERE whatsapp_numero IS NOT NULL
     AND right(regexp_replace(whatsapp_numero, '\D', '', 'g'), 10) = d.last10
     AND length(d.last10) = 10
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.asist_resolver_usuario_por_celular(p_telefono text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT right(regexp_replace(coalesce(p_telefono,''), '\D', '', 'g'), 10) AS last10)
  SELECT id FROM public.usuarios, d
   WHERE activo
     AND length(d.last10) = 10
     AND ( right(regexp_replace(coalesce(celular_laboral,''),  '\D', '', 'g'), 10) = d.last10
        OR right(regexp_replace(coalesce(celular_personal,''), '\D', '', 'g'), 10) = d.last10 )
   LIMIT 1;
$$;

-- ── Comando WhatsApp: procesa "JORNADA <accion>" ────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_comando_whatsapp(
  p_telefono text,
  p_texto text,
  p_message_id text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_norm text;
  v_cmd text;
  v_uid uuid;
  v_perfil public.asist_perfiles%ROWTYPE;
  v_of public.oficinas%ROWTYPE;
  v_jornada public.asist_jornadas%ROWTYPE;
  v_jcfg public.configuracion_jornada%ROWTYPE;
  v_res jsonb;
  v_pwa text := 'https://beta.movi.digital/asistencia';
  v_ayuda text := E'Comandos disponibles:\n' ||
    E'• JORNADA ENTRADA — iniciar tu jornada\n' ||
    E'• JORNADA SALIDA — finalizar tu jornada\n' ||
    E'• JORNADA ESTADO — ver si tienes una jornada abierta\n' ||
    E'• JORNADA HORARIO — consultar tu horario vigente\n' ||
    E'• JORNADA CORRECCION — reportar una marca faltante\n' ||
    E'• JORNADA AYUDA — mostrar esta ayuda\n' ||
    E'Puedes marcar también desde la app: ' || v_pwa;
BEGIN
  -- Normaliza: mayúsculas, sin acentos, espacios colapsados
  v_norm := upper(translate(coalesce(p_texto,''),
    'áéíóúÁÉÍÓÚüÜñÑ', 'aeiouAEIOUuUnN'));
  v_norm := btrim(regexp_replace(v_norm, '\s+', ' ', 'g'));

  IF v_norm !~ '^JORNADA(\s|$)' THEN
    RETURN jsonb_build_object('gestionado', false);
  END IF;

  v_cmd := btrim(substr(v_norm, 8)); -- quita "JORNADA"

  v_uid := public.asist_resolver_usuario_telefono(p_telefono);
  IF v_uid IS NULL THEN
    v_uid := public.asist_resolver_usuario_por_celular(p_telefono);
  END IF;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('gestionado', true,
      'responder', 'No reconozco este número para el control de asistencia. Pide a Recursos Humanos que registren tu número en tu perfil de asistencias.');
  END IF;

  SELECT * INTO v_perfil FROM public.asist_perfiles WHERE usuario_id = v_uid;
  IF NOT FOUND OR NOT v_perfil.activo THEN
    RETURN jsonb_build_object('gestionado', true,
      'responder', 'Tu control de asistencia aún no está activo. Contacta a Recursos Humanos.');
  END IF;

  SELECT * INTO v_jcfg FROM public.configuracion_jornada LIMIT 1;
  IF v_perfil.sede_id IS NOT NULL THEN
    SELECT * INTO v_of FROM public.oficinas WHERE id = v_perfil.sede_id;
  END IF;

  CASE v_cmd
    WHEN 'ENTRADA' THEN
      v_res := public.asist_marcar_core(v_uid, 'entrada', NULL, NULL, NULL, 'whatsapp', p_message_id);
      RETURN jsonb_build_object('gestionado', true, 'responder', coalesce(v_res->>'mensaje', 'Listo.'));
    WHEN 'SALIDA' THEN
      v_res := public.asist_marcar_core(v_uid, 'salida', NULL, NULL, NULL, 'whatsapp', p_message_id);
      RETURN jsonb_build_object('gestionado', true, 'responder', coalesce(v_res->>'mensaje', 'Listo.'));
    WHEN 'ESTADO' THEN
      SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = v_uid AND estado = 'abierta' LIMIT 1;
      IF FOUND THEN
        RETURN jsonb_build_object('gestionado', true, 'responder',
          'Jornada abierta desde las ' || to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') ||
          '. Folio ' || v_jornada.folio || '. Envía JORNADA SALIDA para cerrarla.');
      ELSE
        RETURN jsonb_build_object('gestionado', true, 'responder',
          'No tienes una jornada abierta. Envía JORNADA ENTRADA para iniciar.');
      END IF;
    WHEN 'HORARIO' THEN
      RETURN jsonb_build_object('gestionado', true, 'responder',
        'Tu jornada: ' || coalesce(to_char(v_jcfg.hora_inicio, 'HH24:MI'), '--:--') || '–' || coalesce(to_char(v_jcfg.hora_fin, 'HH24:MI'), '--:--') ||
        coalesce(' (' || v_jcfg.horas_productivas_dia || ' h productivas)', '') || E'.\n' ||
        'Modalidad: ' || CASE v_perfil.modalidad WHEN 'fijo' THEN 'Fijo (en sede)' WHEN 'remoto' THEN 'Remoto' WHEN 'hibrido' THEN 'Híbrido' ELSE v_perfil.modalidad END ||
        coalesce(E'.\nSede: ' || v_of.nombre, '') || E'.\nLos días no laborables se toman del calendario de Días No Hábiles.');
    WHEN 'AYUDA' THEN
      RETURN jsonb_build_object('gestionado', true, 'responder', v_ayuda);
    WHEN 'CORRECCION' THEN
      RETURN jsonb_build_object('gestionado', true, 'responder',
        'Para reportar una marca faltante o corregir una hora, entra a la app: ' || v_pwa ||
        E'\nAhí puedes solicitar la corrección y Recursos Humanos la revisa.');
    ELSE
      RETURN jsonb_build_object('gestionado', true, 'responder',
        E'No reconocí ese comando de JORNADA.\n\n' || v_ayuda);
  END CASE;
END $$;

GRANT EXECUTE ON FUNCTION public.asist_marcar_core(uuid, text, double precision, double precision, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.asist_resolver_usuario_telefono(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.asist_resolver_usuario_por_celular(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.asist_comando_whatsapp(text, text, text) TO service_role;
