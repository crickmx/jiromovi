import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ─────────────────────────────────────────────────────────────────────────────
// Vigilante del saldo de OpenAI.
//
// Por qué existe: el 30-nov-2026 el modulo de Comunicados dejo de generar con IA
// y el usuario solo veia "Error interno del servidor." porque la cuenta de
// OpenAI se habia quedado SIN CREDITOS (`insufficient_quota`). 19 funciones
// desplegadas dependen de la misma llave, asi que el fallo era de toda la capa
// de IA y nadie se enteró hasta que alguien lo reportó a mano.
//
// Corre por cron (una vez al dia) y avisa ANTES de que se acabe:
//
//   1. PRUEBA REAL de la llave (una peticion minima a gpt-4o-mini, costo
//      ~$0.00001). Detecta lo definitivo: saldo agotado (429
//      `insufficient_quota` / `credit_balance_exhausted`) o llave invalida.
//      Funciona con lo que YA existe: solo el secreto OPENAI_API_KEY.
//
//   2. GASTO DEL MES (opcional, mas fino) contra la Admin API de OpenAI. Da el
//      aviso "saldo bajo" mientras todavia queda saldo. Necesita estos secretos,
//      que se cargan cuando se quiera el aviso anticipado:
//        OPENAI_ADMIN_KEY        llave de administracion de la organizacion (read-only)
//        OPENAI_PRESUPUESTO_USD  presupuesto mensual (por omision 50)
//        OPENAI_ALERTA_PCT       % de presupuesto consumido que dispara el aviso (20)
//
//   3. SALDO RESTANTE si el endpoint legacy de creditos lo permite (best effort).
//
// Avisa por notificacion in-app y por correo (Resend), y NO repite el mismo
// aviso dentro de 24 h (`{"force": true}` lo salta, para probarlo).
//
// Secretos de destino (opcionales):
//   IA_ALERTA_USUARIOS  ids de `usuarios` separados por coma (por omision, Christofer)
//   IA_ALERTA_EMAILS    correos separados por coma (por omision, ccjimenez@jiro.com.mx)
// ─────────────────────────────────────────────────────────────────────────────

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const USUARIOS_POR_OMISION = ["5c22eb53-5090-49f7-9e36-7748baee5f2c"]; // Christofer Cruz Chousal
const CORREOS_POR_OMISION = ["ccjimenez@jiro.com.mx"];
const REMITENTE = "MOVI Digital <notificaciones@movi.digital>";
const TIPO = "ia_saldo";
const UN_DIA_MS = 24 * 60 * 60 * 1000;

// Las llaves de servidor aceptadas para la llamada del cron: las `sb_secret_…`
// (que Supabase inyecta en SUPABASE_SECRET_KEYS como JSON) y, mientras siga
// activa, la service_role legacy. Comparacion EXACTA, nunca `includes`.
function serverKeys(): string[] {
  const keys: string[] = [];
  try {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (raw) {
      for (const v of Object.values(JSON.parse(raw) as Record<string, unknown>)) {
        if (typeof v === "string" && v.length > 0) keys.push(v);
      }
    }
  } catch { /* variable ausente o mal formada: se ignora */ }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) keys.push(legacy);
  return keys;
}

function isServerKeyRequest(req: Request): boolean {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const apikey = (req.headers.get("apikey") || "").trim();
  const keys = serverKeys();
  return keys.some((k) => k === bearer || k === apikey);
}

