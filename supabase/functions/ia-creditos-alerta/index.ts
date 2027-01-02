import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Vigilante del saldo de IA.
//
// Por qué existe: el 30-nov-2026 el modulo de Comunicados dejo de generar con IA
// y el usuario solo veia "Error interno del servidor." porque la cuenta de OpenAI
// se habia quedado SIN CREDITOS. 19 funciones desplegadas dependian de la misma
// llave, asi que el fallo era de toda la capa de IA y nadie se entero hasta que
// alguien lo reporto a mano.
//
// La IA corre ahora sobre la MISMA cuenta de OpenRouter que usa el agente de
// Hermes, y ahi SI se puede leer el saldo: `GET /api/v1/key` devuelve
// `limit_remaining`. Ese es el aviso anticipado de verdad, sin llaves extra.
//
// Que vigila, en orden:
//   1. El proveedor ACTIVO (OpenRouter si esta `OPENROUTER_API_KEY`, si no
//      OpenAI): prueba minima real de la llave + lectura del saldo restante.
//      Detecta saldo agotado, saldo bajo y llave invalida.
//   2. Si el proveedor activo es OpenRouter, el estado de OpenAI se reporta solo
//      como nota: ya no bloquea nada y no debe generar una alerta diaria.
//
// Corre por cron (una vez al dia). Avisa por notificacion in-app y por correo
// (Resend), y NO repite el mismo aviso dentro de 24 h (`{"force": true}` lo
// salta, para probarlo).
//
// Secretos:
//   OPENROUTER_API_KEY      proveedor activo de la IA
//   OPENAI_API_KEY          respaldo
//   OPENROUTER_ALERTA_USD   umbral del aviso anticipado (por omision 5)
//   IA_MODELO_TEXTO         modelo de la prueba minima (por omision el de Hermes)
//   IA_ALERTA_USUARIOS      ids de `usuarios` separados por coma (por omision, Christofer)
//   IA_ALERTA_EMAILS        correos separados por coma (por omision, ccjimenez@jiro.com.mx)
// ─────────────────────────────────────────────────────────────────────────────

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const USUARIOS_POR_OMISION = ["5c22eb53-5090-49f7-9e36-7748baee5f2c"]; // Christofer Cruz Chousal
const CORREOS_POR_OMISION = ["ccjimenez@jiro.com.mx"];
const REMITENTE = "MOVI Digital <notificaciones@movi.digital>";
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

const SIN_SALDO = /insufficient_quota|credit_balance_exhausted|no credits remaining|billing_hard_limit_reached|insufficient credits/i;

// Una peticion minima de verdad: es lo unico que distingue "la llave responde"
// de "la llave existe". Cuesta ~$0.00001 y es el aviso definitivo.
async function pruebaMinimaChat(baseUrl: string, apiKey: string, modelo: string): Promise<Response> {
  return await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelo,
      max_tokens: 1,
      messages: [{ role: "user", content: "ping" }],
    }),
  });
}

// ── Proveedor activo: OpenRouter ─────────────────────────────────────────────

