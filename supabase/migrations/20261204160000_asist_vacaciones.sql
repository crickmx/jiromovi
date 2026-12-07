-- ═══════════════════════════════════════════════════════════════════════════
-- Vacaciones dentro del modelo de Control de Asistencia (asist_*).
-- Desaparece el módulo independiente /vacaciones:
--   · Saldo por usuario  → asist_perfiles.dias_vacaciones_disponibles
--   · Solicitudes        → asist_vacaciones_solicitudes (flujo igual:
--       Empleado solicita → Gerente preaprueba → RRHH autoriza)
--   · Días aprobados se reconocen como "vacaciones" en la asistencia
--     (helper asist_vac_es_vacacion), no como ausencia.
-- Toca datos en producción: copia la única fila de solicitudes_vacaciones
-- y el saldo de usuarios.dias_vacaciones_disponibles. Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════
begin;

-- ── 1) Saldo de vacaciones en el perfil de asistencias ─────────────────────
ALTER TABLE public.asist_perfiles
  ADD COLUMN IF NOT EXISTS dias_vacaciones_disponibles integer NOT NULL DEFAULT 0;

-- ── 2) Solicitudes de vacaciones ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_vacaciones_solicitudes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  fecha_inicio date NOT NULL,
  fecha_fin date NOT NULL,
  dias_solicitados integer NOT NULL CHECK (dias_solicitados > 0),
  motivo text,
  estado text NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente','preaprobado','aprobado','rechazado','cancelado')),
  gerente_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  preaprobado_at timestamptz,
  comentarios_gerente text,
  administrador_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  aprobado_at timestamptz,
  comentarios_administrador text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asist_vac_rango_valido CHECK (fecha_fin >= fecha_inicio)
);
CREATE INDEX IF NOT EXISTS asist_vac_sol_usuario_idx ON public.asist_vacaciones_solicitudes (usuario_id, created_at DESC);
CREATE INDEX IF NOT EXISTS asist_vac_sol_estado_idx  ON public.asist_vacaciones_solicitudes (estado, created_at DESC);
CREATE INDEX IF NOT EXISTS asist_vac_sol_fechas_idx  ON public.asist_vacaciones_solicitudes (fecha_inicio, fecha_fin);

-- ── 3) Backfill: solicitudes existentes (solo 1 fila) ──────────────────────
INSERT INTO public.asist_vacaciones_solicitudes
  (id, usuario_id, fecha_inicio, fecha_fin, dias_solicitados, motivo, estado,
   administrador_id, aprobado_at, comentarios_administrador, created_at, updated_at)
SELECT id, usuario_id, fecha_inicio, fecha_fin, dias_solicitados, motivo,
       COALESCE(estado, 'pendiente'), aprobado_por, fecha_aprobacion, comentarios,
       COALESCE(created_at, now()), COALESCE(updated_at, now())
FROM public.solicitudes_vacaciones
ON CONFLICT (id) DO NOTHING;

-- ── 4) Backfill: saldo desde usuarios.dias_vacaciones_disponibles ──────────
-- Crea/actualiza el perfil SIN tocar `activo` (activar asistencia es otra cosa).
INSERT INTO public.asist_perfiles (usuario_id, activo, dias_vacaciones_disponibles)
SELECT u.id, false, COALESCE(u.dias_vacaciones_disponibles, 0)
FROM public.usuarios u
WHERE COALESCE(u.dias_vacaciones_disponibles, 0) <> 0
ON CONFLICT (usuario_id) DO UPDATE
  SET dias_vacaciones_disponibles = EXCLUDED.dias_vacaciones_disponibles,
      updated_at = now();

-- ── 5) updated_at ──────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_asist_vacaciones_solicitudes_touch ON public.asist_vacaciones_solicitudes;
CREATE TRIGGER trg_asist_vacaciones_solicitudes_touch
  BEFORE UPDATE ON public.asist_vacaciones_solicitudes
  FOR EACH ROW EXECUTE FUNCTION public.asist_set_updated_at();

-- ── 6) Helper: ¿está de vacaciones ese día? ────────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_vac_es_vacacion(p_usuario_id uuid, p_fecha date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.asist_vacaciones_solicitudes s
    WHERE s.usuario_id = p_usuario_id
      AND s.estado = 'aprobado'
      AND p_fecha BETWEEN s.fecha_inicio AND s.fecha_fin
  );
$$;
GRANT EXECUTE ON FUNCTION public.asist_vac_es_vacacion(uuid, date) TO authenticated, service_role;

-- Días laborables entre dos fechas (usa el calendario del módulo).
CREATE OR REPLACE FUNCTION public.asist_vac_dias_laborables(p_inicio date, p_fin date)
RETURNS integer LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT count(*)::int
  FROM generate_series(p_inicio, p_fin, interval '1 day') AS d
  WHERE public.asist_es_dia_habil(d::date);
