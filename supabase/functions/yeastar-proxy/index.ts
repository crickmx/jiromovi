import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  pbxWith,
  pbxLogin,
  pbxListExtensions,
  pbxCreateExtension,
  pbxUpdateExtension,
  pbxDeleteExtension,
  pbxFindByNumber,
  pbxCdr,
  pbxReachable,
  pbxRequest,
  generarPasswordPBX,
} from "../_shared/yeastarPbx.ts";
import { getSupabaseSecretKey, isSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

// Proxy del conmutador Yeastar (UCCPBX). Todo pasa por `_shared/yeastarPbx.ts`,
// que habla TCP+TLS crudo y usa la API v1.0 con sesión `websession`: la OpenAPI
// está denegada para este usuario y el `fetch` de Deno no acepta la cadena
// X.509 v1 que presenta el PBX (ver las notas de ese archivo).
//
// Guardia: sesión de Administrador activo, o la llave de servicio (llamadas
// internas tipo cron). Se conserva el endurecimiento anterior: NO hay proxy
// libre de endpoints ni forma de desactivar la validación TLS desde el cliente.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

function ok(data: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: cors });
}
function fail(message: string, status = 400): Response {
  return ok({ success: false, message }, status);
}

function jwtRole(bearer: string): string {
  try {
    const b64 = bearer.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return String(payload?.role ?? "");
  } catch {
    return "";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = getSupabaseSecretKey()!;
    const sb = createClient(supabaseUrl, serviceKey);

    // ── Autorización ────────────────────────────────────────────────────────
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return fail("No autenticado", 401);

    const isService = isSupabaseSecretKey(jwt) || jwtRole(jwt) === "service_role";
    if (!isService) {
      const { data: authData, error: authErr } = await sb.auth.getUser(jwt);
      if (authErr || !authData?.user) return fail("No autenticado", 401);
      const { data: me } = await sb
        .from("usuarios")
        .select("rol, activo, is_deleted")
        .eq("id", authData.user.id)
        .maybeSingle();
      if (!me || me.rol !== "Administrador" || me.activo === false || me.is_deleted === true) {
        return fail("No autorizado", 403);
      }
    }

    // ── Parámetros: se aceptan planos y anidados en `payload` ───────────────
    const body = await req.json().catch(() => ({}));
    const { action, endpoint: _ignored, payload, ...flat } = body ?? {};
    const params: Record<string, any> = {
      ...flat,
      ...(payload && typeof payload === "object" ? payload : {}),
    };

    switch (action) {
      case "test_connection":
        try {
          await pbxLogin();
          return ok({ success: true, message: "Conexión exitosa al conmutador Yeastar" });
        } catch (e) {
          return ok({ success: false, message: (e as Error).message });
        }

      case "list_extensions": {
        const { total, extensions } = await pbxWith((sid) => pbxListExtensions(sid));
        return ok({ success: true, total_number: total, extensions, data: extensions });
      }

      case "create_extension":
        return await crearExtension(params);

      case "update_extension":
        return await actualizarExtension(params);

      case "delete_extension":
        return await eliminarExtension(params);

      case "diagnose_connection":
        return await diagnosticoConexion();

      case "get_pbx_info":
        return await infoPbx();

      case "probe_api_versions":
        return await probarVersionesApi();

      case "probe_endpoints":
        return await probarEndpoints();

      default:
        return fail(`Acción no permitida: ${action || "(ninguna)"}`, 400);
    }
  } catch (e) {
    return fail((e as Error)?.message || "Error interno", 500);
  }
});

// ── Extensiones ──────────────────────────────────────────────────────────────

/** Traduce el contrato del front (`first_name`/`last_name`/`extension`) al del PBX. */
function cuerpoExtension(params: Record<string, any>, conPassword: boolean) {
  const number = String(params.number ?? params.extension ?? "").trim();
  const callerId = String(
    params.caller_id ?? [params.first_name, params.last_name].filter(Boolean).join(" "),
  ).trim();
  const out: Record<string, unknown> = {
    type: params.type || "SIP",
    number,
    caller_id: callerId,
    presence_status: params.presence_status || "available",
  };
  if (params.email_addr) out.email_addr = params.email_addr;
  if (params.mobile_number) out.mobile_number = params.mobile_number;
  if (params.role_id) out.role_id = params.role_id;
  if (conPassword) {
    out.user_password = params.user_password || params.registration_password || generarPasswordPBX();
  } else if (params.user_password || params.registration_password) {
    out.user_password = params.user_password || params.registration_password;
  }
  const generado = conPassword && !params.user_password && !params.registration_password;
  return { out, number, callerId, generado };
}

