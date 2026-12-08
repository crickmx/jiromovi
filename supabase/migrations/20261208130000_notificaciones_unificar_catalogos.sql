-- Unificación de catálogos + evento `tramite_asignado` + plantillas faltantes
-- =====================================================================
-- Parte 2 de la auditoría de notificaciones (2026-12-08).
--
--  1) `correo_tipos_notificacion` es el catálogo que edita la pantalla
--     Admin › Transaccionales → se vuelve la ÚNICA fuente de verdad de canales.
--     Se sincroniza `notification_events_catalog` a sus valores (y la edge
--     `notification-dispatcher` pasa a leer correo_tipos_notificacion; ver PR).
--
--  2) `tramite_asignado` se vuelve un evento propio ("te asignaron"), separado
--     del genérico `tramite_actualizado`, para no duplicar el aviso: el trigger
--     emite uno u otro.
--
--  3) Se registran en el catálogo de eventos los que ya tenían jobs pero no fila
--     (nuevo_usuario_creado, admin_digital_batch_guardado).
--
--  4) Se crean las plantillas que faltaban para eventos con canal encendido sin
--     plantilla (quedaban en "Template not found" si llegaban a dispararse).
--
-- Idempotente: se puede re-ejecutar sin efectos secundarios.

-- 1) Sincronizar el catálogo de eventos con correo_tipos_notificacion
update public.notification_events_catalog ec
set enable_email    = ct.enviar_correo,
    enable_whatsapp = ct.enviar_whatsapp,
    enable_in_app   = ct.enviar_notificacion,
    updated_at      = now()
from public.correo_tipos_notificacion ct
where ct.codigo = ec.event_code
  and (ec.enable_email    is distinct from ct.enviar_correo
    or ec.enable_whatsapp is distinct from ct.enviar_whatsapp
    or ec.enable_in_app   is distinct from ct.enviar_notificacion);

-- 2) Eventos cableados (con jobs) que no estaban en el catálogo de eventos.
--    Se copia su plantilla in-app por defecto para no regresar su campanita.
insert into public.notification_events_catalog
  (event_code, event_name, module, enable_in_app, enable_email, enable_whatsapp, active, template_in_app, priority)
select ct.codigo, ct.nombre, lower(replace(ct.modulo, ' ', '_')),
       ct.enviar_notificacion, ct.enviar_correo, ct.enviar_whatsapp, ct.activo,
       coalesce(
         (select jsonb_build_object('titulo', cp.notificacion_titulo, 'mensaje', cp.notificacion_cuerpo, 'accion_url', '/dashboard')
            from public.correo_plantillas cp
           where cp.tipo_notificacion_id = ct.id and cp.es_plantilla_default = true
           limit 1),
         '{}'::jsonb),
       'normal'
from public.correo_tipos_notificacion ct
where ct.codigo in ('nuevo_usuario_creado', 'admin_digital_batch_guardado')
on conflict (event_code) do nothing;

-- 3) Evento propio de asignación de ejecutivo
insert into public.correo_tipos_notificacion
  (codigo, nombre, descripcion, modulo, enviar_correo, enviar_whatsapp, enviar_notificacion,
   destinatario_tipo, destinatarios_roles, platform, trigger_event, nombre_estandar, activo, es_obsoleto)
values
  ('tramite_asignado', 'Trámite Asignado', 'Se avisa al ejecutivo cuando se le asigna un trámite',
   'TRAMITES', true, true, true, 'agente', array['responsable'], 'movi', 'tramite_asignado', 'Trámite Asignado', true, false)
on conflict (codigo) do nothing;

insert into public.notification_events_catalog
  (event_code, event_name, module, enable_in_app, enable_email, enable_whatsapp, active, template_in_app, priority)
values
  ('tramite_asignado', 'Trámite Asignado', 'tramites', true, true, true, true,
   jsonb_build_object('titulo', 'Trámite asignado',
                      'mensaje', '{{asignado_por}} te asignó el trámite {{folio}}',
                      'accion_url', '{{url}}'),
   'normal')
on conflict (event_code) do nothing;

update public.transactional_notification_templates
set inapp_title_template = coalesce(inapp_title_template, 'Trámite asignado'),
    inapp_body_template  = coalesce(inapp_body_template, '{{asignado_por}} te asignó el trámite {{folio}}'),
    updated_at = now()
where event_key = 'tramite_asignado';

-- El trigger deja de avisar el cambio de Responsable en el genérico y emite
-- `tramite_asignado` (que ya tiene plantilla + catálogo).
create or replace function public.notificar_actualizacion_tramite()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
v_modificador RECORD;
v_estatus_nombre TEXT;
v_campos_modificados TEXT[];
v_responsable_cambio boolean := false;
BEGIN
v_campos_modificados := ARRAY[]::TEXT[];

IF OLD.tipo_tramite IS DISTINCT FROM NEW.tipo_tramite THEN
v_campos_modificados := array_append(v_campos_modificados, 'Tipo de trámite');
END IF;
IF OLD.prioridad IS DISTINCT FROM NEW.prioridad THEN
v_campos_modificados := array_append(v_campos_modificados, 'Prioridad');
END IF;
IF OLD.poliza IS DISTINCT FROM NEW.poliza THEN
v_campos_modificados := array_append(v_campos_modificados, 'Póliza');
END IF;
IF OLD.instrucciones IS DISTINCT FROM NEW.instrucciones THEN
v_campos_modificados := array_append(v_campos_modificados, 'Instrucciones');
END IF;
-- El cambio de responsable tiene su propio evento (tramite_asignado), abajo.
IF OLD.assigned_to_user_id IS DISTINCT FROM NEW.assigned_to_user_id THEN
v_responsable_cambio := true;
END IF;

