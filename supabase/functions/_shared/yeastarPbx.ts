// ─────────────────────────────────────────────────────────────────────────────
// Cliente del conmutador Yeastar (UCCPBX) de MOVI Digital.
//
// Por qué NO se usa `fetch`:
//   El PBX presenta una cadena cuyo certificado raíz es X.509 **v1** (CN=PBX).
//   rustls/webpki —el stack TLS del `fetch` de Deno— la rechaza con
//   "invalid peer certificate: UnsupportedCertVersion" incluso con
//   `unsafelyIgnoreCertificateErrors: true`. La conexión se hace por TCP+TLS
//   crudo (`Deno.connect` + `Deno.startTls`), que sí acepta esa cadena cuando se
//   le pasa la CA correcta como ancla de confianza.
//
// Por qué NO se usa la OpenAPI:
//   `/openapi/v1.0/*` responde `10005 ACCESS DENIED` ("User admin cannot access
//   the request") para el usuario de este PBX, y `/openapi/v1.0/get_token`
//   contesta `errcode -1 FAILURE` con todas las credenciales disponibles. El
//   camino que SÍ funciona es la API v1.0 con la cookie `websession` de
//   `/api/v1.0/login`.
// ─────────────────────────────────────────────────────────────────────────────

const PBX_CA = `-----BEGIN CERTIFICATE-----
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

export interface PbxResponse {
  status: number | null;
  bodyText: string;
  setCookie?: string;
  errcode: number | null;
  errmsg: string | null;
  json: Record<string, unknown> | null;
}

export interface PbxEndpoint { host: string; port: number; sni: string; tls: boolean }

function endpoint(): PbxEndpoint {
  const raw = (Deno.env.get("YEASTAR_PBX_URL") ?? "https://159.54.138.29:8088").trim();
  const tls = !raw.startsWith("http://");
  let host = raw.replace(/^https?:\/\//i, "").split("/")[0];
  let port = tls ? 8088 : 80;
  const m = host.match(/^(.*):(\d+)$/);
  if (m) { host = m[1]; port = Number(m[2]); }
  return { host, port, sni: "www.UCCPBX.com", tls };
}

function buildRequest(path: string, method: string, bodyText: string, extra: string[]): Uint8Array {
  const { host, port } = endpoint();
  const bodyBytes = new TextEncoder().encode(bodyText || "");
  const headers = [
    `${method} ${path} HTTP/1.0`,
    `Host: ${host}:${port}`,
    "User-Agent: MOVI-Telefonia/2.0",
    "Content-Type: application/json",
    `Content-Length: ${bodyBytes.length}`,
    ...extra,
    "",
    "",
  ].join("\r\n");
  const hBytes = new TextEncoder().encode(headers);
  const out = new Uint8Array(hBytes.length + bodyBytes.length);
  out.set(hBytes);
  out.set(bodyBytes, hBytes.length);
  return out;
}

/** Una petición HTTP/1.0 sobre TCP+TLS crudo. Cierra la conexión al terminar. */
export async function pbxRequest(
  path: string,
  opts: { method?: string; body?: unknown; websession?: string } = {},
): Promise<PbxResponse> {
  const ep = endpoint();
  const method = (opts.method ?? "GET").toUpperCase();
  const extra: string[] = [];
  if (opts.websession) extra.push(`Cookie: websession=${opts.websession}`);
  const bodyText = opts.body === undefined ? "" : JSON.stringify(opts.body);
  const packet = buildRequest(path, method, bodyText, extra);

  // @ts-ignore Deno.connect / startTls
  const tcp = await Deno.connect({ hostname: ep.host, port: ep.port });
  // @ts-ignore
  const tls = ep.tls ? await Deno.startTls(tcp, { hostname: ep.sni, caCerts: [PBX_CA] }) : tcp;
  try {
    let sent = 0;
    while (sent < packet.length) sent += await tls.write(packet.subarray(sent));
    const chunks: Uint8Array[] = [];
    const buf = new Uint8Array(65536);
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
    const bodyOut = sep >= 0 ? text.slice(sep + 4) : "";
    const statusLine = rawHeaders.split("\r\n")[0] ?? "";
    const statusMatch = statusLine.match(/HTTP\/[\d.]\s+(\d{3})/);
    const cookieLine = rawHeaders.split("\r\n").find((l) =>
      l.toLowerCase().startsWith("set-cookie:") && l.includes("websession="));
    let setCookie: string | undefined;
    if (cookieLine) {
      const cm = cookieLine.match(/websession=([^;]+)/i);
      if (cm) setCookie = cm[1];
    }
    let json: Record<string, unknown> | null = null;
    try { json = JSON.parse(bodyOut); } catch { json = null; }
    return {
      status: statusMatch ? Number(statusMatch[1]) : null,
      bodyText: bodyOut,
      setCookie,
      errcode: json && typeof json.errcode === "number" ? json.errcode : null,
      errmsg: json && typeof json.errmsg === "string" ? json.errmsg : null,
      json,
    };
  } finally {
    try { tls.close(); } catch { /* */ }
  }
}

// ── Sesión ───────────────────────────────────────────────────────────────────

function pbxCredentials(): { username: string; password: string } {
  const username = (Deno.env.get("YEASTAR_PBX_USERNAME") || Deno.env.get("YEASTAR_USERNAME") || "").trim();
  const password = (Deno.env.get("YEASTAR_PBX_PASSWORD_ENCODED") ||
    Deno.env.get("YEASTAR_PBX_PASSWORD") || Deno.env.get("YEASTAR_PASSWORD") || "").trim();
  return { username, password };
}

export async function pbxLogin(): Promise<string> {
  const { username, password } = pbxCredentials();
  if (!username || !password) throw new Error("Credenciales del PBX no configuradas");
  const res = await pbxRequest("/api/v1.0/login", {
    method: "POST",
    body: {
      username,
      password,
      language: "es",
      supportcrx: true,
      linkus_devicemark: "movi-telefonia",
      login_link_type: "all",
    },
  });
  if (res.errcode !== 0) {
    throw new Error(`Login al PBX fallido: ${res.errcode ?? "?"} ${res.errmsg ?? res.bodyText.slice(0, 120)}`);
  }
  const sid = res.setCookie ?? (res.json?.websession as string | undefined) ?? (res.json?.token as string | undefined);
  if (!sid) throw new Error("Login al PBX sin websession en la respuesta");
  return sid;
}

export async function pbxLogout(websession: string): Promise<void> {
  try { await pbxRequest("/api/v1.0/logout", { method: "POST", websession }); } catch { /* */ }
}

/** Login → trabajo → logout. La sesión no se filtra fuera. */
export async function pbxWith<T>(fn: (sid: string) => Promise<T>): Promise<T> {
  const sid = await pbxLogin();
  try { return await fn(sid); } finally { await pbxLogout(sid); }
}

// ── Extensiones (API v1.0, la que este PBX sí autoriza) ───────────────────────

export interface PbxExtensionRow {
  id?: number;
  number?: string;
  caller_id_name?: string;
  email_addr?: string;
  mobile_number?: string;
  type?: string;
  presence_status?: string;
  role_id?: number;
  role_name?: string;
  [k: string]: unknown;
}

export async function pbxListExtensions(websession: string): Promise<{ total: number; extensions: PbxExtensionRow[] }> {
  const res = await pbxRequest("/api/v1.0/extension/searchsummary", { websession });
  if (res.errcode !== 0) throw new Error(`Listado de extensiones: ${res.errcode} ${res.errmsg}`);
  const list = (res.json?.extension_list ?? []) as PbxExtensionRow[];
  const total = Number(res.json?.total_number ?? list.length);
  return { total, extensions: list };
}

export async function pbxGetExtension(websession: string, id: number): Promise<PbxExtensionRow | null> {
  const res = await pbxRequest(`/api/v1.0/extension/get?id=${encodeURIComponent(String(id))}`, { websession });
  if (res.errcode !== 0) return null;
  return (res.json ?? null) as PbxExtensionRow | null;
}

export async function pbxFindByNumber(websession: string, number: string): Promise<PbxExtensionRow | null> {
  const { extensions } = await pbxListExtensions(websession);
  return extensions.find((e) => String(e.number) === String(number)) ?? null;
}

export async function pbxCreateExtension(websession: string, payload: Record<string, unknown>): Promise<PbxResponse> {
  return pbxRequest("/api/v1.0/extension/create", { method: "POST", body: payload, websession });
}

export async function pbxUpdateExtension(websession: string, payload: Record<string, unknown>): Promise<PbxResponse> {
  return pbxRequest("/api/v1.0/extension/update", { method: "POST", body: payload, websession });
}

export async function pbxDeleteExtension(websession: string, id: number): Promise<PbxResponse> {
  return pbxRequest(`/api/v1.0/extension/delete?id=${encodeURIComponent(String(id))}`, { websession });
}

// ── CDR ──────────────────────────────────────────────────────────────────────

/** Fecha del PBX: DD/MM/YYYY HH:mm:ss en hora de México (UTC-6). */
export function pbxDate(d: Date): string {
  const l = new Date(d.getTime() - 6 * 3600000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(l.getUTCDate())}/${p(l.getUTCMonth() + 1)}/${l.getUTCFullYear()} ${p(l.getUTCHours())}:${p(l.getUTCMinutes())}:${p(l.getUTCSeconds())}`;
}

