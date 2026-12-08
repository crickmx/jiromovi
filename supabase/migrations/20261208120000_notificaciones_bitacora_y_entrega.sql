-- Correcciones al motor de avisos (auditoría 2026-12-08)
-- =====================================================================
-- Contexto: los avisos de trámite por trigger salen por la cola `notification_jobs`
-- -> edge `notification-dispatcher`. Esa ruta SÍ enviaba, pero:
--
--   1) La bitácora `correo_historial_envios` nunca se escribía: el dispatcher
--      insertaba la columna `tipo_codigo`, pero `tipo_notificacion_codigo` es
--      NOT NULL en la tabla, así que todo insert fallaba con 23502 -- y como el
--      `{ error }` de supabase-js no se lee ni lanza, el fallo era mudo y el job
--      quedaba 'sent' sin rastro.   -> SE CORRIGE EN LA EDGE FUNCTION (mismo PR).
--      Aquí sólo se permite el estado 'skipped' que ese arreglo usa para los
--      canales apagados por configuración del evento (antes se marcaban 'sent').
--
--   2) `process_in_app_notifications` perdía el aviso entero cuando el evento no
--      estaba en `notification_events_catalog` ni tenía plantilla por defecto en
--      `correo_plantillas` (web_monitor_status_change: 25 fallos;
--      admin_digital_batch_guardado: 4). Aquí se degrada a una notificación
--      genérica en vez de tirar el aviso.
--
-- Idempotente: se puede re-ejecutar sin efectos secundarios.

-- 1) notification_jobs: permitir 'skipped' (canal apagado por config del evento)
alter table public.notification_jobs drop constraint if exists notification_jobs_status_check;
alter table public.notification_jobs add constraint notification_jobs_status_check
  check (status = any (array['pending','processing','sent','failed','cancelled','skipped']));

-- 2) process_in_app_notifications: nunca perder el aviso si falta la plantilla
create or replace function public.process_in_app_notifications()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
v_job record;
v_event record;
v_tipo record;
v_template jsonb;
v_titulo text;
v_mensaje text;
v_url text;
v_key text;
v_value text;
v_processed integer := 0;
v_failed integer := 0;
BEGIN
FOR v_job IN
SELECT *
FROM notification_jobs
WHERE status = 'pending'
AND channel = 'in_app'
ORDER BY created_at ASC
LIMIT 50
LOOP
BEGIN
UPDATE notification_jobs
SET status = 'processing', updated_at = NOW()
WHERE id = v_job.id;

SELECT * INTO v_event
FROM notification_events_catalog
WHERE event_code = v_job.event_code
AND active = true;

IF FOUND THEN
v_template := v_event.template_in_app;

v_titulo := COALESCE(
v_template->>'titulo',
v_template->>'title',
'Notificacion'
);

v_mensaje := COALESCE(
v_template->>'mensaje',
v_template->>'message',
''
);

v_url := COALESCE(
v_template->>'accion_url',
v_job.payload->>'url',
'/dashboard'
);
ELSE
-- Fallback: catalogo editable desde Admin > Notificaciones Transaccionales
SELECT ctn.id, cp.notificacion_titulo, cp.notificacion_cuerpo
INTO v_tipo
FROM correo_tipos_notificacion ctn
LEFT JOIN correo_plantillas cp
ON cp.tipo_notificacion_id = ctn.id AND cp.es_plantilla_default = true
WHERE ctn.codigo = v_job.event_code
AND ctn.activo = true
AND COALESCE(ctn.enviar_notificacion, true) = true;

-- Antes: RAISE EXCEPTION 'Evento no encontrado o inactivo' -> se perdía el aviso.
-- Ahora: se cae a lo que traiga el job y, si no, a un título legible del código.
v_titulo := COALESCE(
nullif(v_tipo.notificacion_titulo, ''),
nullif(v_job.payload->>'titulo', ''),
nullif(v_job.payload->>'title', ''),
initcap(replace(v_job.event_code, '_', ' '))
);
v_mensaje := COALESCE(
nullif(v_tipo.notificacion_cuerpo, ''),
nullif(v_job.payload->>'mensaje', ''),
nullif(v_job.payload->>'message', ''),
''
);
v_url := COALESCE(v_job.payload->>'url', '/dashboard');
END IF;

FOR v_key, v_value IN
SELECT key, value #>> '{}'
FROM jsonb_each(v_job.payload)
LOOP
v_titulo  := replace(v_titulo,  '{{' || v_key || '}}', COALESCE(v_value, ''));
v_mensaje := replace(v_mensaje, '{{' || v_key || '}}', COALESCE(v_value, ''));
v_url     := replace(v_url,     '{{' || v_key || '}}', COALESCE(v_value, ''));
END LOOP;

-- Safety net: ensure URL is absolute
v_url := ensure_absolute_url(v_url);

INSERT INTO notificaciones (
usuario_id,
tipo,
titulo,
mensaje,
url,
accion_url,
leida,
tipo_codigo
) VALUES (
v_job.user_id,
v_job.event_code,
v_titulo,
v_mensaje,
v_url,
v_url,
false,
v_job.event_code
);

UPDATE notification_jobs
SET
status = 'sent',
sent_at = NOW(),
updated_at = NOW()
WHERE id = v_job.id;

v_processed := v_processed + 1;

EXCEPTION WHEN OTHERS THEN
UPDATE notification_jobs
SET
status = 'failed',
last_error = SQLERRM,
attempt_count = attempt_count + 1,
updated_at = NOW()
WHERE id = v_job.id;

v_failed := v_failed + 1;

RAISE WARNING 'Error procesando job %: %', v_job.id, SQLERRM;
END;
END LOOP;

RETURN jsonb_build_object(
'success', true,
'processed', v_processed,
'failed', v_failed
);
END;
$function$;

-- 3) Registrar web_monitor_status_change en el catálogo de eventos.
--    Su job in_app fallaba con "Evento no encontrado o inactivo" porque el evento
--    sólo existía en correo_tipos_notificacion. Se alinean los canales con esa
--    tabla (correo apagado, WhatsApp y campanita encendidos).
insert into public.notification_events_catalog
  (event_code, event_name, module, description,
   enable_in_app, enable_email, enable_whatsapp, active, template_in_app, priority)
values
  ('web_monitor_status_change', 'Cambio de Estado en Monitor Web', 'admin_digital',
   'Aviso al responsable cuando cambia el certificado SSL de un sitio monitoreado.',
   true, false, true, true,
   jsonb_build_object(
     'titulo', 'Cambio en Monitor Web',
     'mensaje', '{{url}} — de {{old_status}} a {{new_status}}',
     'accion_url', '{{url}}'
   ),
   'normal')
on conflict (event_code) do update set
  enable_in_app    = excluded.enable_in_app,
  enable_email     = excluded.enable_email,
  enable_whatsapp  = excluded.enable_whatsapp,
  template_in_app  = excluded.template_in_app,
  active           = excluded.active,
  updated_at       = now();