IF array_length(v_campos_modificados, 1) IS NULL AND NOT v_responsable_cambio THEN
RETURN NEW;
END IF;

SELECT nombre_completo, rol INTO v_modificador
FROM usuarios WHERE id = NEW.modificado_por;

SELECT nombre INTO v_estatus_nombre
FROM ticket_estatus WHERE id = NEW.estatus_id;

-- Aviso propio de asignación
IF v_responsable_cambio AND NEW.assigned_to_user_id IS NOT NULL THEN
PERFORM notify_tramite_recipients(
p_ticket_id        := NEW.id,
p_codigo_tipo      := 'tramite_asignado',
p_variables        := jsonb_build_object(
'folio',           NEW.folio,
'agente_nombre',   '',
'asignado_por',    COALESCE(v_modificador.nombre_completo, 'Sistema'),
'rol_modificador', COALESCE(v_modificador.rol, ''),
'prioridad',       COALESCE(NEW.prioridad::text, ''),
'tipo_tramite',    COALESCE(NEW.tipo_tramite, ''),
'estatus',         COALESCE(v_estatus_nombre, 'Sin estatus'),
'instrucciones',   COALESCE(NEW.instrucciones, ''),
'url',             'https://app.movi.digital/tramites/' || NEW.id
),
p_excluir_user_id  := NEW.modificado_por
);
END IF;

-- Aviso genérico de los demás cambios
IF array_length(v_campos_modificados, 1) IS NOT NULL THEN
PERFORM notify_tramite_recipients(
p_ticket_id        := NEW.id,
p_codigo_tipo      := 'tramite_actualizado',
p_variables        := jsonb_build_object(
'folio',              NEW.folio,
'agente_nombre',      '',
'modificado_por',     COALESCE(v_modificador.nombre_completo, 'Sistema'),
'rol_modificador',    COALESCE(v_modificador.rol, ''),
'campos_modificados', array_to_string(v_campos_modificados, ', '),
'tipo_tramite',       COALESCE(NEW.tipo_tramite, ''),
'estatus',            COALESCE(v_estatus_nombre, 'Sin estatus'),
'instrucciones',      COALESCE(NEW.instrucciones, ''),
'url',                'https://app.movi.digital/tramites/' || NEW.id
),
p_excluir_user_id  := NEW.modificado_por
);
END IF;

RETURN NEW;
END;
$function$;

-- 4) Plantillas que faltaban (eventos con canal encendido sin plantilla).
--    Se excluyen los eventos de módulo SISTEMA (email_directo, whatsapp_directo,
--    correo_transaccional, notificacion_interna, whatsapp_transaccional): son
--    primitivas de envío directo y no usan plantilla.
insert into public.transactional_notification_templates
  (event_key, name, platform, is_active,
   email_subject_template, email_body_template, whatsapp_body_template,
   inapp_title_template, inapp_body_template)
values
 ('usuario_nuevo_pendiente', 'Nuevo Usuario Pendiente de Aprobación', 'movi', true,
  'Nuevo usuario pendiente de aprobación: {{nombre_usuario}}',
  '<h2>Nuevo usuario pendiente</h2><p><strong>{{nombre_usuario}}</strong> requiere aprobación.</p><p>Rol: {{rol}}<br/>Oficina: {{oficina}}</p><p><a href="{{url}}">Revisar</a></p>',
  'Nuevo usuario pendiente de aprobación: {{nombre_usuario}} (rol {{rol}}, oficina {{oficina}}). Revisar: {{url}}',
  'Nuevo usuario pendiente', '{{nombre_usuario}} requiere aprobación'),
 ('cumpleanos_contacto', 'Cumpleaños de Contacto CRM', 'movi', true,
  'Hoy es el cumpleaños de {{nombre_contacto}}',
  '<h2>Cumpleaños hoy</h2><p>Hoy es el cumpleaños de <strong>{{nombre_contacto}}</strong>. ¡Escríbele o llámale!</p><p><a href="{{contacto_url}}">Ver contacto</a></p>',
  'Hoy es el cumpleaños de {{nombre_contacto}}. ¡Escríbele o llámale!',
  'Cumpleaños hoy', 'Hoy es el cumpleaños de {{nombre_contacto}}'),
 ('reserva_espacio', 'Confirmación de Reserva Espacio Jiro', 'movi', true,
  'Reserva confirmada: {{espacio_nombre}} ({{fecha}})',
  '<h2>Reserva confirmada</h2><p>Tu reserva en <strong>{{espacio_nombre}}</strong> quedó confirmada para el {{fecha}}.</p><p><a href="{{url}}">Ver reserva</a></p>',
  'Tu reserva en {{espacio_nombre}} quedó confirmada para el {{fecha}}.',
  'Reserva confirmada', 'Tu reserva en {{espacio_nombre}} para el {{fecha}}')
on conflict (event_key) do nothing;
