// ─────────────────────────────────────────────────────────────────────────────
// Proveedor de IA de MOVI.
//
// La capa de IA corre sobre la MISMA cuenta de OpenRouter que usa el agente de
// Hermes: misma llave, mismos modelos. Se eligio asi porque la cuenta de OpenAI
// se quedo sin creditos (30-nov-2026) y tumbo toda la generacion con IA.
//
// Si `OPENROUTER_API_KEY` no esta cargada, todo cae a OpenAI sin cambiar codigo:
// el cambio de proveedor no deja ninguna ventana rota y la reversa es borrar el
// secreto.
//
// Uso tipico en una funcion:
//
//   import { iaBaseUrl, iaKey, iaModeloTexto } from "../_shared/iaProveedor.ts";
//   ...
//   headers: { Authorization: `Bearer ${iaKey()}` },
//   body: JSON.stringify({ model: iaModeloTexto(), messages })
//
// Todo es a nivel de modulo y sin estado: asi sirve igual en el handler, en un
// helper o dentro de un callback, sin pelearse con los ambitos de cada archivo.
// ─────────────────────────────────────────────────────────────────────────────

export type ViaIa = "openrouter" | "openai";

/** Proveedor activo: OpenRouter si hay llave, si no OpenAI. */
export function iaVia(): ViaIa {
  return Deno.env.get("OPENROUTER_API_KEY") ? "openrouter" : "openai";
}

/**
 * Llave del proveedor activo. Es lo que debe viajar en `Authorization: Bearer`.
 * Reemplaza a `Deno.env.get("OPENAI_API_KEY")` — incluso donde esa variable se
 * usaba solo como bandera de "hay IA disponible".
 */
