// Orígenes por defecto. El proyecto define el secreto MOVI_ALLOWED_ORIGINS y
// cuando existe MANDA ÉL (ver `allowed` más abajo): esta lista es el respaldo
// para un proyecto sin el secreto.
//
// `https://movi.digital` es donde viven el sitio y la app desde el movimiento de
// dominio; sin él, el navegador bloquea todas las llamadas del módulo de correo
// (síntoma: el gestor de correo "no carga" y el preflight responde 403 sin
// cabecera de CORS). Los otros dos se conservan: beta es otro despliegue y
// app.movi.digital sigue siendo alias con 301 para clientes y enlaces viejos.
const DEFAULT_ALLOWED_ORIGINS = [
  "https://movi.digital",
  "https://www.movi.digital",
  "https://beta.movi.digital",
  "https://app.movi.digital",
];

export function emailCorsHeaders(req: Request): Record<string, string> | null {
  const configured = (Deno.env.get("MOVI_ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowed = new Set(configured.length ? configured : DEFAULT_ALLOWED_ORIGINS);
  const origin = req.headers.get("Origin");

  if (origin && !allowed.has(origin)) return null;

  return {
    ...(origin ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    "Access-Control-Max-Age": "600",
  };
}

export function forbiddenOriginResponse(): Response {
  return new Response(JSON.stringify({ error: "ORIGIN_NOT_ALLOWED" }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