$$;
GRANT EXECUTE ON FUNCTION public.asist_vac_dias_laborables(date, date) TO authenticated, service_role;

-- ── 7) RLS ─────────────────────────────────────────────────────────────────
ALTER TABLE public.asist_vacaciones_solicitudes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS asist_vac_sol_sel ON public.asist_vacaciones_solicitudes;
CREATE POLICY asist_vac_sol_sel ON public.asist_vacaciones_solicitudes
  FOR SELECT TO authenticated USING (public.asist_puede_ver(usuario_id));

-- Escritura directa solo RRHH; el empleado entra por los RPC (SECURITY DEFINER).
DROP POLICY IF EXISTS asist_vac_sol_rrhh ON public.asist_vacaciones_solicitudes;
CREATE POLICY asist_vac_sol_rrhh ON public.asist_vacaciones_solicitudes
  FOR ALL TO authenticated USING (public.asist_es_rrhh()) WITH CHECK (public.asist_es_rrhh());

GRANT ALL ON public.asist_vacaciones_solicitudes TO authenticated, service_role;

-- ── 8) RPC: solicitar (empleado) ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_vac_solicitar(
  p_fecha_inicio date,
  p_fecha_fin date,
  p_motivo text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_dias integer;
  v_saldo integer;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'SIN_SESION'); END IF;
  IF p_fecha_inicio IS NULL OR p_fecha_fin IS NULL OR p_fecha_fin < p_fecha_inicio THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FECHAS_INVALIDAS', 'mensaje', 'Revisa el rango de fechas.');
  END IF;

  v_dias := public.asist_vac_dias_laborables(p_fecha_inicio, p_fecha_fin);
  IF v_dias <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_DIAS_LABORABLES', 'mensaje', 'El rango no incluye días laborables.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.asist_vacaciones_solicitudes s
    WHERE s.usuario_id = v_uid
      AND s.estado IN ('pendiente','preaprobado','aprobado')
      AND daterange(s.fecha_inicio, s.fecha_fin, '[]') && daterange(p_fecha_inicio, p_fecha_fin, '[]')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SOLICITUD_SOLAPADA', 'mensaje', 'Ya tienes una solicitud que cubre esas fechas.');
  END IF;

  SELECT dias_vacaciones_disponibles INTO v_saldo FROM public.asist_perfiles WHERE usuario_id = v_uid;
  IF COALESCE(v_saldo, 0) < v_dias THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SALDO_INSUFICIENTE', 'mensaje',
      'Solicitas ' || v_dias || ' día(s) y tienes ' || COALESCE(v_saldo, 0) || ' disponibles.');
  END IF;

  INSERT INTO public.asist_vacaciones_solicitudes
    (usuario_id, fecha_inicio, fecha_fin, dias_solicitados, motivo, estado)
  VALUES (v_uid, p_fecha_inicio, p_fecha_fin, v_dias, NULLIF(p_motivo,''), 'pendiente')
  RETURNING id INTO v_id;

  INSERT INTO public.asist_audit (usuario_id, actor_id, accion, detalle)
  VALUES (v_uid, v_uid, 'vac_solicitada',
          jsonb_build_object('id', v_id, 'dias', v_dias, 'inicio', p_fecha_inicio, 'fin', p_fecha_fin));

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'dias', v_dias);
END $$;
GRANT EXECUTE ON FUNCTION public.asist_vac_solicitar(date, date, text) TO authenticated, service_role;

-- ── 9) RPC: resolver (preaprobar / aprobar / rechazar / cancelar) ───────────
CREATE OR REPLACE FUNCTION public.asist_vac_resolver(
  p_id uuid,
  p_accion text,
  p_comentario text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;
GRANT EXECUTE ON FUNCTION public.asist_vac_resolver(uuid, text, text) TO authenticated, service_role;

-- ── 10) RPC: saldo (RRHH) ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_vac_guardar_saldo(
  p_usuario_id uuid,
  p_dias integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid();
BEGIN
  IF NOT public.asist_es_rrhh() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
  END IF;
  IF p_dias IS NULL OR p_dias < 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DIAS_INVALIDOS');
  END IF;
  INSERT INTO public.asist_perfiles (usuario_id, activo, dias_vacaciones_disponibles)
  VALUES (p_usuario_id, false, p_dias)
  ON CONFLICT (usuario_id) DO UPDATE
    SET dias_vacaciones_disponibles = EXCLUDED.dias_vacaciones_disponibles, updated_at = now();

  INSERT INTO public.asist_audit (usuario_id, actor_id, accion, detalle)
  VALUES (p_usuario_id, v_actor, 'vac_saldo_fijado', jsonb_build_object('dias', p_dias));
  RETURN jsonb_build_object('ok', true);
END $$;
GRANT EXECUTE ON FUNCTION public.asist_vac_guardar_saldo(uuid, integer) TO authenticated, service_role;

commit;
