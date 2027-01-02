// Llaves API de Supabase: nuevas (publishable/secret) con fallback legacy.
//
// Supabase inyecta las llaves nuevas en SUPABASE_PUBLISHABLE_KEYS y
// SUPABASE_SECRET_KEYS como JSON por nombre ({"default": "sb_..."}), y las
// legacy en SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY (DEPRECATED, se
// retiran a principios de 2027).
//
// Durante la transición se prefiere la llave nueva y se cae a la legacy solo
// si la nueva no existe. Cuando las legacy se deshabiliten en el panel, este
// helper sigue funcionando sin cambios y el fallback queda inerte.
//
// Nunca imprimir ni registrar los valores devueltos.

function parseKeyMap(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const out: Record<string, string> = {};
      for (const [name, value] of Object.entries(parsed)) {
        if (typeof value === "string" && value) out[name] = value;
      }
      return out;
    }
  } catch {
    // No es JSON: se trata como llave suelta.
    return { default: raw };
  }
  return {};
}

function pickKey(map: Record<string, string>): string | undefined {
  return map["default"] ?? Object.values(map)[0];
}

/** Llave secret (sb_secret_...), reemplaza a service_role. Solo servidor. */
export function getSupabaseSecretKey(): string | undefined {
  return pickKey(parseKeyMap(Deno.env.get("SUPABASE_SECRET_KEYS"))) ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
}

/** Llave publishable (sb_publishable_...), reemplaza a anon. */
export function getSupabasePublishableKey(): string | undefined {
  return pickKey(parseKeyMap(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"))) ??
    Deno.env.get("SUPABASE_ANON_KEY");
}

/**
 * ¿El candidato es una llave secret válida de este proyecto?
 * Acepta cualquiera de las secret nuevas y, durante la transición, la
 * service_role legacy, para no romper llamadores (cron, webhooks) que aún
 * mandan la llave vieja. Al deshabilitar las legacy, solo pasan las nuevas.
 */
export function isSupabaseSecretKey(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const valid = new Set(Object.values(parseKeyMap(Deno.env.get("SUPABASE_SECRET_KEYS"))));
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) valid.add(legacy);
  return valid.has(candidate);
}

/** Igual que isSupabaseSecretKey, para llaves publishable / anon legacy. */
export function isSupabasePublishableKey(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const valid = new Set(Object.values(parseKeyMap(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"))));
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) valid.add(legacy);
  return valid.has(candidate);
}
