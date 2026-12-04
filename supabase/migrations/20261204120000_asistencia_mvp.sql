-- ═══════════════════════════════════════════════════════════════════════════
-- Control de Asistencia (MVP) — MOVI Digital
-- Prefijo asist_ para no chocar con las 583 tablas existentes.
-- Canal WhatsApp queda para fase 2; el MVP marca por web/PWA.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Razones sociales empleadoras ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_razones_sociales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  rfc text,
  oficina_id uuid REFERENCES public.oficinas(id) ON DELETE SET NULL,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS asist_razones_sociales_nombre_key
  ON public.asist_razones_sociales (lower(nombre));

-- ── Sedes ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_sedes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  direccion text,
  lat double precision,
  lng double precision,
  radio_m integer NOT NULL DEFAULT 150,
  razon_social_id uuid REFERENCES public.asist_razones_sociales(id) ON DELETE SET NULL,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Horarios con vigencia ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_horarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  tipo_jornada text NOT NULL DEFAULT 'completa',
  hora_entrada time NOT NULL DEFAULT '09:00',
  hora_salida time NOT NULL DEFAULT '18:00',
  tolerancia_min integer NOT NULL DEFAULT 10,
  descanso_min integer NOT NULL DEFAULT 60,
  dias_semana smallint[] NOT NULL DEFAULT '{1,2,3,4,5}', -- ISO: 1=lunes
  vigencia_desde date NOT NULL DEFAULT current_date,
  vigencia_hasta date,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Perfil de asistencias (1 por usuario; activo = el switch por usuario) ───