function jwtRole(authHeader: string): string | null {
  try {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const part = token.split(".")[1];
    if (!part) return null;
    let b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const payload = JSON.parse(atob(b64));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

type Nivel = "ok" | "aviso" | "critico";

interface Hallazgo {
  nivel: Nivel;
  codigo: string;
  asunto: string;
  detalle: string;
  datos: Record<string, unknown>;
}

// ── 1. Prueba real de la llave ───────────────────────────────────────────────

async function probarLlave(apiKey: string): Promise<Hallazgo> {
  const datos: Record<string, unknown> = {};

  // 401 = la llave no sirve para nada; se distingue de falta de saldo.
  try {
    const resModelos = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    datos.modelosStatus = resModelos.status;
    if (resModelos.status === 401) {
      return {
        nivel: "critico",
        codigo: "ia_llave_invalida",
        asunto: "La llave de OpenAI ya no es valida",
        detalle: "La llave OPENAI_API_KEY fue rechazada (401) al listar modelos. Hay que reemplazarla en Supabase.",
        datos,
      };
    }
  } catch (e) {
    datos.modelosError = (e as Error).message;
  }

  // La peticion minima es lo que de verdad dice si hay saldo.
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      }),
    });
    const texto = await res.text();
    datos.chatStatus = res.status;

    if (res.status === 429) {
      const esSaldo = /insufficient_quota|credit_balance_exhausted|no credits remaining|billing_hard_limit_reached/i.test(texto);
      return {
        nivel: "critico",
        codigo: esSaldo ? "ia_saldo_agotado" : "ia_rate_limit",
        asunto: esSaldo
          ? "URGENTE: la IA se quedo sin saldo (OpenAI)"
          : "La IA de OpenAI esta limitando peticiones (rate limit)",
        detalle: esSaldo
          ? "La cuenta de OpenAI no tiene creditos y TODA la capa de IA esta caida (comunicados, asistente, bienvenidas, indexado). Recarga en https://platform.openai.com/settings/organization/billing/ ."
          : "OpenAI respondio 429 por limite de tasa, no por saldo. Se resuelve solo; si persiste, revisar el limite de la organizacion.",
        datos: { ...datos, respuesta: texto.slice(0, 300) },
      };
    }

    if (!res.ok) {
      return {
        nivel: "aviso",
        codigo: "ia_respuesta_inesperada",
        asunto: `El proveedor de IA respondio ${res.status}`,
        detalle: `Respuesta inesperada de OpenAI al probar la llave: ${texto.slice(0, 300)}`,
        datos,
      };
    }

    datos.pruebaOk = true;
    return {
      nivel: "ok",
      codigo: "ia_ok",
      asunto: "La IA de OpenAI responde con normalidad",
      detalle: "La prueba minima de la llave respondio 200: hay saldo y el servicio esta operativo.",
      datos,
    };
  } catch (e) {
    return {
      nivel: "aviso",
      codigo: "ia_sin_respuesta",
      asunto: "No se pudo verificar la IA de OpenAI",
      detalle: `La prueba de la llave no llego a responder: ${(e as Error).message}`,
      datos,
    };
  }
}

// ── 2. Gasto del mes + saldo restante (opcional) ─────────────────────────────