export function iaKey(): string {
  return Deno.env.get("OPENROUTER_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
}

/** Base de la API del proveedor activo (sin barra final). */
export function iaBaseUrl(): string {
  return iaVia() === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1";
}

/** Modelo de texto (chat/completions). Por omision, el mismo que usa Hermes. */
export function iaModeloTexto(): string {
  return Deno.env.get("IA_MODELO_TEXTO") ||
    (iaVia() === "openrouter" ? "deepseek/deepseek-v4.1-flash" : "gpt-4o");
}

/** Modelo de embeddings. 1536 dimensiones en ambos proveedores: los indices
 *  existentes (`chava_fragmentos`, `centro_digital_chunks`, `...knowledge_chunks`)
 *  siguen siendo comparables. */
export function iaModeloEmbeddings(): string {
  return Deno.env.get("IA_MODELO_EMBEDDINGS") || "text-embedding-3-small";
}

/** Modelo de imagen. `black-forest-labs/flux-3-image-klein` (el de Hermes) tarda
 *  ~163 s y se pasa del limite de tiempo de una edge function; gemini ~10 s. */
export function iaModeloImagen(): string {
  return Deno.env.get("IA_MODELO_IMAGEN") ||
    (iaVia() === "openrouter" ? "google/gemini-3.1-flash-image" : "dall-e-3");
}

/** Modelo valido para el proveedor activo.
 *
 *  La base guarda nombres de OpenAI (`chava_configuracion.modelo_ia`,
 *  `chava_access_tiers.modelo_ia`, `contact_center_assistants.model` = "gpt-4o-mini")
 *  y OpenRouter los rechaza con 400: los ids de OpenRouter llevan "/" (p.ej.
 *  "deepseek/deepseek-v4.1-flash"). Por eso, con OpenRouter activo, un valor sin
 *  "/" se ignora y se usa el modelo por omision. Asi la base no hay que tocarla y
 *  volver a OpenAI no requiere migrar datos. */
export function iaModeloValido(preferido?: string | null): string {
  const valor = (preferido || "").trim();
  if (iaVia() === "openrouter") {
    return valor.includes("/") ? valor : iaModeloTexto();
  }
  return valor || iaModeloTexto();
}

/**
 * Llave de OpenAI a secas. Solo para lo que NO tiene equivalente en OpenRouter:
 * transcripcion de audio (`/audio/transcriptions`, Whisper) y los PDF enviados
 * como `image_url` (OpenRouter no los interpreta). Si esto queda vacio, esas dos
 * capacidades no funcionan y hay que recargar OpenAI.
 */
export function openAiKey(): string {
  return Deno.env.get("OPENAI_API_KEY") || "";
}

/** base64 por trozos: `String.fromCharCode(...bytes)` lanza RangeError con
 *  imagenes de mas de ~100 KB. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binario = "";
  const TROZO = 0x8000;
  for (let i = 0; i < bytes.length; i += TROZO) {
    binario += String.fromCharCode(...bytes.subarray(i, i + TROZO));
  }
  return btoa(binario);
}

/** Traduce un fallo del proveedor a algo accionable en pantalla: sin saldo, llave
 *  invalida o saturacion NO son un "Error interno del servidor". */
export function mensajeDeErrorIa(err: unknown): string {
  const msg = String((err as { message?: string })?.message || err || "");
  if (/insufficient_quota|credit_balance_exhausted|no credits remaining|exceeded your current quota|billing_hard_limit_reached|insufficient credits/i.test(msg)) {
    return "El servicio de IA se quedo sin saldo. Avisa al Administrador para recargarlo.";
  }
  if (/invalid_api_key|incorrect api key|no auth credentials/i.test(msg)) {
    return "La llave de IA no es valida. Avisa al Administrador para reemplazarla.";
  }
  if (/rate limit|429/i.test(msg) && !/quota/i.test(msg)) {
    return "El servicio de IA esta saturado en este momento. Intenta de nuevo en unos minutos.";
  }
  return "Error interno del servidor.";
}

/**
 * Genera una imagen y la devuelve como data URI (lo que esperan las pantallas que
 * la pintan en un SVG). Funciona con los dos proveedores:
 *   - OpenRouter: API de imagenes, devuelve base64 (a veces PNG aunque se pida JPEG).
 *   - OpenAI: `/images/generations` con `size`, devuelve base64 o URL.
 */
export async function generarImagenIA(
  prompt: string,
  aspectRatio = "16:9",
): Promise<{ dataUri: string | null; error: string | null }> {
  const key = iaKey();
  if (!key) return { dataUri: null, error: "No hay llave de IA configurada" };

  if (iaVia() === "openrouter") {
    try {
      const res = await fetch(`${iaBaseUrl()}/images/generations`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: iaModeloImagen(),
          prompt: prompt.slice(0, 4000),
          aspect_ratio: aspectRatio,
          output_format: "jpeg",
          n: 1,
        }),
      });
      if (!res.ok) {
        const detalle = (await res.text()).slice(0, 200);
        return { dataUri: null, error: `${iaModeloImagen()}: ${detalle}` };
      }
      const data = await res.json();
      const item = data?.data?.[0];
      if (item?.b64_json) {
        const mime = String(item.b64_json).startsWith("iVBOR") ? "image/png" : "image/jpeg";
        return { dataUri: `data:${mime};base64,${item.b64_json}`, error: null };
      }
      if (item?.url) return { dataUri: null, error: "el proveedor devolvio una URL en vez de base64" };
      return { dataUri: null, error: "el proveedor no devolvio imagen" };
    } catch (e) {
      return { dataUri: null, error: (e as Error).message };
    }
  }

  // OpenAI: mismo camino que antes del cambio de proveedor.
  try {
    const res = await fetch(`${iaBaseUrl()}/images/generations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: iaModeloImagen(), prompt: prompt.slice(0, 4000), n: 1, size: "1792x1024" }),
    });
    if (!res.ok) {
      const detalle = (await res.text()).slice(0, 200);
      return { dataUri: null, error: `${iaModeloImagen()}: ${detalle}` };
    }
    const data = await res.json();
    const item = data?.data?.[0];
    if (item?.b64_json) return { dataUri: `data:image/jpeg;base64,${item.b64_json}`, error: null };
    if (item?.url) {
      const img = await fetch(item.url);
      const buf = new Uint8Array(await img.arrayBuffer());
      const mime = (img.headers.get("content-type") || "image/jpeg").split(";")[0];
      return { dataUri: `data:${mime};base64,${bytesToBase64(buf)}`, error: null };
    }
    return { dataUri: null, error: "el proveedor no devolvio imagen" };
  } catch (e) {
    return { dataUri: null, error: (e as Error).message };
  }
}
