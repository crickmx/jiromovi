import { createClient } from "jsr:@supabase/supabase-js@2";
import { getSupabaseSecretKey, getSupabasePublishableKey } from "../_shared/supabaseKeys.ts";

const UCCPBX_CA = `-----BEGIN CERTIFICATE-----
MIIFHjCCAwYCCQDigYY7NhwbazANBgkqhkiG9w0BAQsFADBQMQswCQYDVQQGEwJD
TjEPMA0GA1UECAwGRnVKaWFuMQ8wDQYDVQQHDAZYaWFNZW4xETAPBgNVBAoMCFNv
ZnR3YXJlMQwwCgYDVQQDDANQQlgwIBcNMjEwODEzMDc1NDU1WhgPMjEyMTA3MjAw
NzU0NTVaMFAxCzAJBgNVBAYTAkNOMQ8wDQYDVQQIDAZGdUppYW4xDzANBgNVBAcM
BlhpYU1lbjERMA8GA1UECgwIU29mdHdhcmUxDDAKBgNVBAMMA1BCWDCCAiIwDQYJ
KoZIhvcNAQEBBQADggIPADCCAgoCggIBAJQq4Yo2FHcPerQDhw7pk594T8ZmxHdR
GX7kYYy3shKPA5yjQxzmP2Ka45XB/mw8Uvktu8pA7ueqllCIlpGSjubT+7YpaO6B
k05Tx+TUYHro1udmkdhgaZ4uH2V6cYFNpy3nQbwlqdb8SkEVuUiaiOBpjjn679TK
Mz3dkDrGZRJpLSyVJy7ur858yHv0C+Nt9BOJa23K7YFxgrWwSCjsk3SMthhhMubp
fOcTvNhF/ahEKJxndoSltrH6VIvimteH/U5goHs67YACZPKbvje7u4YIXSR0KUrs
WHuCYQkANcZGOXIdnrfrviU4JmW92lfdS3L6KyT6xG644MBUFhB3zBWy1garlMFv
auH+Ek76S1/AuBYBwZGZQP5Xxxdu4JVYAmK6LDwKO7YYapjBbD0AOOIaa5fTsesq
PhqCgNCHLqb2KqD8pKZynpQ2Gcbz/Y4oW6zCZ8zTQ6VWEpeBWSmifAIW7aYW2qbY
fI22ErRjQv5ES+2zYRQk5EJQPQNDZhfDDt32WksRcKgt5qQnB31FTk6AZxPxQyJ/
sYRGpTZFqHRaolky2e1BtCONT7HTZMxpbp5hsu2QE1XyZGB5rDs62hgibP4eYMvx
ImrAHWOiJ2eY5ZK2DpddyQ0tTrtO1GPkrVraNR7rToS/z/W/QsQO6h2rNSOgyhFn
CW00H2XkchlxAgMBAAEwDQYJKoZIhvcNAQELBQADggIBAFo4t47IGfW2IUc5CXKp
r598z7giRWgNH2dnL/anox3smlXDU1qXrVS2IbtHsmCniRw+iIVUOlCayONYwsxN
BBGDYYpQT4Djm1fcKQvO+ftIwGhSnpW9MssA4CzUIhTnqb/xdoCkAP+p0QkSMdD/
6dX0Cpdje/434sbmZ/9k3g6cNZ+OhI9A5n0RFeVccX/AccJBJ1q09h1FogofmqZd
6RnU99P4jhT1EJF4IHqyAjplFA10jadsWEWzvVSe2q2GcYwTa8Rkm4xSOlHpQCqd
ziMo69rxgrYzL7OPV0tO43y1wMdaQ8wBio6zO7ZL5Q3rUkcvi60sYD2yxvsbq4zT
6Ov0CjXmx8xx5trkMvCaAqr78/zdJ2CtSkOYKle6TKbwLZ18TxjA1qI6xFg/rHU+
hYNM1aqGH6OOyK1lOXjHvDAz/2YT2TYGh9kzeNuZbFG59zMgR+FNetI9QFoizTbx
c1hAQl+LULUuyyxytUoEmiKTck6lcqTTUWyEYcNZNgROUEruf3/kM5axN8L4Dmxb
KWVGvccdF/RBXDR0fFDPGbpwae/LHjqut62z9c2NJmgOgZBaZhi3CHd4BQLgb21X
x+jvOfAzyAdqFmBaP4JXDWxzTEiiCD2iDY4EbYMASLORbmnwLGFV6ES8cp5F5PHX
6LZwwpBN27UOUY29cNCFNZsF
-----END CERTIFICATE-----`;