export async function pbxCdr(websession: string, from: Date, to: Date, pageSize = 100) {
  const all: Record<string, unknown>[] = [];
  let page = 1;
  while (true) {
    const qs = new URLSearchParams({
      time_begin: pbxDate(from),
      time_end: pbxDate(to),
      sort_by: "time",
      order_by: "desc",
      page: String(page),
      page_size: String(pageSize),
    });
    const res = await pbxRequest(`/api/v2.0/cdr/search?${qs}`, { websession });
    if (res.errcode !== 0) break;
    const recs = ((res.json?.data ?? []) as Record<string, unknown>[]);
    all.push(...recs);
    if (recs.length < pageSize || all.length >= Number(res.json?.total_number ?? 0)) break;
    page++;
    if (page > 50) break;
  }
  return all;
}

// ── Utilidades ───────────────────────────────────────────────────────────────

/** Alcanzabilidad del PBX (solo TCP+TLS + una petición de sondeo). */
export async function pbxReachable(): Promise<{ reachable: boolean; status: number | null; error?: string }> {
  try {
    const res = await pbxRequest("/api/v1.0/login", { method: "POST", body: {} });
    return { reachable: true, status: res.status };
  } catch (e) {
    return { reachable: false, status: null, error: (e as Error)?.message };
  }
}

const RAND = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function generarPasswordPBX(len = 12): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => RAND[b % RAND.length]).join("");
}
