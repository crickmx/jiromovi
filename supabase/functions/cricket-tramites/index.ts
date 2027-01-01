import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/**
 * Puente Cricket — Centro de control de trámites (Admin / Desarrollo).
 *
 * Expone, solo para el espacio privado de Christofer en Muse, los trámites
 * asignados a los grupos Admin/Administración y Desarrollo: listar, ver,
 * editar, comentar, resolver y reabrir, sin entrar a MOVI Digital.
 * También todos los usuarios (Directorio de MOVI): listar con filtros, ver,
 * editar, habilitar/deshabilitar (réplica de toggle_user_active_status:
 * activo + estado sincronizados y audit_logs, sin autodesactivarse) y enviar
 * acceso (send-login-code al correo laboral, como UserModal). Los pendientes
 * además se activan con notificación transaccional 'cuenta_activada'.
 * Sin datos bancarios ni contraseñas: nunca se seleccionan esas columnas.
 *
 * Seguridad:
 * - Requiere el header `x-cricket-key` igual al secreto CRICKET_TRAMITES_API_KEY
 *   (comparación en tiempo constante). Sin secreto configurado, responde 503.
 * - El alcance es cerrado: solo tickets cuyo grupo_asignado_id sea un grupo
 *   activo de Admin/Administración o Desarrollo. Todo lo demás es 404.
 * - Las escrituras se firman como el usuario de CRICKET_ACTOR_EMAIL (debe ser
 *   Administrador activo), igual que si las hiciera en la pantalla de MOVI:
 *   modificado_por/cerrado_por, comentario de auditoría y notificaciones.
 * - Desplegar con verify_jwt = false (la autenticación es la clave propia).
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, x-cricket-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function claveValida(recibida: string | null, esperada: string): boolean {
  if (!recibida) return false;
  const a = new TextEncoder().encode(recibida);
  const b = new TextEncoder().encode(esperada);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const esGrupoAdminODesarrollo = (g: { nombre: string; area_categoria: string | null }) => {
  const texto = `${g.nombre} ${g.area_categoria ?? ""}`.toLowerCase();
  return /admin|desarrollo|tecnolog|soporte t[eé]cnico/.test(texto);
};

const SELECT_TRAMITE =
  "id, folio, tipo_tramite, prioridad, poliza, instrucciones, fecha_creacion, ultima_modificacion, cerrado_en, fecha_promesa_entrega, requiere_atencion_manual, custom_estatus_label, custom_estatus_color, grupo_asignado_id, assigned_to_user_id, creado_por, agente_id, estatus:estatus_id(id, nombre, color, orden), grupo:grupo_asignado_id(id, nombre, area_categoria), responsable:assigned_to_user_id(id, nombre_completo), solicitante:creado_por(id, nombre_completo), agente:agente_id(id, nombre_completo)" as const;

const SELECT_USUARIO_PENDIENTE =
  "id, nombre, apellidos, nombre_completo, rol, puesto, oficina_id, email_laboral, email_personal, celular_personal, celular_laboral, extension_telefonica, imagen_perfil_url, estado, activo, fecha_ingreso, fecha_nacimiento, cedula_cnsf, seguros_express_habilitado, created_at, updated_at, oficina:oficina_id(id, nombre)" as const;

const ROLES_USUARIO = ["Administrador", "Gerente", "Empleado", "Agente", "Ejecutivo"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const secreto = Deno.env.get("CRICKET_TRAMITES_API_KEY");
  if (!secreto) return json({ error: "Puente sin configurar: falta CRICKET_TRAMITES_API_KEY" }, 503);
  if (!claveValida(req.headers.get("x-cricket-key"), secreto)) {
    return json({ error: "Clave inválida" }, 401);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const action = String(body.action ?? "");

  // ── Alcance: grupos Admin / Desarrollo ──────────────────────────────────
  const { data: gruposTodos, error: errGrupos } = await supabase
    .from("tramites_grupos_visualizacion")
    .select("id, nombre, area_categoria, color, activo")
    .eq("activo", true)
    .order("nombre");
  if (errGrupos) return json({ error: errGrupos.message }, 500);
  const grupos = (gruposTodos ?? []).filter(esGrupoAdminODesarrollo);
  const grupoIds = grupos.map((g) => g.id as string);
  if (grupoIds.length === 0) {
    return json({
      error: "No se encontró ningún grupo activo Admin/Desarrollo",
      grupos_activos: (gruposTodos ?? []).map((g) => g.nombre),
    }, 409);
  }

  // ── Actor (firma de las escrituras) ─────────────────────────────────────
  const actorEmail = Deno.env.get("CRICKET_ACTOR_EMAIL");
  let actor: { id: string; nombre_completo: string } | null = null;
  if (actorEmail) {
    const { data } = await supabase
      .from("usuarios")
      .select("id, nombre_completo, rol, activo")
      .ilike("email_laboral", actorEmail)
      .maybeSingle();
    if (data && data.activo && data.rol === "Administrador") actor = data;
  }
  const requiereActor = () =>
    actor ? null : json({ error: "Actor no configurado: revisa CRICKET_ACTOR_EMAIL (Administrador activo)" }, 503);

  const ticketEnAlcance = async (id: string) => {
    const { data, error } = await supabase
      .from("tickets")
      .select(SELECT_TRAMITE)
      .eq("id", id)
      .in("grupo_asignado_id", grupoIds)
      .is("eliminado_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as Record<string, any> | null;
  };

  const notificar = async (usuarioId: string | null, titulo: string, mensaje: string, ticketId: string) => {
    if (!usuarioId || usuarioId === actor?.id) return;
    await supabase.from("notificaciones").insert({
      usuario_id: usuarioId,
      titulo,
      mensaje,
      modulo: "Tramites",
      accion_url: `/tramites/${ticketId}`,
      accion_texto: "Ver trámite",
    });
  };

  try {
    switch (action) {
      case "health":
        return json({ ok: true, grupos: grupos.map((g) => g.nombre), actor: actor?.nombre_completo ?? null });

      case "catalogos": {
        const [estatus, tipos, miembros] = await Promise.all([
          supabase.from("ticket_estatus").select("id, nombre, color, orden, tipo_aplicable")
            .eq("activo", true).order("orden"),
          supabase.from("ticket_tipos").select("value, label, area, color, sla_horas")
            .eq("activo", true).order("orden"),
          supabase.from("tramites_grupos_miembros")
            .select("grupo_id, rol_en_equipo, usuario:usuario_id(id, nombre_completo, activo)")
            .in("grupo_id", grupoIds),
        ]);
        if (estatus.error) throw new Error(estatus.error.message);
        if (tipos.error) throw new Error(tipos.error.message);
        if (miembros.error) throw new Error(miembros.error.message);
        const responsables = new Map<string, unknown>();
        for (const m of miembros.data ?? []) {
          const raw = m.usuario as unknown;
          const u = (Array.isArray(raw) ? raw[0] : raw) as
            | { id: string; nombre_completo: string; activo: boolean }
            | null;
          if (u?.activo) responsables.set(u.id, { id: u.id, nombre_completo: u.nombre_completo, grupo_id: m.grupo_id, rol_en_equipo: m.rol_en_equipo });
        }
        return json({
          grupos,
          estatus: estatus.data ?? [],
          tipos: tipos.data ?? [],
          responsables: [...responsables.values()],
        });
      }

      case "listar": {
        const estado = String(body.estado ?? "activos");
        const limit = Math.min(Math.max(Number(body.limit ?? 100), 1), 300);
        const offset = Math.max(Number(body.offset ?? 0), 0);
        let q = supabase.from("tickets").select(SELECT_TRAMITE, { count: "exact" })
          .in("grupo_asignado_id", grupoIds)
          .is("eliminado_at", null);
        if (estado === "activos") q = q.is("cerrado_en", null);
        if (estado === "cerrados") q = q.not("cerrado_en", "is", null);
        if (body.grupo_id && grupoIds.includes(String(body.grupo_id))) q = q.eq("grupo_asignado_id", body.grupo_id);
        if (body.estatus_id) q = q.eq("estatus_id", body.estatus_id);
        if (body.prioridad) q = q.eq("prioridad", body.prioridad);
        if (body.responsable_id) q = q.eq("assigned_to_user_id", body.responsable_id);
        if (body.q) {
          const term = String(body.q).replace(/[%,()]/g, " ").trim();
          if (term) q = q.or(`folio.ilike.%${term}%,tipo_tramite.ilike.%${term}%,poliza.ilike.%${term}%,instrucciones.ilike.%${term}%`);
        }
        const { data, error, count } = await q
          .order("requiere_atencion_manual", { ascending: false })
          .order("fecha_creacion", { ascending: true })
          .range(offset, offset + limit - 1);
        if (error) throw new Error(error.message);
        return json({ tramites: data ?? [], total: count ?? 0 });
      }

      case "detalle": {
        const tramite = await ticketEnAlcance(String(body.id ?? ""));
        if (!tramite) return json({ error: "Trámite no encontrado en Admin/Desarrollo" }, 404);
        const [comentarios, archivos] = await Promise.all([
          supabase.from("ticket_comentarios")
            .select("id, mensaje, fecha_hora, usuario:usuario_id(id, nombre_completo)")
            .eq("ticket_id", tramite.id).order("fecha_hora", { ascending: true }),
          supabase.from("ticket_archivos")
            .select("id, nombre, url, tipo, tamano, fecha_subida")
            .eq("ticket_id", tramite.id).is("eliminado_at", null),
        ]);
        if (comentarios.error) throw new Error(comentarios.error.message);
        return json({ tramite, comentarios: comentarios.data ?? [], archivos: archivos.data ?? [] });
      }

      case "editar": {
        const falta = requiereActor(); if (falta) return falta;
        const tramite = await ticketEnAlcance(String(body.id ?? ""));
        if (!tramite) return json({ error: "Trámite no encontrado en Admin/Desarrollo" }, 404);
        const cambios: Record<string, unknown> = { modificado_por: actor!.id, ultima_accion_por: actor!.id };
        if (body.prioridad && ["Alta", "Media", "Baja"].includes(String(body.prioridad))) cambios.prioridad = body.prioridad;
        if (typeof body.instrucciones === "string" && body.instrucciones.trim()) cambios.instrucciones = body.instrucciones;
        if (body.estatus_id) cambios.estatus_id = body.estatus_id;
        if ("assigned_to_user_id" in body) cambios.assigned_to_user_id = body.assigned_to_user_id || null;
        if (body.grupo_asignado_id && grupoIds.includes(String(body.grupo_asignado_id))) {
          cambios.grupo_asignado_id = body.grupo_asignado_id;
        }
        if ("fecha_promesa_entrega" in body) cambios.fecha_promesa_entrega = body.fecha_promesa_entrega || null;
        if (Object.keys(cambios).length <= 2) return json({ error: "Sin cambios válidos" }, 400);
        const { data, error } = await supabase.from("tickets").update(cambios)
          .eq("id", tramite.id).select(SELECT_TRAMITE).single();
        if (error) throw new Error(error.message);
        await supabase.from("ticket_comentarios").insert({
          ticket_id: tramite.id,
          usuario_id: actor!.id,
          mensaje: "Editado desde el centro de control de trámites (Cricket).",
        });
        return json({ tramite: data });
      }

      case "comentar": {
        const falta = requiereActor(); if (falta) return falta;
        const mensaje = String(body.mensaje ?? "").trim();
        if (!mensaje) return json({ error: "Mensaje vacío" }, 400);
        const tramite = await ticketEnAlcance(String(body.id ?? ""));
        if (!tramite) return json({ error: "Trámite no encontrado en Admin/Desarrollo" }, 404);
        const { data, error } = await supabase.from("ticket_comentarios")
          .insert({ ticket_id: tramite.id, usuario_id: actor!.id, mensaje })
          .select("id, mensaje, fecha_hora").single();
        if (error) throw new Error(error.message);
        await notificar(tramite.assigned_to_user_id, "Nuevo comentario",
          `Comentario en el trámite ${tramite.folio} desde el centro de control.`, tramite.id);
        return json({ comentario: data });
      }

      case "resolver": {
        const falta = requiereActor(); if (falta) return falta;
        const tramite = await ticketEnAlcance(String(body.id ?? ""));
        if (!tramite) return json({ error: "Trámite no encontrado en Admin/Desarrollo" }, 404);
        if (tramite.cerrado_en) return json({ error: "El trámite ya está cerrado" }, 409);
        let estatusId = body.estatus_id ? String(body.estatus_id) : null;
        if (!estatusId) {
          const { data: finales } = await supabase.from("ticket_estatus")
            .select("id, nombre").eq("activo", true).order("orden");
          const final = (finales ?? []).find((e) =>
            /resuelt|finaliz|completad|cerrad|terminad/i.test(e.nombre));
          if (!final) return json({ error: "No hay estatus final; elige uno para resolver" }, 409);
          estatusId = final.id;
        }
        const ahora = new Date().toISOString();
        const { data, error } = await supabase.from("tickets").update({
          estatus_id: estatusId,
          cerrado_en: ahora,
          completed_at: ahora,
          cerrado_por: actor!.id,
          modificado_por: actor!.id,
          ultima_accion_por: actor!.id,
          requiere_atencion_manual: false,
        }).eq("id", tramite.id).select(SELECT_TRAMITE).single();
        if (error) throw new Error(error.message);
        const comentario = String(body.comentario ?? "").trim() ||
          "Resuelto desde el centro de control de trámites (Cricket).";
        await supabase.from("ticket_comentarios").insert({
          ticket_id: tramite.id, usuario_id: actor!.id, mensaje: comentario,
        });
        await notificar(tramite.creado_por, "Trámite cerrado",
          `El trámite ${tramite.folio} fue resuelto desde el centro de control.`, tramite.id);
        await notificar(tramite.assigned_to_user_id, "Trámite cerrado",
          `El trámite ${tramite.folio} fue resuelto desde el centro de control.`, tramite.id);
        return json({ tramite: data });
      }

      case "reabrir": {
        const falta = requiereActor(); if (falta) return falta;
        const tramite = await ticketEnAlcance(String(body.id ?? ""));
        if (!tramite) return json({ error: "Trámite no encontrado en Admin/Desarrollo" }, 404);
        const { data, error } = await supabase.from("tickets").update({
          cerrado_en: null, completed_at: null, cerrado_por: null,
          modificado_por: actor!.id, ultima_accion_por: actor!.id,
        }).eq("id", tramite.id).select(SELECT_TRAMITE).single();
        if (error) throw new Error(error.message);
        await supabase.from("ticket_comentarios").insert({
          ticket_id: tramite.id, usuario_id: actor!.id,
          mensaje: "Reabierto desde el centro de control de trámites (Cricket).",
        });
        return json({ tramite: data });
      }

      case "usuarios_pendientes": {
        const { data, error, count } = await supabase.from("usuarios")
          .select(SELECT_USUARIO_PENDIENTE, { count: "exact" })
          .eq("estado", "pendiente")
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(300);
        if (error) throw new Error(error.message);
        const { data: oficinas, error: errOf } = await supabase.from("oficinas")
          .select("id, nombre").eq("activa", true).order("nombre");
        if (errOf) throw new Error(errOf.message);
        return json({ usuarios: data ?? [], total: count ?? 0, oficinas: oficinas ?? [], roles: ROLES_USUARIO });
      }

      case "usuario_detalle": {
        const { data, error } = await supabase.from("usuarios")
          .select(SELECT_USUARIO_PENDIENTE)
          .eq("id", String(body.id ?? ""))
          .eq("is_deleted", false)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return json({ error: "Usuario no encontrado" }, 404);
        return json({ usuario: data });
      }

      case "editar_usuario": {
        const falta = requiereActor(); if (falta) return falta;
        const editables = ["nombre", "apellidos", "puesto", "email_laboral", "email_personal",
          "celular_personal", "celular_laboral", "extension_telefonica", "fecha_ingreso",
          "fecha_nacimiento", "cedula_cnsf", "seguros_express_habilitado"] as const;
        const cambios: Record<string, unknown> = {};
        for (const campo of editables) {
          if (campo in body) cambios[campo] = body[campo] === "" ? null : body[campo];
        }
        if (body.rol && ROLES_USUARIO.includes(String(body.rol))) cambios.rol = body.rol;
        if ("oficina_id" in body) cambios.oficina_id = body.oficina_id || null;
        if (Object.keys(cambios).length === 0) return json({ error: "Sin cambios válidos" }, 400);
        cambios.updated_at = new Date().toISOString();
        const { data, error } = await supabase.from("usuarios").update(cambios)
          .eq("id", String(body.id ?? ""))
          .eq("is_deleted", false)
          .select(SELECT_USUARIO_PENDIENTE).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return json({ error: "Usuario no encontrado" }, 404);
        return json({ usuario: data });
      }

      case "activar_usuario": {
        const falta = requiereActor(); if (falta) return falta;
        const { data: previo, error: errPrevio } = await supabase.from("usuarios")
          .select(SELECT_USUARIO_PENDIENTE)
          .eq("id", String(body.id ?? ""))
          .eq("is_deleted", false)
          .maybeSingle();
        if (errPrevio) throw new Error(errPrevio.message);
        if (!previo) return json({ error: "Usuario no encontrado" }, 404);
        if (previo.estado !== "pendiente") {
          return json({ error: `El usuario ya está en estado '${previo.estado}'` }, 409);
        }
        const { data, error } = await supabase.from("usuarios")
          .update({ estado: "activo", activo: true, updated_at: new Date().toISOString() })
          .eq("id", previo.id)
          .eq("estado", "pendiente")
          .select(SELECT_USUARIO_PENDIENTE).single();
        if (error) throw new Error(error.message);
        const { error: errNotif } = await supabase.rpc("enviar_notificacion_completa", {
          p_tipo_codigo: "cuenta_activada",
          p_user_id: previo.id,
          p_titulo: "cuenta_activada",
          p_mensaje: "",
          p_modulo: "sistema",
          p_datos_adicionales: {
            nombre: previo.nombre,
            apellidos: previo.apellidos,
            email_laboral: previo.email_laboral || previo.email_personal || "",
          },
          p_accion_url: "/dashboard",
        });
        return json({ usuario: data, notificacion_enviada: !errNotif });
      }

      case "usuarios_listar": {
        const limit = Math.min(Math.max(Number(body.limit ?? 100), 1), 300);
        const offset = Math.max(Number(body.offset ?? 0), 0);
        let q = supabase.from("usuarios")
          .select(SELECT_USUARIO_PENDIENTE, { count: "exact" })
          .eq("is_deleted", false);
        const estado = String(body.estado ?? "todos");
        if (estado === "activos") q = q.eq("activo", true);
        if (estado === "inactivos") q = q.eq("activo", false).neq("estado", "pendiente");
        if (estado === "pendientes") q = q.eq("estado", "pendiente");
        if (body.rol) q = q.eq("rol", body.rol);
        if (body.oficina_id) q = q.eq("oficina_id", body.oficina_id);
        if (body.q) {
          const term = String(body.q).replace(/[%,()]/g, " ").trim();
          if (term) q = q.or(`nombre_completo.ilike.%${term}%,nombre.ilike.%${term}%,apellidos.ilike.%${term}%,email_laboral.ilike.%${term}%,email_personal.ilike.%${term}%,celular_personal.ilike.%${term}%`);
        }
        const [{ data, error, count }, oficinasRes, conteosRes] = await Promise.all([
          q.order("activo", { ascending: true }).order("nombre_completo", { ascending: true })
            .range(offset, offset + limit - 1),
          supabase.from("oficinas").select("id, nombre").eq("activa", true).order("nombre"),
          supabase.from("usuarios").select("activo, estado").eq("is_deleted", false).limit(5000),
        ]);
        if (error) throw new Error(error.message);
        if (oficinasRes.error) throw new Error(oficinasRes.error.message);
        const todos = conteosRes.data ?? [];
        return json({
          usuarios: data ?? [], total: count ?? 0,
          oficinas: oficinasRes.data ?? [], roles: ROLES_USUARIO,
          conteos: {
            todos: todos.length,
            activos: todos.filter((u) => u.activo).length,
            inactivos: todos.filter((u) => !u.activo && u.estado !== "pendiente").length,
            pendientes: todos.filter((u) => u.estado === "pendiente").length,
          },
        });
      }

      case "habilitar_usuario": {
        const falta = requiereActor(); if (falta) return falta;
        const nuevoActivo = body.activo === true;
        const { data: previo, error: errPrevio } = await supabase.from("usuarios")
          .select(SELECT_USUARIO_PENDIENTE)
          .eq("id", String(body.id ?? ""))
          .eq("is_deleted", false)
          .maybeSingle();
        if (errPrevio) throw new Error(errPrevio.message);
        if (!previo) return json({ error: "Usuario no encontrado" }, 404);
        if (previo.id === actor!.id && !nuevoActivo) {
          return json({ error: "No puedes desactivar tu propia cuenta" }, 409);
        }
        if (previo.activo === nuevoActivo && previo.estado !== "pendiente") {
          return json({ usuario: previo, changed: false });
        }
        const nuevoEstado = nuevoActivo ? "activo" : "inactivo";
        const { data, error } = await supabase.from("usuarios")
          .update({ activo: nuevoActivo, estado: nuevoEstado, updated_at: new Date().toISOString() })
          .eq("id", previo.id)
          .select(SELECT_USUARIO_PENDIENTE).single();
        if (error) throw new Error(error.message);
        await supabase.from("audit_logs").insert({
          performed_by: actor!.id,
          action: nuevoActivo ? "activate_user" : "deactivate_user",
          target_user_id: previo.id,
          target_resource_type: "usuarios",
          target_resource_id: previo.id,
          details: {
            target_email: previo.email_laboral, target_nombre: previo.nombre_completo,
            old_activo: previo.activo, new_activo: nuevoActivo,
            old_estado: previo.estado, new_estado: nuevoEstado, via: "MOVI Center (Cricket)",
          },
        });
        return json({ usuario: data, changed: true });
      }

      case "enviar_acceso": {
        const falta = requiereActor(); if (falta) return falta;
        const { data: usuario, error: errU } = await supabase.from("usuarios")
          .select("id, nombre_completo, email_laboral, activo, estado")
          .eq("id", String(body.id ?? ""))
          .eq("is_deleted", false)
          .maybeSingle();
        if (errU) throw new Error(errU.message);
        if (!usuario) return json({ error: "Usuario no encontrado" }, 404);
        if (!usuario.email_laboral) return json({ error: "El usuario no tiene correo laboral" }, 409);
        const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-login-code`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
            "apikey": Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
          },
          body: JSON.stringify({ email: usuario.email_laboral, platform: "movi" }),
        });
        if (res.status === 429) {
          return json({ ok: true, enviado: false, aviso: "Ya se envió un código hace poco; espera unos minutos para reenviar." });
        }
        if (!res.ok) {
          const detalle = (await res.text()).slice(0, 300);
          return json({ error: `send-login-code respondió ${res.status}: ${detalle}` }, 502);
        }
        return json({ ok: true, enviado: true, email: usuario.email_laboral });
      }

      default:
        return json({ error: `Acción no soportada: ${action}` }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