// 🔴 Servidor VIGENTE. El 74.208.52.157 (VPS de Hermes) quedó muerto: port 8088
// cerrado. Migrado el 2026-08-05 a 159.54.138.29.
const PBX_HOST = "159.54.138.29";
const PBX_PORT = 8088;
const UA = "Mozilla/5.0 (compatible; MOVI-CDR/1.0)";
const ENCODED_FALLBACK = "MGVlZjM5OGZkYWFjZmUxNjk4ODcyMmVkZTU5NjQzNGM=";

// Confirmed 2026-07-17 via the PBX web UI network trace: the front-end fetches
// CDR from /api/v2.0/cdr/search (NOT v1.0, NOT cdr/list) using `time_begin` /
// `time_end` (NOT start_time/end_time).
// v1.0 cdr/list and cdr/search both exist and return errcode 0 but ALWAYS
// total_number: 0 no matter the params -- they are effectively dead/unused
// endpoints on this deployment. v2.0 returned real data (162 records/30d)
// matching the admin UI exactly.
//
// ATENCION 2026-08-10: el servidor nuevo (159.54.138.29) espera y devuelve la
// fecha en **DD/MM/YYYY HH:mm:ss** (el viejo usaba MM/DD/YYYY). Con el orden
// viejo el poll nunca cruzaba con el rango real y el CDR devolvía total=0
// siempre, aunque el login y la query funcionaran bien (errcode=0).
//
// v2.0 CDR shape does not have a flat `disposition`/`status`/`timestamp`
// field like the public v1.0 docs describe. Relevant fields actually present:
//   call_type: "Inbound" | "Outbound"
//   call_from_number: caller's number
//   call_to_number: first routing target (often an IVR/AI-receptionist code
//                   like 6200/7000/7003, NOT the human extension)
//   second_participant_number: the human extension the call was routed to
//                              (empty string if the call never left the IVR)
//   last_participant_number: final destination extension (also set when
//                            it's "Voicemail <name><ext>")
//   last_status: "ANSWERED" | "VOICEMAIL" | "ABANDONED" | ... (this is the
//                real disposition field for this API version)
//   time: "DD/MM/YYYY HH:mm:ss" string (PBX display timezone, MX = UTC-6)

const MISSED = new Set([
  "VOICEMAIL", "ABANDONED", "NO ANSWER", "NO ANSWERED", "NOANSWER",
  "NO_ANSWER", "BUSY", "FAILED", "CANCEL", "MISSED",
]);
const IVR = new Set(["6200", "7000", "7001", "7002", "7003", "8000", "8001"]);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,Apikey",
};

// ===== Guardia de autenticación MOVI =====
// Esta función es SOLO INTERNA (cron / SQL / otras funciones): `roles: []`
// significa que ninguna sesión de usuario entra; solo llamadas con la llave de
// servicio. Sin esta guardia la función queda invocable por cualquiera desde
// Internet (el gateway no exige cabecera).
const __moviOkSecrets = new Set<string>();

function __jwtRole(bearer: string): string {
  try {
    const b64 = bearer.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return String(payload?.role ?? "");
  } catch {
    return "";
  }
}