async function probarOpenRouter(apiKey: string): Promise<Hallazgo> {
  const datos: Record<string, unknown> = {};
  const modelo = Deno.env.get("IA_MODELO_TEXTO") || "deepseek/deepseek-v4.1-flash";

  // El saldo restante: lo que OpenAI no deja leer con una llave normal.
  let restante: number | null = null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    datos.saldoStatus = res.status;
    if (res.status === 401) {
      return {
        nivel: "critico",
        codigo: "ia_llave_invalida",
        asunto: "La llave de OpenRouter ya no es valida",
        detalle: "La llave OPENROUTER_API_KEY fue rechazada (401). Hay que reemplazarla en los secretos de Supabase.",
        datos,
      };
    }
    if (res.ok) {
      const d = (await res.json())?.data ?? {};
      restante = typeof d.limit_remaining === "number" ? d.limit_remaining : null;
      datos.openrouter = {
        limite_usd: d.limit,
        restante_usd: restante,
        usado_usd: d.usage,
        reinicia: d.limit_reset,
        reinicia_en: d.limits?.resets_at ?? null,
      };
    }
  } catch (e) {
    datos.saldoError = (e as Error).message;
  }

  try {
    const res = await pruebaMinimaChat("https://openrouter.ai/api/v1", apiKey, modelo);
    const texto = await res.text();
    datos.chatStatus = res.status;

    if (res.status === 401) {
      return {
        nivel: "critico",
        codigo: "ia_llave_invalida",
        asunto: "La llave de OpenRouter ya no es valida",
        detalle: "OpenRouter rechazo la llave (401) al generar. Toda la IA de MOVI esta caida.",
        datos: { ...datos, respuesta: texto.slice(0, 200) },
      };
    }
    if (res.status === 402 || SIN_SALDO.test(texto)) {
      return {
        nivel: "critico",
        codigo: "ia_saldo_agotado",
        asunto: "URGENTE: la IA se quedo sin saldo (OpenRouter)",
        detalle: "La cuenta de OpenRouter no tiene credito y TODA la capa de IA esta caida " +
          "(comunicados, asistente, bienvenidas, indexado). Recarga en https://openrouter.ai/settings/credits .",
        datos: { ...datos, respuesta: texto.slice(0, 300) },
      };
    }
    if (res.status === 429) {
      return {
        nivel: "aviso",
        codigo: "ia_rate_limit",
        asunto: "La IA de OpenRouter esta limitando peticiones (rate limit)",
        detalle: "OpenRouter respondio 429 por limite de tasa, no por saldo. Se resuelve solo; " +
          "si persiste, revisar los limites de la cuenta.",
        datos: { ...datos, respuesta: texto.slice(0, 300) },
      };
    }
    if (!res.ok) {
      return {
        nivel: "aviso",
        codigo: "ia_respuesta_inesperada",
        asunto: `El proveedor de IA respondio ${res.status}`,
        detalle: `Respuesta inesperada de OpenRouter al probar la llave: ${texto.slice(0, 300)}`,
        datos,
      };
    }
  } catch (e) {
    return {
      nivel: "aviso",
      codigo: "ia_sin_respuesta",
      asunto: "No se pudo verificar la IA de OpenRouter",
      detalle: `La prueba de la llave no llego a responder: ${(e as Error).message}`,
      datos,
    };
  }

  // Aviso anticipado: queda poco saldo.
  const umbral = Number(Deno.env.get("OPENROUTER_ALERTA_USD") || "5");
  if (restante !== null && restante <= umbral) {
    return {
      nivel: "aviso",
      codigo: "ia_saldo_bajo",
      asunto: `Saldo de IA bajo: quedan ${restante.toFixed(2)} USD en OpenRouter`,
      detalle: `La cuenta de OpenRouter tiene ${restante.toFixed(2)} USD disponibles (umbral de aviso: ${umbral} USD). ` +
        "La IA funciona todavia, pero al llegar a 0 se cae toda la capa (comunicados, asistente, bienvenidas, indexado). " +
        "Recarga en https://openrouter.ai/settings/credits .",
      datos,
    };
  }

  datos.pruebaOk = true;
  return {
    nivel: "ok",
    codigo: "ia_ok",
    asunto: "La IA de OpenRouter responde con normalidad",
    detalle: restante === null
      ? "La prueba minima de la llave respondio 200: el servicio esta operativo (saldo sin limite o no legible)."
      : `La prueba minima respondio 200 y quedan ${restante.toFixed(2)} USD de saldo.`,
    datos,
  };
}

// ── Respaldo: OpenAI (solo decide si es el proveedor activo) ─────────────────

async function probarOpenAI(apiKey: string): Promise<Hallazgo> {
  const datos: Record<string, unknown> = {};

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

  try {
    const res = await pruebaMinimaChat("https://api.openai.com/v1", apiKey, "gpt-4o-mini");
    const texto = await res.text();
    datos.chatStatus = res.status;

    if (res.status === 429 && SIN_SALDO.test(texto)) {
      return {
        nivel: "critico",
        codigo: "ia_saldo_agotado",
        asunto: "URGENTE: la IA se quedo sin saldo (OpenAI)",
        detalle: "La cuenta de OpenAI no tiene creditos y la capa de IA esta caida. " +
          "Recarga en https://platform.openai.com/settings/organization/billing/ .",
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

// ── Main ─────────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = getSupabaseSecretKey()!;
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const autorizado = isServerKeyRequest(req) || jwtRole(req.headers.get("Authorization") || "") === "service_role";
  if (!autorizado) {
    return json({ error: "No autorizado", pista: { esLlaveDeServidor: isServerKeyRequest(req) } }, 401);
  }

  const orKey = Deno.env.get("OPENROUTER_API_KEY");
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  const viaActiva = orKey ? "openrouter" : "openai";

  if (!orKey && !openaiKey) {
    return json({ error: "No hay llave de IA configurada (OPENROUTER_API_KEY ni OPENAI_API_KEY)." }, 500);
  }

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const force = body?.force === true;

  try {
    const hallazgo = viaActiva === "openrouter"
      ? await probarOpenRouter(orKey!)
      : await probarOpenAI(openaiKey!);

    const datos: Record<string, unknown> = { ...hallazgo.datos, proveedorActivo: viaActiva };

    // Con OpenRouter activo el estado de OpenAI es informativo: ya no bloquea
    // nada y avisar de el cada dia seria ruido.
    if (viaActiva === "openrouter" && openaiKey) {
      const nota = await probarOpenAI(openaiKey);
      datos.openaiRespaldo = { nivel: nota.nivel, codigo: nota.codigo, detalle: nota.detalle };
    }

    const { nivel, codigo, asunto, detalle } = hallazgo;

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

    let inApp = { ok: false, detalle: "sin destinatarios" };
    if (filas.length > 0) {
      const { error } = await supabase.from("notificaciones").insert(filas);
      inApp = error ? { ok: false, detalle: error.message } : { ok: true, detalle: `${filas.length} aviso(s)` };
    }

    // Correo (Resend).
    let correo = { ok: false, detalle: "sin destinatarios" };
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
              <p style="margin:0 0 16px">Aviso del vigilante de saldo de IA (funcion <code>ia-creditos-alerta</code>).</p>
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