async function saldoLegacy(apiKey: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch("https://api.openai.com/v1/dashboard/billing/credit_grants", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return { status: res.status };
    const d = await res.json() as Record<string, unknown>;
    return {
      status: res.status,
      total_granted: d.total_granted,
      total_used: d.total_used,
      total_available: d.total_available,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

async function gastoDelMes(adminKey: string): Promise<{ usd: number; dias: number } | { error: string }> {
  const ahora = new Date();
  const inicio = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1));
  const url = "https://api.openai.com/v1/organization/costs" +
    `?start_time=${Math.floor(inicio.getTime() / 1000)}` +
    `&end_time=${Math.floor(ahora.getTime() / 1000)}` +
    "&bucket_width=1d&limit=31";
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${adminKey}` } });
    const texto = await res.text();
    if (!res.ok) return { error: `costs ${res.status}: ${texto.slice(0, 200)}` };
    const d = JSON.parse(texto) as { data?: Array<{ results?: Array<{ amount?: { value?: number } }> }> };
    let usd = 0;
    let dias = 0;
    for (const bucket of d.data ?? []) {
      for (const fila of bucket.results ?? []) {
        usd += Number(fila.amount?.value ?? 0);
        dias++;
      }
    }
    return { usd: Math.round(usd * 10000) / 10000, dias };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const autorizado = isServerKeyRequest(req) || jwtRole(req.headers.get("Authorization") || "") === "service_role";
  if (!autorizado) {
    return json({ error: "No autorizado", pista: { esLlaveDeServidor: isServerKeyRequest(req) } }, 401);
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return json({ error: "OPENAI_API_KEY no esta configurada en el proyecto." }, 500);
  }

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const force = body?.force === true;

  try {
    const hallazgo = await probarLlave(apiKey);
    const extras: Record<string, unknown> = {
      creditosLegacy: await saldoLegacy(apiKey),
    };

    // Gasto del mes: convierte "sigue vivo" en "le queda poco".
    let nivel = hallazgo.nivel;
    let codigo = hallazgo.codigo;
    let asunto = hallazgo.asunto;
    let detalle = hallazgo.detalle;

    const adminKey = Deno.env.get("OPENAI_ADMIN_KEY");
    if (adminKey) {
      const gasto = await gastoDelMes(adminKey);
      extras.gastoMes = gasto;
      if ("usd" in gasto) {
        const presupuesto = Number(Deno.env.get("OPENAI_PRESUPUESTO_USD") || "50");
        const alertaPct = Number(Deno.env.get("OPENAI_ALERTA_PCT") || "20");
        const consumidoPct = presupuesto > 0 ? Math.round((gasto.usd / presupuesto) * 1000) / 10 : 0;
        const restantePct = Math.max(0, Math.round((100 - consumidoPct) * 10) / 10);
        extras.presupuesto = { usd: presupuesto, alertaPct, consumidoPct, restantePct };

        if (nivel === "ok" && restantePct <= alertaPct) {
          nivel = "aviso";
          codigo = "ia_saldo_bajo";
          asunto = `Saldo de IA bajo: queda ~${restantePct}% del presupuesto del mes`;
          detalle = `Se han consumido ${gasto.usd} USD de ${presupuesto} USD presupuestados este mes ` +
            `(${consumidoPct}%). Al llegar a 0 se cae toda la capa de IA (comunicados, asistente, bienvenidas, indexado). ` +
            "Recarga en https://platform.openai.com/settings/organization/billing/ .";
        }
      }
    } else {
      extras.avisoAdmin = "Sin el secreto OPENAI_ADMIN_KEY solo se puede avisar cuando el saldo YA se agoto, no antes.";
    }

    const datos = { ...hallazgo.datos, ...extras };

    // Nada que avisar: se responde y no se toca la base.
    if (nivel === "ok") {
      return json({ ok: true, nivel, codigo, detalle, datos });
    }

    // Anti-spam: el mismo aviso no se repite dentro de 24 h.
    if (!force) {
      const desde = new Date(Date.now() - UN_DIA_MS).toISOString();
      const { data: recientes } = await supabase
        .from("notificaciones")
        .select("id, created_at")
        .eq("tipo_codigo", codigo)
        .gte("created_at", desde)
        .limit(1);
      if (recientes && recientes.length > 0) {
        return json({ ok: true, nivel, codigo, enviado: false, motivo: "ya se aviso en las ultimas 24 h", detalle, datos });
      }
    }

    // Destinatarios.
    const usuarios = (Deno.env.get("IA_ALERTA_USUARIOS") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const correos = (Deno.env.get("IA_ALERTA_EMAILS") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const usuariosDestino = usuarios.length ? usuarios : USUARIOS_POR_OMISION;
    const correosDestino = correos.length ? correos : CORREOS_POR_OMISION;

    // Notificacion in-app (una fila por destinatario).
    const filas = usuariosDestino.map((usuario_id) => ({
      usuario_id,
      titulo: asunto,
      mensaje: detalle,
      tipo: "sistema",
      tipo_codigo: codigo,
      modulo: "admin",
      prioridad: nivel === "critico" ? "alta" : "media",
      leida: false,
      url: "/comunicados",
      accion_url: "/comunicados/nuevo",
      accion_texto: "Ver comunicados",
      metadata: datos,
    }));

    let inApp = { ok: false, detalle: "sin destinatarios" as string };
    if (filas.length > 0) {
      const { error } = await supabase.from("notificaciones").insert(filas);
      inApp = error ? { ok: false, detalle: error.message } : { ok: true, detalle: `${filas.length} aviso(s)` };
    }

    // Correo (Resend).
    let correo = { ok: false, detalle: "sin destinatarios" as string };
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (correosDestino.length > 0 && resendKey) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: REMITENTE,
            to: correosDestino,
            subject: `[MOVI] ${asunto}`,
            html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.6">
              <h2 style="margin:0 0 8px">${escapeHtml(asunto)}</h2>
              <p style="margin:0 0 16px">${escapeHtml(detalle)}</p>
              <p style="margin:0 0 16px">Este aviso lo manda el vigilante de saldo de IA (funcion <code>ia-creditos-alerta</code>) al detectar que la generacion con IA puede dejar de funcionar.</p>
              <pre style="background:#f4f4f5;padding:12px;border-radius:6px;white-space:pre-wrap">${escapeHtml(JSON.stringify(datos, null, 2))}</pre>
            </div>`,
          }),
        });
        correo = res.ok
          ? { ok: true, detalle: `enviado a ${correosDestino.join(", ")}` }
          : { ok: false, detalle: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
      } catch (e) {
        correo = { ok: false, detalle: (e as Error).message };
      }
    } else if (!resendKey) {
      correo = { ok: false, detalle: "falta RESEND_API_KEY" };
    }

    return json({ ok: true, nivel, codigo, asunto, detalle, enviado: true, inApp, correo, datos });
  } catch (err: any) {
    console.error("ia-creditos-alerta error:", err);
    return json({ error: "Error interno del servidor.", detalle: err?.message }, 500);
  }
});

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