async function __moviGuard(
  req: Request,
  opts: { roles: string[]; allowService: boolean },
): Promise<Response | null> {
  const h = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Content-Type": "application/json",
  };
  const deny = (status: number, msg: string) =>
    new Response(JSON.stringify({ success: false, error: msg }), { status, headers: h });

  const url = Deno.env.get("SUPABASE_URL")!;
  const legacyService = getSupabaseSecretKey() ?? "";
  const anon = getSupabasePublishableKey() ?? legacyService;
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const apikeyHdr = (req.headers.get("apikey") ?? "").trim();

  if (opts.allowService) {
    for (const k of [bearer, apikeyHdr]) {
      if (!k) continue;
      if (legacyService && k === legacyService) return null;
      if (k.startsWith("sb_secret_")) {
        if (__moviOkSecrets.has(k)) return null;
        const r = await fetch(`${url}/auth/v1/admin/users?per_page=1`, { headers: { apikey: k } });
        await r.body?.cancel();
        if (r.ok) {
          __moviOkSecrets.add(k);
          return null;
        }
      }
      // El gateway convierte una llave sb_secret_ en un JWT con role=service_role.
      if (k.startsWith("eyJ") && __jwtRole(k) === "service_role") {
        if (__moviOkSecrets.has(k)) return null;
        const r = await fetch(`${url}/auth/v1/admin/users?per_page=1`, {
          headers: { Authorization: `Bearer ${k}`, apikey: anon },
        });
        await r.body?.cancel();
        if (r.ok) {
          __moviOkSecrets.add(k);
          return null;
        }
      }
    }
  }

  if (!bearer || !bearer.startsWith("eyJ")) return deny(401, "No autenticado");
  if (opts.roles.length === 0) return deny(403, "No autorizado");
  const ur = await fetch(`${url}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${bearer}`, apikey: anon },
  });
  if (!ur.ok) {
    await ur.body?.cancel();
    return deny(401, "No autenticado");
  }
  const user = await ur.json();
  if (!user?.id) return deny(401, "No autenticado");
  const q = await fetch(
    `${url}/rest/v1/usuarios?id=eq.${encodeURIComponent(user.id)}&select=rol,activo,is_deleted`,
    { headers: { Authorization: `Bearer ${legacyService}`, apikey: legacyService } },
  );
  const rows = q.ok ? await q.json() : [];
  const me = Array.isArray(rows) ? rows[0] : null;
  if (!me || me.activo === false || me.is_deleted === true || !opts.roles.includes(me.rol)) {
    return deny(403, "No autorizado");
  }
  return null;
}
// ===== fin guardia =====

function buildRequest(method: string, path: string, bodyStr: string, extra: string[]): Uint8Array {
  const bodyBytes = new TextEncoder().encode(bodyStr);
  const headers = [
    `${method} ${path} HTTP/1.0`,
    `Host: ${PBX_HOST}:${PBX_PORT}`,
    `User-Agent: ${UA}`,
    `Content-Type: application/json`,
    `Content-Length: ${bodyBytes.length}`,
    ...extra, "", "",
  ].join("\r\n");
  const hBytes = new TextEncoder().encode(headers);
  const out = new Uint8Array(hBytes.length + bodyBytes.length);
  out.set(hBytes); out.set(bodyBytes, hBytes.length);
  return out;
}

async function pbxRequest(
  path: string,
  opts: { method?: string; body?: string; websession?: string },
): Promise<{ bodyText: string; setCookie?: string }> {
  const method = (opts.method ?? "GET").toUpperCase();
  const extra: string[] = [];
  if (opts.websession) extra.push(`Cookie: websession=${opts.websession}`);
  const packet = buildRequest(method, path, opts.body ?? "", extra);
  const tcp = await Deno.connect({ hostname: PBX_HOST, port: PBX_PORT });
  const tls = await Deno.startTls(tcp, { hostname: "www.UCCPBX.com", caCerts: [UCCPBX_CA] });
  try {
    let sent = 0;
    while (sent < packet.length) sent += await tls.write(packet.subarray(sent));
    const chunks: Uint8Array[] = [];
    const buf = new Uint8Array(32768);
    while (true) {
      let n: number | null;
      try { n = await tls.read(buf); } catch { break; }
      if (n === null) break;
      chunks.push(buf.slice(0, n));
    }
    const total = chunks.reduce((s, c) => s + c.length, 0);
    const all = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { all.set(c, off); off += c.length; }
    const text = new TextDecoder().decode(all);
    const sep = text.indexOf("\r\n\r\n");
    const rawHeaders = sep >= 0 ? text.slice(0, sep) : text;
    const bodyText = sep >= 0 ? text.slice(sep + 4) : "";
    const cookieLine = rawHeaders.split("\r\n").find(l => l.toLowerCase().startsWith("set-cookie:") && l.includes("websession="));
    let setCookie: string | undefined;
    if (cookieLine) { const m = cookieLine.match(/websession=([^;]+)/i); if (m) setCookie = m[1]; }
    return { bodyText, setCookie };
  } finally { try { tls.close(); } catch { /* ignore */ } }
}