CREATE TABLE IF NOT EXISTS public.asist_perfiles (
  usuario_id uuid PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
  activo boolean NOT NULL DEFAULT true,
  razon_social_id uuid REFERENCES public.asist_razones_sociales(id) ON DELETE SET NULL,
  modalidad text NOT NULL DEFAULT 'fijo' CHECK (modalidad IN ('fijo','remoto','hibrido')),
  sede_id uuid REFERENCES public.asist_sedes(id) ON DELETE SET NULL,
  horario_id uuid REFERENCES public.asist_horarios(id) ON DELETE SET NULL,
  whatsapp_numero text,
  requiere_ubicacion boolean NOT NULL DEFAULT true,
  notas text,
  actualizado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Jornadas (con snapshot de razón social/modalidad/sede/horario) ──────────
CREATE TABLE IF NOT EXISTS public.asist_jornadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  fecha date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Mexico_City')::date,
  folio text NOT NULL DEFAULT ('J-' || to_char(now(),'YYMMDD') || '-' || substr(gen_random_uuid()::text,1,6)),
  razon_social_id uuid,
  razon_social_nombre text,
  modalidad text,
  sede_id uuid,
  sede_nombre text,
  horario_id uuid,
  horario_snapshot jsonb,
  entrada_at timestamptz,
  salida_at timestamptz,
  estado text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','cerrada')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Una sola jornada abierta por usuario
CREATE UNIQUE INDEX IF NOT EXISTS asist_jornadas_abierta_unica
  ON public.asist_jornadas (usuario_id) WHERE estado = 'abierta';
CREATE INDEX IF NOT EXISTS asist_jornadas_usuario_fecha_idx
  ON public.asist_jornadas (usuario_id, fecha DESC);

-- ── Eventos (solo adición; inmutables) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jornada_id uuid NOT NULL REFERENCES public.asist_jornadas(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('entrada','salida','pausa_inicio','pausa_fin','intento')),
  origen text NOT NULL DEFAULT 'web' CHECK (origen IN ('web','whatsapp','ajuste','sistema')),
  ocurrido_at timestamptz NOT NULL DEFAULT now(),
  lat double precision,
  lng double precision,
  precision_m integer,
  dentro_sede boolean,
  nota text,
  message_id text,
  registrado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asist_eventos_jornada_idx ON public.asist_eventos (jornada_id);
CREATE UNIQUE INDEX IF NOT EXISTS asist_eventos_message_id_key
  ON public.asist_eventos (message_id) WHERE message_id IS NOT NULL;

-- ── Incidencias ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_incidencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  jornada_id uuid REFERENCES public.asist_jornadas(id) ON DELETE SET NULL,
  tipo text NOT NULL,
  severidad text NOT NULL DEFAULT 'media' CHECK (severidad IN ('baja','media','alta')),
  estado text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','en_revision','resuelta','descartada')),
  descripcion text,
  resuelto_por uuid,
  resuelto_at timestamptz,
  resolucion text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asist_incidencias_estado_idx
  ON public.asist_incidencias (estado, created_at DESC);

-- ── Ajustes (solicitudes de corrección) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_ajustes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  jornada_id uuid REFERENCES public.asist_jornadas(id) ON DELETE SET NULL,
  tipo text NOT NULL,
  valor_propuesto timestamptz,
  motivo text,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada')),
  solicitado_por uuid,
  resuelto_por uuid,
  resolucion text,
  resuelto_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asist_ajustes_estado_idx
  ON public.asist_ajustes (estado, created_at DESC);

-- ── Bitácora administrativa ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.asist_audit (
  id bigserial PRIMARY KEY,
  usuario_id uuid,
  actor_id uuid,
  accion text NOT NULL,
  detalle jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── updated_at ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asist_razones_sociales','asist_sedes','asist_horarios','asist_perfiles','asist_jornadas']
  LOOP
    EXECUTE format('drop trigger if exists trg_%1$s_touch on public.%1$s', t);
    EXECUTE format('create trigger trg_%1$s_touch before update on public.%1$s for each row execute function public.asist_set_updated_at()', t);
  END LOOP;
END $$;

-- ── Helpers de visibilidad ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.asist_es_rrhh()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.se_es_admin(), false)
      OR coalesce(public.get_my_rol() IN ('Administrador'), false)
      OR coalesce(public.tiene_permiso_admin_en_modulo(auth.uid(), '/asistencia/rrhh'), false);
$$;

CREATE OR REPLACE FUNCTION public.asist_puede_ver(p_usuario_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (p_usuario_id = auth.uid())
      OR public.asist_es_rrhh()
      OR ( public.get_my_rol() = 'Gerente'
           AND EXISTS (SELECT 1 FROM public.usuarios u
                        WHERE u.id = p_usuario_id
                          AND u.oficina_id = public.get_my_oficina_id()) );
$$;

-- Distancia en metros (Haversine)
CREATE OR REPLACE FUNCTION public.asist_haversine(
  plat double precision, plng double precision, p2lat double precision, p2lng double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$
  SELECT 6371000 * 2 * asin(sqrt(
    power(sin(radians(p2lat - plat) / 2), 2) +
    cos(radians(plat)) * cos(radians(p2lat)) *
    power(sin(radians(p2lng - plng) / 2), 2)));
$$;

-- ── RLS ────────────────────────────────────────────────────────────────────
ALTER TABLE public.asist_razones_sociales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_sedes           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_horarios        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_perfiles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_jornadas        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_eventos         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_incidencias     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_ajustes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asist_audit           ENABLE ROW LEVEL SECURITY;

-- Catálogos: lectura para autenticados; escritura sólo RH
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asist_razones_sociales','asist_sedes','asist_horarios']
  LOOP
    EXECUTE format('drop policy if exists asist_%1$s_sel on public.%1$s', t);
    EXECUTE format('drop policy if exists asist_%1$s_wr on public.%1$s', t);
    EXECUTE format('create policy asist_%1$s_sel on public.%1$s for select to authenticated using (true)', t);
    EXECUTE format('create policy asist_%1$s_wr on public.%1$s for all to authenticated using (public.asist_es_rrhh()) with check (public.asist_es_rrhh())', t);
  END LOOP;
END $$;

-- Perfiles: el usuario ve el suyo; RH/Gerente lo suyo; escribe sólo RH
DROP POLICY IF EXISTS asist_perfiles_sel ON public.asist_perfiles;
CREATE POLICY asist_perfiles_sel ON public.asist_perfiles
  FOR SELECT TO authenticated USING (public.asist_puede_ver(usuario_id));
DROP POLICY IF EXISTS asist_perfiles_wr ON public.asist_perfiles;
CREATE POLICY asist_perfiles_wr ON public.asist_perfiles
  FOR ALL TO authenticated USING (public.asist_es_rrhh()) WITH CHECK (public.asist_es_rrhh());

-- Jornadas / eventos / incidencias / ajustes: ver propio (o RH/Gerente); escribir sólo RH
DO $$
DECLARE t text; col text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asist_jornadas','asist_eventos','asist_ajustes']
  LOOP
    EXECUTE format('drop policy if exists asist_%1$s_sel on public.%1$s', t);
    EXECUTE format('drop policy if exists asist_%1$s_ins on public.%1$s', t);
    EXECUTE format('create policy asist_%1$s_sel on public.%1$s for select to authenticated using (public.asist_puede_ver(usuario_id))', t);
    EXECUTE format('create policy asist_%1$s_ins on public.%1$s for all to authenticated using (public.asist_es_rrhh()) with check (public.asist_es_rrhh())', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS asist_incidencias_sel ON public.asist_incidencias;
CREATE POLICY asist_incidencias_sel ON public.asist_incidencias
  FOR SELECT TO authenticated USING (public.asist_puede_ver(usuario_id));
DROP POLICY IF EXISTS asist_incidencias_wr ON public.asist_incidencias;
CREATE POLICY asist_incidencias_wr ON public.asist_incidencias
  FOR ALL TO authenticated USING (public.asist_es_rrhh()) WITH CHECK (public.asist_es_rrhh());

-- Audit: sólo RH
DROP POLICY IF EXISTS asist_audit_sel ON public.asist_audit;
CREATE POLICY asist_audit_sel ON public.asist_audit
  FOR SELECT TO authenticated USING (public.asist_es_rrhh());
DROP POLICY IF EXISTS asist_audit_ins ON public.asist_audit;
CREATE POLICY asist_audit_ins ON public.asist_audit
  FOR INSERT TO authenticated WITH CHECK (public.asist_es_rrhh());

-- ── Grants ─────────────────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asist_razones_sociales','asist_sedes','asist_horarios','asist_perfiles',
                           'asist_jornadas','asist_eventos','asist_incidencias','asist_ajustes','asist_audit']
  LOOP
    EXECUTE format('grant all on public.%I to authenticated, service_role', t);
  END LOOP;
  EXECUTE 'grant usage, select on sequence public.asist_audit_id_seq to authenticated, service_role';
END $$;

-- ── RPC: marcaje ───────────────────────────────────────────────────────────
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
  v_horario public.asist_horarios%ROWTYPE;
  v_sede public.asist_sedes%ROWTYPE;
  v_rs public.asist_razones_sociales%ROWTYPE;
  v_dentro boolean := NULL;
  v_folio text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_SESION');
  END IF;

  SELECT * INTO v_perfil FROM public.asist_perfiles WHERE usuario_id = v_uid;
  IF NOT FOUND OR NOT v_perfil.activo THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERFIL', 'mensaje', 'El control de asistencia no está activo para tu cuenta.');
  END IF;

  -- Ubicación dentro de sede (si aplica)
  IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND v_perfil.sede_id IS NOT NULL THEN
    SELECT * INTO v_sede FROM public.asist_sedes WHERE id = v_perfil.sede_id;
    IF v_sede.lat IS NOT NULL AND v_sede.lng IS NOT NULL THEN
      v_dentro := public.asist_haversine(p_lat, p_lng, v_sede.lat, v_sede.lng) <= v_sede.radio_m;
    END IF;
  END IF;

  IF p_tipo = 'entrada' THEN
    SELECT * INTO v_jornada FROM public.asist_jornadas WHERE usuario_id = v_uid AND estado = 'abierta' LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', 'JORNADA_ABIERTA',
        'mensaje', 'Ya tienes una jornada abierta desde las ' ||
          to_char(v_jornada.entrada_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI'),
        'jornada', to_jsonb(v_jornada));
    END IF;

    SELECT * INTO v_horario FROM public.asist_horarios WHERE id = v_perfil.horario_id;
    SELECT * INTO v_rs FROM public.asist_razones_sociales WHERE id = v_perfil.razon_social_id;
    SELECT * INTO v_sede FROM public.asist_sedes WHERE id = v_perfil.sede_id;

    INSERT INTO public.asist_jornadas (
      usuario_id, razon_social_id, razon_social_nombre, modalidad,
      sede_id, sede_nombre, horario_id, horario_snapshot, entrada_at, estado)
    VALUES (
      v_uid, v_perfil.razon_social_id, v_rs.nombre, v_perfil.modalidad,
      v_perfil.sede_id, v_sede.nombre, v_perfil.horario_id,
      CASE WHEN v_horario.id IS NULL THEN NULL ELSE to_jsonb(v_horario) END,
      now(), 'abierta')
    RETURNING * INTO v_jornada;

    INSERT INTO public.asist_eventos (jornada_id, usuario_id, tipo, origen, lat, lng, precision_m, dentro_sede, registrado_por)
    VALUES (v_jornada.id, v_uid, 'entrada', p_origen, p_lat, p_lng, p_precision, v_dentro, v_uid);

    IF v_dentro IS FALSE THEN
      INSERT INTO public.asist_incidencias (usuario_id, jornada_id, tipo, severidad, descripcion)
      VALUES (v_uid, v_jornada.id, 'fuera_de_sede', 'media', 'Entrada registrada fuera del radio de la sede.');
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
GRANT EXECUTE ON FUNCTION public.asist_es_rrhh() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.asist_puede_ver(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.asist_haversine(double precision, double precision, double precision, double precision) TO authenticated, service_role;

-- ── RPC: guardar perfil de asistencias (+ activar/desactivar por usuario) ───
CREATE OR REPLACE FUNCTION public.asist_guardar_perfil(
  p_usuario_id uuid,
  p_activo boolean,
  p_razon_social_id uuid DEFAULT NULL,
  p_modalidad text DEFAULT 'fijo',
  p_sede_id uuid DEFAULT NULL,
  p_horario_id uuid DEFAULT NULL,
  p_whatsapp_numero text DEFAULT NULL,
  p_requiere_ubicacion boolean DEFAULT true,
  p_notas text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid();
BEGIN
  IF NOT public.asist_es_rrhh() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_PERMISO');
  END IF;

  INSERT INTO public.asist_perfiles AS ap (
    usuario_id, activo, razon_social_id, modalidad, sede_id, horario_id,
    whatsapp_numero, requiere_ubicacion, notas, actualizado_por, updated_at)
  VALUES (
    p_usuario_id, p_activo, p_razon_social_id, coalesce(p_modalidad,'fijo'), p_sede_id, p_horario_id,
    p_whatsapp_numero, coalesce(p_requiere_ubicacion,true), p_notas, v_actor, now())
  ON CONFLICT (usuario_id) DO UPDATE SET
    activo = EXCLUDED.activo,
    razon_social_id = EXCLUDED.razon_social_id,
    modalidad = EXCLUDED.modalidad,
    sede_id = EXCLUDED.sede_id,
    horario_id = EXCLUDED.horario_id,
    whatsapp_numero = EXCLUDED.whatsapp_numero,
    requiere_ubicacion = EXCLUDED.requiere_ubicacion,
    notas = EXCLUDED.notas,
    actualizado_por = v_actor,
    updated_at = now();

  -- Activar/desactivar el módulo para ESTE usuario (module_visibility, override por usuario)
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
          jsonb_build_object('modalidad', p_modalidad, 'razon_social_id', p_razon_social_id));

  RETURN jsonb_build_object('ok', true);
END $$;

GRANT EXECUTE ON FUNCTION public.asist_guardar_perfil(uuid, boolean, uuid, text, uuid, uuid, text, boolean, text) TO authenticated, service_role;

-- ── Sembrar reglas de visibilidad: módulo oculto por defecto para roles internos ──
-- (Administrador siempre ve todo; se activa por usuario desde el expediente.)
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['Empleado','Gerente']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.module_visibility
                    WHERE module_key = '/asistencia' AND target_type = 'role' AND target_value = r) THEN
      INSERT INTO public.module_visibility (module_key, target_type, target_value, visible)
      VALUES ('/asistencia', 'role', r, false);
    END IF;
  END LOOP;
END $$;