async function crearExtension(params: Record<string, any>) {
  const { out, number, callerId, generado } = cuerpoExtension(params, true);
  if (!number) return fail("Falta el número de extensión");
  if (!callerId) return fail("Falta el nombre (caller_id)");

  const res = await pbxWith(async (sid) => {
    const dup = await pbxFindByNumber(sid, number);
    if (dup) return { dup: true as const, res: null };
    return { dup: false as const, res: await pbxCreateExtension(sid, out) };
  });
  if (res.dup) return fail(`La extensión ${number} ya existe en el conmutador`);
  if (res.res!.errcode !== 0) {
    return fail(
      `El conmutador rechazó la creación: ${res.res!.errcode} ${res.res!.errmsg ?? ""}`.trim(),
    );
  }
  const newId = (res.res!.json?.id ?? (res.res!.json?.data as any)?.id ?? null) as number | null;
  return ok({
    success: true,
    message: `Extensión ${number} creada en el conmutador`,
    yeastarId: newId ? String(newId) : undefined,
    ...(generado
      ? { user_password: out.user_password, nota: "Contraseña generada automáticamente" }
      : {}),
  });
}

async function actualizarExtension(params: Record<string, any>) {
  const { out, number } = cuerpoExtension(params, false);
  if (!number) return fail("Falta el número de extensión");

  const res = await pbxWith(async (sid) => {
    const actual = await pbxFindByNumber(sid, number);
    if (!actual?.id) return { missing: true as const, res: null };
    return { missing: false as const, res: await pbxUpdateExtension(sid, { ...out, id: actual.id }) };
  });
  if (res.missing) return fail(`La extensión ${number} no existe en el conmutador`);
  if (res.res!.errcode !== 0) {
    return fail(
      `El conmutador rechazó la actualización: ${res.res!.errcode} ${res.res!.errmsg ?? ""}`.trim(),
    );
  }
  return ok({ success: true, message: `Extensión ${number} actualizada en el conmutador` });
}

async function eliminarExtension(params: Record<string, any>) {
  const number = String(params.number ?? params.extension ?? "").trim();
  const idDirecto = params.id ? Number(params.id) : null;
  if (!number && !idDirecto) return fail("Falta el número o el id de la extensión");

  const res = await pbxWith(async (sid) => {
    const id = idDirecto ?? (await pbxFindByNumber(sid, number))?.id;
    if (!id) return { missing: true as const, res: null };
    return { missing: false as const, res: await pbxDeleteExtension(sid, Number(id)) };
  });
  if (res.missing) return fail(`La extensión ${number || idDirecto} no existe en el conmutador`);
  if (res.res!.errcode !== 0) {
    return fail(`El conmutador rechazó el borrado: ${res.res!.errcode} ${res.res!.errmsg ?? ""}`.trim());
  }
  return ok({ success: true, message: `Extensión ${number || idDirecto} eliminada del conmutador` });
}

// ── Diagnóstico (solo lectura) ───────────────────────────────────────────────

async function diagnosticoConexion() {
  const reach = await pbxReachable();
  let authenticated = false;
  let apiResponse: Record<string, unknown> = {};
  if (reach.reachable) {
    try {
      const sid = await pbxLogin();
      authenticated = true;
      const { total } = await pbxListExtensions(sid);
      await pbxRequest("/api/v1.0/logout", { method: "POST", websession: sid });
      apiResponse = { autenticacion: "OK", extensiones: total };
    } catch (e) {
      apiResponse = { error: (e as Error).message };
    }
  } else {
    apiResponse = { error: reach.error };
  }
  return ok({
    success: true,
    connection: {
      reachable: reach.reachable,
      authenticated,
      api_response: apiResponse,
      timestamp: new Date().toISOString(),
    },
  });
}