async function pbxLogin(user: string, encodedPass: string): Promise<string> {
  console.log(`LOGIN: user="${user}" pass_len=${encodedPass.length} pass_match=${encodedPass === ENCODED_FALLBACK}`);
  const { bodyText, setCookie } = await pbxRequest("/api/v1.0/login", {
    method: "POST",
    body: JSON.stringify({ username: user, password: encodedPass, language: "es", supportcrx: true, linkus_devicemark: "movi-cdr-poll", login_link_type: "all" }),
  });
  console.log(`LOGIN response: ${bodyText.slice(0, 200)}`);
  const data = JSON.parse(bodyText);
  if (data.errcode !== 0) throw new Error(`PBX login: ${JSON.stringify(data)}`);
  const session = setCookie ?? data.websession ?? data.token;
  if (!session) throw new Error("No websession in login response");
  return session as string;
}

async function pbxLogout(websession: string): Promise<void> {
  try { await pbxRequest("/api/v1.0/logout", { method: "POST", websession }); } catch (_) { /* ignore */ }
}

function mxDate(d: Date): string {
  // DD/MM/YYYY HH:mm:ss en hora de México (UTC-6, sin horario de verano desde 2022).
  const l = new Date(d.getTime() - 6 * 3600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(l.getUTCDate())}/${p(l.getUTCMonth() + 1)}/${l.getUTCFullYear()} ${p(l.getUTCHours())}:${p(l.getUTCMinutes())}:${p(l.getUTCSeconds())}`;
}

function parseMx(raw: string): string {
  const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/); // DD/MM/YYYY HH:mm:ss
  if (!m) return new Date().toISOString();
  return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4] + 6, +m[5], +m[6])).toISOString();
}

async function getCdr(websession: string, startStr: string, endStr: string): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  let page = 1;
  while (true) {
    const qs = new URLSearchParams({
      time_begin: startStr, time_end: endStr,
      sort_by: "time", order_by: "desc",
      page: String(page), page_size: "100",
    });
    const { bodyText } = await pbxRequest(`/api/v2.0/cdr/search?${qs}`, { websession });
    let d: Record<string, unknown>;
    try { d = JSON.parse(bodyText); } catch { break; }
    console.log(`CDR page=${page} errcode=${d.errcode} total=${d.total_number}`);
    if (d.errcode !== 0) { console.error("CDR err:", bodyText.slice(0, 300)); break; }
    const recs = (d.data ?? []) as Record<string, unknown>[];
    all.push(...recs);
    if (recs.length < 100 || all.length >= Number(d.total_number ?? 0)) break;
    page++;
  }
  return all;
}

function norm(p: string): string { return (p || "").replace(/\D/g, ""); }

function renderVars(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{\\{${k}\\}\\}`, "g"), v || "");
  }
  return out;
}

interface NotifTemplate { activa: boolean; titulo: string; cuerpo: string }

// Lee el tipo/plantilla editable desde Admin > Notificaciones Transaccionales
// (codigo "llamada_perdida") para poder editar/activar-desactivar la campanita
// sin tocar código. Si no existe (no debería pasar), cae a los textos de siempre.
async function loadNotifTemplate(db: ReturnType<typeof createClient>): Promise<NotifTemplate> {
  const { data: tipo } = await db.from("correo_tipos_notificacion")
    .select("id, activo, enviar_notificacion")
    .eq("codigo", "llamada_perdida").maybeSingle();

  if (!tipo) {
    return { activa: true, titulo: "Llamada perdida", cuerpo: "Llamada perdida en tu extensión {{extension}} de {{caller_display}}" };
  }

  const { data: plantilla } = await db.from("correo_plantillas")
    .select("notificacion_titulo, notificacion_cuerpo")
    .eq("tipo_notificacion_id", tipo.id).eq("es_plantilla_default", true).maybeSingle();

  return {
    activa: Boolean(tipo.activo) && Boolean(tipo.enviar_notificacion),
    titulo: plantilla?.notificacion_titulo || "Llamada perdida",
    cuerpo: plantilla?.notificacion_cuerpo || "Llamada perdida en tu extensión {{extension}} de {{caller_display}}",
  };
}

