-- El check de `action` tenía lista blanca y se comía en silencio las acciones de
-- diagnóstico nuevas: `logAudit` no revisa el error que devuelve PostgREST, así
-- que la instrumentación parecía puesta y no escribía ni una fila.
--
-- Se conserva la lista original y se agregan las de diagnóstico. Idempotente.
begin;

alter table whatsapp_audit_log drop constraint if exists whatsapp_audit_log_action_check;

alter table whatsapp_audit_log add constraint whatsapp_audit_log_action_check
  check (action = any (array[
    -- originales
    'connect', 'disconnect', 'error', 'admin_view', 'send_message',
    'qr_generated', 'session_expired', 'disconnected',
    'sync_history_started', 'sync_history_completed', 'sync_history_error',
    'media_download_started', 'media_download_completed', 'media_download_error',
    'reconnect',
    -- diagnóstico del socket y del historial
    'upsert', 'history_lote', 'history_evento', 'baileys_version',
    'baileys_log', 'vigilante_reconecta'
  ]));

commit;
