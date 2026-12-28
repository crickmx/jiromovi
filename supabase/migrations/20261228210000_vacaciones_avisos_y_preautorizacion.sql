-- Vacaciones: aviso al solicitar y al resolver, y nadie se preautoriza a sí mismo.
CREATE OR REPLACE FUNCTION public.asist_vac_avisar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE
  v_nombre text; v_oficina uuid; v_fechas text; r record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.estado = OLD.estado THEN RETURN NEW; END IF;
  SELECT trim(nombre || ' ' || coalesce(apellidos, '')), oficina_id INTO v_nombre, v_oficina
    FROM usuarios WHERE id = NEW.usuario_id;
  v_fechas := 'del ' || to_char(NEW.fecha_inicio, 'DD/MM/YYYY') || ' al ' || to_char(NEW.fecha_fin, 'DD/MM/YYYY')
    || ' (' || NEW.dias_solicitados || ' día(s))';

  -- Gerente de la oficina (al solicitar) y quienes aprueban: administradores y RRHH.
  IF (TG_OP = 'INSERT' AND NEW.estado = 'pendiente') OR NEW.estado = 'preaprobado' THEN
    FOR r IN
      SELECT u.id,
             (u.rol = 'Administrador' OR public.tiene_permiso_admin_en_modulo(u.id, '/asistencia/rrhh')) AS aprueba
        FROM usuarios u
       WHERE u.activo AND NOT coalesce(u.is_deleted, false) AND u.id <> NEW.usuario_id
         AND (u.rol = 'Administrador'
              OR public.tiene_permiso_admin_en_modulo(u.id, '/asistencia/rrhh')
              OR (NEW.estado = 'pendiente' AND u.rol = 'Gerente' AND u.oficina_id = v_oficina))
    LOOP
      BEGIN
        PERFORM public.enviar_notificacion_individual(
          r.id,
          CASE WHEN NEW.estado = 'preaprobado' THEN 'Vacaciones preautorizadas' ELSE 'Solicitud de vacaciones' END,
          v_nombre || CASE WHEN NEW.estado = 'preaprobado'
             THEN ' tiene vacaciones preautorizadas ' || v_fechas || '. Falta aprobarlas.'
             ELSE ' solicita vacaciones ' || v_fechas || '.' END,
          'Vacaciones',
          CASE WHEN r.aprueba THEN '/asistencia/rrhh?tab=vacaciones' ELSE '/asistencia?vista=vacaciones' END);
      EXCEPTION WHEN OTHERS THEN
        -- Un aviso que falla no puede tumbar la solicitud.
        RAISE WARNING 'asist_vac_avisar %: %', r.id, SQLERRM;
      END;
    END LOOP;
  ELSIF NEW.estado IN ('aprobado', 'rechazado') THEN
    BEGIN
      PERFORM public.enviar_notificacion_individual(
        NEW.usuario_id, 'Vacaciones ' || CASE NEW.estado WHEN 'aprobado' THEN 'aprobadas' ELSE 'rechazadas' END,
        'Tu solicitud ' || v_fechas || ' fue ' || CASE NEW.estado WHEN 'aprobado' THEN 'aprobada.' ELSE 'rechazada.' END,
        'Vacaciones', '/asistencia?vista=vacaciones');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'asist_vac_avisar %: %', NEW.usuario_id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $f$;
REVOKE EXECUTE ON FUNCTION public.asist_vac_avisar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_asist_vac_avisar ON public.asist_vacaciones_solicitudes;
CREATE TRIGGER trg_asist_vac_avisar AFTER INSERT OR UPDATE OF estado ON public.asist_vacaciones_solicitudes
  FOR EACH ROW EXECUTE FUNCTION public.asist_vac_avisar();