async function infoPbx() {
  const pbx_info: Record<string, any> = {
    system_info: { ok: false, status: null, data: null },
    device_info: { ok: false, status: null, data: null },
    system_status: { ok: false, status: null, data: null },
  };
  try {
    const { total } = await pbxWith((sid) => pbxListExtensions(sid));
    pbx_info.system_info = { ok: true, status: 200, data: { extensiones_registradas: total } };
  } catch (e) {
    pbx_info.system_info = { ok: false, status: null, error: (e as Error).message };
  }
  pbx_info.device_info = {
    ok: false,
    status: null,
    error: "Este conmutador no expone un endpoint de información de dispositivo",
  };
  try {
    const hoy = new Date();
    const inicio = new Date(hoy);
    inicio.setHours(0, 0, 0, 0);
    const recs = await pbxWith((sid) => pbxCdr(sid, inicio, hoy));
    pbx_info.system_status = { ok: true, status: 200, data: { llamadas_hoy: recs.length } };
  } catch (e) {
    pbx_info.system_status = { ok: false, status: null, error: (e as Error).message };
  }
  return ok({ success: true, pbx_info, timestamp: new Date().toISOString() });
}

async function probarVersionesApi() {
  const api_versions: any[] = [];

  // v1.0 con sesión web: el camino que este PBX sí autoriza.
  try {
    const sid = await pbxLogin();
    const list = await pbxListExtensions(sid);
    await pbxRequest("/api/v1.0/logout", { method: "POST", websession: sid });
    api_versions.push({
      version: "v1.0 (sesión web)",
      login_status: 200,
      login_ok: true,
      list_status: 200,
      list_ok: true,
      error: `Activa. ${list.total} extensiones.`,
    });
  } catch (e) {
    api_versions.push({
      version: "v1.0 (sesión web)",
      login_status: 403,
      login_ok: false,
      list_status: null,
      list_ok: false,
      error: (e as Error).message,
    });
  }

  // OpenAPI con token: denegada para el usuario de este conmutador.
  try {
    const res = await pbxRequest("/openapi/v1.0/get_token", {
      method: "POST",
      body: {
        username: Deno.env.get("YEASTAR_PBX_USERNAME") ?? Deno.env.get("YEASTAR_USERNAME") ?? "",
        password: Deno.env.get("YEASTAR_PBX_PASSWORD_ENCODED") ?? Deno.env.get("YEASTAR_PBX_PASSWORD") ?? "",
      },
    });
    const tokenOk = res.errcode === 0 && Boolean(res.json?.access_token);
    api_versions.push({
      version: "openapi/v1.0 (token)",
      login_status: tokenOk ? 200 : 403,
      login_ok: tokenOk,
      list_status: null,
      list_ok: false,
      error: tokenOk ? "Token obtenido." : `No utilizable: ${res.errcode} ${res.errmsg ?? ""}`.trim(),
    });
  } catch (e) {
    api_versions.push({
      version: "openapi/v1.0 (token)",
      login_status: null,
      login_ok: false,
      list_status: null,
      list_ok: false,
      error: (e as Error).message,
    });
  }

  return ok({ success: true, api_versions, timestamp: new Date().toISOString() });
}

async function probarEndpoints() {
  const sondas: Array<{ endpoint: string; method: string; body?: unknown }> = [
    { endpoint: "/api/v1.0/extension/searchsummary", method: "GET" },
    { endpoint: "/api/v1.0/extension/get?id=1", method: "GET" },
    { endpoint: "/api/v1.0/extension/create", method: "POST", body: {} },
    { endpoint: "/api/v1.0/extension/update", method: "POST", body: {} },
    { endpoint: "/api/v1.0/extension/delete?id=0", method: "GET" },
    { endpoint: "/api/v2.0/cdr/search", method: "GET" },
    { endpoint: "/openapi/v1.0/extension/list", method: "GET" },
  ];

  const endpoints: any[] = [];
  await pbxWith(async (sid) => {
    for (const s of sondas) {
      try {
        const res = await pbxRequest(s.endpoint, { method: s.method, body: s.body, websession: sid });
        const existe = res.errcode !== 10001;
        const pseudo = res.errcode === 0
          ? 200
          : res.errcode === 10001
          ? 404
          : res.errcode === 10005 || res.errcode === 10004
          ? 403
          : 400;
        endpoints.push({
          endpoint: s.endpoint,
          status: pseudo,
          available: existe,
          error: existe ? (res.errmsg ?? "OK") : "No existe en este conmutador",
        });
      } catch (e) {
        endpoints.push({
          endpoint: s.endpoint,
          status: null,
          available: false,
          error: (e as Error).message,
        });
      }
    }
  });

  const available = endpoints.filter((e) => e.available).length;
  return ok({
    success: true,
    endpoints,
    summary: { total: endpoints.length, available, unavailable: endpoints.length - available },
    timestamp: new Date().toISOString(),
  });
}
