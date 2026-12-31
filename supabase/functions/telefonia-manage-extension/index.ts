import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  pbxWith,
  pbxCreateExtension,
  pbxUpdateExtension,
  pbxFindByNumber,
  generarPasswordPBX,
} from "../_shared/yeastarPbx.ts";
import { getSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

// Alta / edición de una extensión en el conmutador y su registro en la base de
// MOVI. El acceso al PBX vive en `_shared/yeastarPbx.ts` (TCP+TLS crudo y API
// v1.0 con sesión `websession`): la OpenAPI está denegada para este usuario y
// `fetch` no acepta la cadena X.509 v1 del conmutador.
//
// Guardia: sesión de Administrador activo.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  "Content-Type": "application/json",
};

interface ManageExtensionPayload {
  action: "create" | "update";
  usuario_id: string;
  extension: string;
  first_name: string;
  last_name: string;
  email_addr?: string;
  mobile_number?: string;
  user_password?: string;
}

function jsonOk(data: Record<string, unknown>): Response {
  return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
}
function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = getSupabaseSecretKey()!;
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // ── Autorización ────────────────────────────────────────────────────────
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return jsonError("No authorization header", 401);
    const { data: authData, error: authError } = await adminClient.auth.getUser(jwt);
    if (authError || !authData?.user) return jsonError("Invalid token", 401);

    const { data: usuario } = await adminClient
      .from("usuarios")
      .select("id, rol, activo, is_deleted")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (!usuario) return jsonError("User not found in system", 403);
    if (!["admin", "administrador"].includes(usuario.rol?.toLowerCase())) {
      return jsonError("Insufficient permissions", 403);
    }

    const payload: ManageExtensionPayload = await req.json();
    if (!payload.action || !payload.usuario_id || !payload.extension) {
      return jsonError("Missing required fields: action, usuario_id, extension", 400);
    }
    if (!["create", "update"].includes(payload.action)) {
      return jsonError("action debe ser 'create' o 'update'", 400);
    }
    if (!payload.first_name || !payload.last_name) {
      return jsonError("Missing required fields: first_name, last_name", 400);
    }

    const { data: configRow } = await adminClient
      .from("telefonia_config")
      .select("api_mode")
      .limit(1)
      .maybeSingle();
    const apiMode = configRow?.api_mode || "mock";

    let pbxResult: { success: boolean; yeastarId?: string; message: string; userPassword?: string };

    if (apiMode === "mock") {
      pbxResult = {
        success: true,
        yeastarId: `mock-${Date.now()}`,
        message: `[MOCK] Extension ${payload.extension} ${payload.action === "create" ? "created" : "updated"}`,
      };
    } else {
      const generado = !payload.user_password;
      const body: Record<string, unknown> = {
        type: "SIP",
        number: payload.extension,
        caller_id: `${payload.first_name} ${payload.last_name}`.trim(),
        presence_status: "available",
        user_password: payload.user_password || generarPasswordPBX(),
      };
      if (payload.email_addr) body.email_addr = payload.email_addr;
      if (payload.mobile_number) body.mobile_number = payload.mobile_number;

      const r = await pbxWith(async (sid) => {
        const actual = await pbxFindByNumber(sid, payload.extension);
        if (payload.action === "create") {
          if (actual) return { dup: true as const, res: null };
          return { dup: false as const, res: await pbxCreateExtension(sid, body) };
        }
        if (!actual?.id) return { missing: true as const, res: null };
        return { missing: false as const, res: await pbxUpdateExtension(sid, { ...body, id: actual.id }) };
      });

      if (r.dup) return jsonError(`La extensión ${payload.extension} ya existe en el conmutador`, 409);
      if (r.missing) return jsonError(`La extensión ${payload.extension} no existe en el conmutador`, 404);
      if (r.res!.errcode !== 0) {
        return jsonError(
          `El conmutador rechazó la operación: ${r.res!.errcode} ${r.res!.errmsg ?? ""}`.trim(),
          502,
        );
      }

      const newId = (r.res!.json?.id ?? (r.res!.json?.data as any)?.id ?? null) as number | null;
      pbxResult = {
        success: true,
        yeastarId: newId ? String(newId) : undefined,
        message: `Extension ${payload.extension} ${payload.action === "create" ? "created" : "updated"} in PBX`,
        ...(payload.action === "create" && generado ? { userPassword: String(body.user_password) } : {}),
      };
    }

    // ── Registro local (mismo comportamiento que la versión anterior) ───────
    const { data: existingAssignment } = await adminClient
      .from("telefonia_usuarios")
      .select("id")
      .eq("usuario_id", payload.usuario_id)
      .eq("extension", payload.extension)
      .maybeSingle();

    if (existingAssignment) {
      await adminClient
        .from("telefonia_usuarios")
        .update({
          estado: "activo",
          yeastar_extension_id: pbxResult.yeastarId || null,
          last_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", existingAssignment.id);
    } else {
      await adminClient.from("telefonia_usuarios").insert({
        usuario_id: payload.usuario_id,
        extension: payload.extension,
        tipo: "sip",
        estado: "activo",
        yeastar_extension_id: pbxResult.yeastarId || null,
        last_synced_at: new Date().toISOString(),
      });
    }

    await adminClient
      .from("telefonia_extensiones")
      .update({
        estado: "asignada",
        usuario_asignado_id: payload.usuario_id,
        updated_at: new Date().toISOString(),
      })
      .eq("extension", payload.extension);

    await adminClient
      .from("usuarios")
      .update({ extension_telefonica: payload.extension })
      .eq("id", payload.usuario_id);

    return jsonOk({
      success: true,
      message: pbxResult.message,
      yeastar_id: pbxResult.yeastarId || null,
      ...(pbxResult.userPassword
        ? { user_password: pbxResult.userPassword, nota: "Contraseña generada automáticamente" }
        : {}),
    });
  } catch (err: unknown) {
    return jsonError((err as Error)?.message || "Internal error", 500);
  }
});
