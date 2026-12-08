-- 1) mark_contact_messages_read: apagar SÓLO la conversación abierta
-- =====================================================================
-- Antes el RPC limpiaba TODOS los entrantes del agente: abrir una conversación
-- de WA MOVI apagaba el badge de las demás. Ahora acepta la llave de la
-- conversación (`p_conv_key`, la MISMA que arma `mergeConversations`:
-- `contact_phone`, o el nombre si es sólo dígitos, o `agent:<id>`) y sólo toca
-- esos mensajes. Sin `p_conv_key` conserva el comportamiento anterior, así que
-- el front ya desplegado sigue funcionando mientras sale el nuevo.
--
-- Se DROPea la firma de dos argumentos: dejar las dos crearía ambigüedad y
-- PostgreSQL rechazaría la llamada de dos argumentos. Con el default, el
-- cliente viejo resuelve solo contra la de tres.
--
-- Idempotente: se puede re-ejecutar sin efectos secundarios.

drop function if exists public.mark_contact_messages_read(uuid, uuid);

create or replace function public.mark_contact_messages_read(
  p_agent_user_id uuid,
  p_user_id uuid,
  p_conv_key text default null
)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_count int;
  v_caller uuid := auth.uid();
begin
  if v_caller is null
     or p_agent_user_id is distinct from v_caller
     or p_user_id is distinct from v_caller then
    raise exception 'Not authorized to mark this conversation as read' using errcode = '42501';
  end if;

  update contact_center_messages
     set read_at = now(), read_by_user_id = v_caller
   where agent_user_id = v_caller
     and direction = 'inbound'
     and read_at is null
     and (
       p_conv_key is null
       or (
         case
           when coalesce(contact_phone, '') <> '' then contact_phone
           when regexp_replace(coalesce(contact_name, ''), '\D', '', 'g') ~ '^[0-9]{10,15}$'
             then regexp_replace(contact_name, '\D', '', 'g')
           else 'agent:' || agent_user_id::text
         end
       ) = p_conv_key
     );

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

-- El `drop` se llevó los permisos: reponer la misma superficie que tenía
-- (nada para `public`, sólo `authenticated`/`service_role`).
revoke all on function public.mark_contact_messages_read(uuid, uuid, text) from public;
grant execute on function public.mark_contact_messages_read(uuid, uuid, text) to authenticated, service_role;

-- 2) Realtime en las tablas de WhatsApp personal
-- =====================================================================
-- La bandeja y el hilo YA se suscriben a estas tablas (canal `ch2` en
-- CentroContactoUnificado y el del thread), pero no estaban en la publicación
-- `supabase_realtime`, así que no emitían nada: la bandeja de WhatsApp personal
-- sólo cambiaba al recargar.
--
-- `whatsapp_conversations` (3 114 filas) va con REPLICA IDENTITY FULL: los
-- eventos que importan son UPDATE (unread_count, último mensaje) y sin la
-- fila completa el filtro del cliente (`user_id=eq.<uid>`) no los reconoce.
-- `whatsapp_messages` (241 k filas) sólo necesita INSERT, así que se deja la
-- identidad por defecto: no hace falta cargar la fila entera en cada evento.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
       and tablename = 'whatsapp_conversations'
  ) then
    alter publication supabase_realtime add table public.whatsapp_conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
       and tablename = 'whatsapp_messages'
  ) then
    alter publication supabase_realtime add table public.whatsapp_messages;
  end if;
end $$;

alter table public.whatsapp_conversations replica identity full;
