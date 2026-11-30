-- Vigilante del saldo de OpenAI (funcion `ia-creditos-alerta`).
--
-- Contexto: el 30-nov-2026 la generacion de comunicados con IA dejo de funcionar
-- porque la cuenta de OpenAI se quedo sin creditos; 19 funciones desplegadas
-- comparten la misma llave, asi que el fallo era de toda la capa de IA y nadie
-- se entero hasta que un usuario lo reporto. Esta migracion deja un trabajo
-- diario que lo detecta y avisa.
--
-- El aviso sale por:
--   * notificacion in-app (`notificaciones`, tipo_codigo 'ia_saldo_*')
--   * correo via Resend (por omision a IA_ALERTA_EMAILS o ccjimenez@jiro.com.mx)
--
-- Con solo el secreto OPENAI_API_KEY ya detecta el saldo AGOTADO (prueba real de
-- la llave). Para que ademas avise ANTES, cuando queda poco, hay que cargar:
--   OPENAI_ADMIN_KEY        llave de administracion (read-only) de la organizacion
--   OPENAI_PRESUPUESTO_USD  presupuesto mensual (por omision 50)
--   OPENAI_ALERTA_PCT       % consumido que dispara el aviso (por omision 20)
--
-- Idempotente: si el trabajo ya existe, se reemplaza la definicion.

do $$
begin
  if exists (select 1 from cron.job where jobname = 'ia-creditos-alerta-diario') then
    perform cron.unschedule('ia-creditos-alerta-diario');
  end if;

  perform cron.schedule(
    'ia-creditos-alerta-diario',
    -- 14:00 UTC = 08:00 en horario de Mexico (cron corre en UTC).
    '0 14 * * *',
    $job$
    select net.http_post(
      url := 'https://qhwvuuyjhcennqccgvse.supabase.co/functions/v1/ia-creditos-alerta',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key' limit 1)
      ),
      body := '{"origen":"cron"}'::jsonb
    ) as request_id;
    $job$
  );
end
$$;

-- Verificacion rapida despues de aplicar:
--   select jobid, schedule, jobname, active from cron.job where jobname = 'ia-creditos-alerta-diario';