function variants(raw: string): string[] {
  const d = norm(raw);
  const s = new Set([d]);
  if (d.startsWith("521") && d.length === 13) {
    s.add("52" + d.slice(3)); s.add(d.slice(3)); s.add(d.slice(2));
  } else if (d.startsWith("52") && d.length === 12) {
    s.add(d.slice(2));
  }
  if (d.length > 10) s.add(d.slice(-10));
  return Array.from(s).filter(Boolean);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });

  const __denied = await __moviGuard(req, { roles: [], allowService: true });
  if (__denied) return __denied;

  const pbxUser = (Deno.env.get("YEASTAR_PBX_USERNAME") || "").trim();
  const pbxPassRaw = (Deno.env.get("YEASTAR_PBX_PASSWORD_ENCODED") || "").trim();
  const pbxPass = pbxPassRaw || ENCODED_FALLBACK;
  const sbUrl = Deno.env.get("SUPABASE_URL") || "";
  const sbKey = getSupabaseSecretKey() || "";

  console.log(`INIT: user="${pbxUser}" pass_from_secret=${pbxPassRaw.length > 0} pass_len=${pbxPass.length}`);

  if (!pbxUser) {
    return new Response(JSON.stringify({ error: "Missing PBX username" }), {
      status: 500, headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { /* no body */ }
  const mins = parseInt(String(body.lookback_minutes ?? 3), 10);
  const dryRun = Boolean(body.dry_run); // when true: detect + report but never write to DB or push

  const db = createClient(sbUrl, sbKey);
  const results: unknown[] = [];
  let session: string | null = null;

  try {
    session = await pbxLogin(pbxUser, pbxPass);
    const now = new Date();
    const from = new Date(now.getTime() - mins * 60000);
    const s = mxDate(from);
    const e = mxDate(now);
    console.log(`Poll: ${s} → ${e} (${mins}m)`);

    const recs = await getCdr(session, s, e);
    console.log(`CDR fetched: ${recs.length}`);
    if (recs.length > 0) {
      console.log("CDR keys:", Object.keys(recs[0]).join(","));
    }

    const notifTemplate = await loadNotifTemplate(db);

    for (const rec of recs) {
      const callType = String(rec.call_type ?? "").trim();
      if (callType.toLowerCase() === "outbound") { console.log("Skip outbound"); continue; }

      const caller = norm(String(rec.call_from_number ?? rec.call_from ?? "")) || "Desconocido";

      // The human extension is second_participant_number when the call left the
      // IVR/AI-receptionist layer; otherwise fall back to last_participant_number
      // or call_to_number (only useful if it's a direct-dial, non-IVR extension).
      const ext = norm(String(
        rec.second_participant_number || rec.last_participant_number || rec.call_to_number || ""
      ));

      const status = String(rec.last_status ?? rec.disposition ?? rec.status ?? "").toUpperCase().trim();

      if (!MISSED.has(status)) { console.log(`Skip status=${status}`); continue; }
      if (!ext || !/^\d{3,4}$/.test(ext) || IVR.has(ext)) {
        console.log(`Skip IVR/invalid ext=${ext}`); continue;
      }

      const tRaw = String(rec.time ?? "");
      const callTime = tRaw ? parseMx(tRaw) : now.toISOString();

      const ws = new Date(new Date(callTime).getTime() - 60000).toISOString();
      const we = new Date(new Date(callTime).getTime() + 60000).toISOString();
      const { data: ex } = await db.from("llamadas_perdidas").select("id")
        .eq("extension", ext).eq("caller_number", caller)
        .gte("call_time", ws).lte("call_time", we).limit(1);
      if (ex && ex.length > 0) { console.log(`Dedup: ${caller}→${ext}`); continue; }

      const { data: ur } = await db.from("usuarios").select("id,nombre,nombre_completo")
        .eq("extension_telefonica", ext).limit(1);
      const uid: string | null = (ur?.[0] as any)?.id ?? null;

      // Llamada interna (ext a ext, ej. una transferencia): call_from_number es
      // la extensión del que llama, no un número externo. Se muestra ext+nombre
      // y NO se ofrece CTA de llamar/WhatsApp (no aplica).
      const isInternalCaller = caller !== "Desconocido" && /^\d{3,4}$/.test(caller);
      let callerName: string | null = null;
      let callerUid: string | null = null;
      if (isInternalCaller) {
        const { data: cur } = await db.from("usuarios")
          .select("id,nombre,nombre_completo").eq("extension_telefonica", caller).limit(1);
        if (cur?.[0]) {
          const u = cur[0] as any;
          callerUid = u.id ?? null;
          callerName = u.nombre_completo || u.nombre || null;
        }
      } else if (caller !== "Desconocido") {
        for (const v of variants(caller)) {
          const { data: um } = await db.from("usuarios")
            .select("id,nombre_completo,nombre,apellido")
            .or(`celular_laboral.eq.${v},celular_personal.eq.${v}`).limit(1);
          if (um?.[0]) {
            const u = um[0] as any;
            callerUid = u.id ?? null;
            callerName = u.nombre_completo || [u.nombre, u.apellido].filter(Boolean).join(" ");
            break;
          }
        }
        if (!callerName) {
          for (const v of variants(caller)) {
            const { data: cm } = await db.from("contactos")
              .select("nombre,apellido").eq("telefono", v).limit(1);
            if (cm?.[0]) {
              const c = cm[0] as any;
              callerName = [c.nombre, c.apellido].filter(Boolean).join(" ");
              break;
            }
          }
        }
      }

      const disp = isInternalCaller
        ? (callerName ? `${callerName} (ext. ${caller})` : `ext. ${caller}`)
        : (callerName ? `${callerName} (${caller})` : caller);
      const templateVars = {
        extension: ext,
        caller_number: caller,
        caller_name: callerName || caller,
        caller_display: disp,
      };
      const titulo = renderVars(notifTemplate.titulo, templateVars);
      const msgBody = renderVars(notifTemplate.cuerpo, templateVars);

      if (!dryRun) {
        await db.from("llamadas_perdidas").insert({
          extension: ext, caller_number: caller, call_time: callTime,
          usuario_id: uid, caller_nombre: callerName, caller_usuario_id: callerUid,
          notificado: false, leido: false,
        });

        if (uid && notifTemplate.activa) {
          await db.from("notificaciones").insert({
            tipo: "llamada_perdida", titulo,
            mensaje: msgBody,
            // Llamada interna: sin CTA, solo se muestra ext+nombre en el mensaje.
            accion_url: isInternalCaller ? null : "/admin/telefonia",
            leida: false, usuario_id: uid,
            metadata: { caller_number: caller, caller_name: callerName, extension: ext, is_internal: isInternalCaller },
          });
          try {
            await fetch(`${sbUrl}/functions/v1/send-push-notification`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${sbKey}` },
              body: JSON.stringify({
                usuario_id: uid, title: titulo,
                body: msgBody,
                url: "/admin/telefonia", tag: "missed-call", caller_number: caller,
              }),
            });
          } catch (pe) { console.error("Push:", (pe as Error).message); }
        } else if (uid && !notifTemplate.activa) {
          console.log(`Notificacion desactivada en Admin > Notificaciones Transaccionales: ${caller}→${ext}`);
        }
        console.log(`Inserted: ${caller}→${ext} uid=${uid}`);
      } else {
        console.log(`[dry_run] Would insert: ${caller}→${ext} uid=${uid} status=${status}`);
      }

      results.push({ extension: ext, caller, callerName, status, callTime, uid });
    }

    await pbxLogout(session);
    return new Response(
      JSON.stringify({ success: true, dry_run: dryRun, processed: results.length, results }),
      { status: 200, headers: { ...cors, "Content-Type": "application/json" } },
    );
  } catch (err) {
    if (session) await pbxLogout(session).catch(() => {});
    console.error("Fatal:", (err as Error).message);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500, headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