CREATE OR REPLACE FUNCTION public.asist_vac_resolver(p_id uuid, p_accion text, p_comentario text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_sol public.asist_vacaciones_solicitudes%ROWTYPE;
  v_es_rrhh boolean := public.asist_es_rrhh();
  v_rol text := public.get_my_rol();
  v_es_gerente_oficina boolean;
  v_saldo integer;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'SIN_SESION'); END IF;
  SELECT * INTO v_sol FROM public.asist_vacaciones_solicitudes WHERE id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_EXISTE'); END IF;

  v_es_gerente_oficina := v_rol = 'Gerente' AND EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE u.id = v_sol.usuario_id AND u.oficina_id = public.get_my_oficina_id());

  -- Nadie se autoriza a sí mismo (RRHH sí puede resolver cualquiera).
  IF v_uid = v_sol.usuario_id AND NOT v_es_rrhh THEN
    v_es_gerente_oficina := false;
  END IF;

  IF p_accion = 'cancelar' THEN
    IF v_uid <> v_sol.usuario_id THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
    END IF;
    IF v_sol.estado NOT IN ('pendiente','preaprobado') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ESTADO_INVALIDO', 'mensaje', 'Ya no se puede cancelar.');
    END IF;
    UPDATE public.asist_vacaciones_solicitudes SET estado = 'cancelado' WHERE id = p_id;

  ELSIF p_accion = 'preaprobar' THEN
    IF NOT (v_es_rrhh OR v_es_gerente_oficina) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
    END IF;
    IF v_sol.estado <> 'pendiente' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ESTADO_INVALIDO');
    END IF;
    UPDATE public.asist_vacaciones_solicitudes
      SET estado = 'preaprobado', gerente_id = v_uid, preaprobado_at = now(),
          comentarios_gerente = NULLIF(p_comentario,'')
      WHERE id = p_id;

  ELSIF p_accion = 'aprobar' THEN
    IF NOT v_es_rrhh THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
    END IF;
    IF v_sol.estado NOT IN ('pendiente','preaprobado') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ESTADO_INVALIDO');
    END IF;
    SELECT dias_vacaciones_disponibles INTO v_saldo FROM public.asist_perfiles WHERE usuario_id = v_sol.usuario_id;
    IF COALESCE(v_saldo, 0) < v_sol.dias_solicitados THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SALDO_INSUFICIENTE', 'mensaje',
        'El empleado tiene ' || COALESCE(v_saldo,0) || ' días y la solicitud es de ' || v_sol.dias_solicitados || '.');
    END IF;
    UPDATE public.asist_perfiles
      SET dias_vacaciones_disponibles = dias_vacaciones_disponibles - v_sol.dias_solicitados
      WHERE usuario_id = v_sol.usuario_id;
    UPDATE public.asist_vacaciones_solicitudes
      SET estado = 'aprobado', administrador_id = v_uid, aprobado_at = now(),
          comentarios_administrador = NULLIF(p_comentario,'')
      WHERE id = p_id;

  ELSIF p_accion = 'rechazar' THEN
    IF NOT (v_es_rrhh OR v_es_gerente_oficina) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
    END IF;
    IF v_sol.estado NOT IN ('pendiente','preaprobado') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ESTADO_INVALIDO');
    END IF;
    UPDATE public.asist_vacaciones_solicitudes
      SET estado = 'rechazado',
          administrador_id = CASE WHEN v_es_rrhh THEN v_uid ELSE administrador_id END,
          gerente_id = CASE WHEN NOT v_es_rrhh THEN v_uid ELSE gerente_id END,
          comentarios_administrador = CASE WHEN v_es_rrhh THEN NULLIF(p_comentario,'') ELSE comentarios_administrador END,
          comentarios_gerente = CASE WHEN NOT v_es_rrhh THEN NULLIF(p_comentario,'') ELSE comentarios_gerente END
      WHERE id = p_id;
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'ACCION_INVALIDA');
  END IF;

  INSERT INTO public.asist_audit (usuario_id, actor_id, accion, detalle)
  VALUES (v_sol.usuario_id, v_uid, 'vac_' || p_accion, jsonb_build_object('id', p_id));

  RETURN jsonb_build_object('ok', true);
END $function$;
