import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { SicasSoapReportClient } from "./sicasSoapReportClient.ts";
import { getSupabaseSecretKey, isSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SICAS_REST_BASE = Deno.env.get("SICAS_REST_API_URL") ||
  "https://security-services.sicasonline.info/api";

type ReportType = "efectuada" | "pendiente";

interface ReportFilters {
  reportType?: ReportType;
  fechaDesde?: string;
  fechaHasta?: string;
  compania?: string;
  documento?: string;
  vendedor?: string;
  despacho?: string;
  agente?: string;
  ramo?: string;
  subramo?: string;
  gerencia?: string;
}

interface ReportRequest {
  action?: "processReportRun" | "processPendingRun" | "scheduledSync" | "cancelSync";
  runId?: string;
  reportType?: ReportType;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
  forceRefresh?: boolean;
  filters?: ReportFilters;
}

const REPORT_CHUNK_SIZE = 100;
const REPORT_PAGES_PER_WORKER = 1;
const REPORT_MAX_PAGES = 1000;
const DEFAULT_SYNC_INTERVAL_HOURS = 4;

const COLUMNS: Record<ReportType, string[]> = {
  efectuada: [
    "Fecha de Pago", "FDesde", "FHasta", "Documento", "PrimaNeta",
    "Nombre Compañía", "ClaveVend", "DespNombre", "Moneda", "TCDocto",
    "RamosNombre", "Sub Ramo", "VendNombre", "EjecutNombre",
    "GerenciaNombre", "CLIENTE", "IMPORTE PESOS", "CAgente", "Serie",
    "Endoso", "Renovacion", "TipoEnt_TXT",
  ],
  pendiente: [
    "Documento", "FDesde", "FHasta", "FLimPago", "Serie", "Endoso",
    "Nombre Compañía", "RamosNombre", "SRamoNombre", "DespNombre",
    "GerenciaNombre", "VendNombre", "PrimaNeta", "Moneda", "Concepto",
    "NombreCompleto", "Clave de Agente", "FPago", "PrimaNetaDocto",
    "PrimaTotalDocto", "Status_TXT",
  ],
};

const NUMERIC_COLUMNS = new Set([
  "PrimaNeta", "TCDocto", "IMPORTE PESOS", "PrimaNetaDocto", "PrimaTotalDocto",
]);
const DATE_COLUMNS = new Set(["Fecha de Pago", "FDesde", "FHasta", "FLimPago"]);

const FIELD_ALIASES: Record<string, string[]> = {
  "Fecha de Pago": ["FechaPago", "FPago", "FPagoRecibo", "FReciboPago", "FecPago", "VDatRecibos.FPago"],
  FDesde: ["FechaDesde", "VigenciaDesde", "VDatDocumentos.FDesde"],
  FHasta: ["FechaHasta", "VigenciaHasta", "VDatDocumentos.FHasta"],
  FLimPago: ["FechaLimitePago", "LimitePago", "VDatDocumentos.FLimPago"],
  Documento: ["Poliza", "NoPoliza", "NumeroPoliza", "VDatDocumentos.Documento"],
  PrimaNeta: ["PrimaNetaRecibo", "VDatDocumentos.PrimaNeta"],
  "Nombre Compañía": ["NombreCompania", "CiaNombre", "Compania", "VCatCias.CiaNombre"],
  ClaveVend: ["ClaveVendedor", "CVend", "VendClave", "IDVend"],
  DespNombre: ["Despacho", "NombreDespacho", "VCatDespachos.DespNombre"],
  Moneda: ["MonedaNombre", "NombreMoneda"],
  TCDocto: ["TipoCambio", "TipoCambioDocto"],
  RamosNombre: ["RamoNombre", "Ramo", "NombreRamo"],
  "Sub Ramo": ["SubRamo", "SubRamoNombre", "SRamoNombre", "NombreSubRamo"],
  SRamoNombre: ["SubRamo", "SubRamoNombre", "Sub Ramo", "NombreSubRamo"],
  VendNombre: ["Vendedor", "VendedorNombre", "NombreVendedor"],
  EjecutNombre: ["Ejecutivo", "EjecutivoNombre", "NombreEjecutivo"],
  GerenciaNombre: ["Gerencia", "NombreGerencia"],
  CLIENTE: ["Cliente", "NombreCompleto", "Contratante", "RazonSocial"],
  "IMPORTE PESOS": ["ImportePesos", "Importe_Pesos", "ImporteMXN"],
  CAgente: ["ClaveAgente", "Clave de Agente", "AgenteClave"],
  Serie: ["SerieDocto"],
  Endoso: ["NoEndoso", "NumeroEndoso"],
  Renovacion: ["NoRenovacion", "NumeroRenovacion"],
  TipoEnt_TXT: ["TipoEntidad", "TipoEntidad_TXT", "TipoEntTxt"],
  Concepto: ["Descripcion", "DescripcionRiesgo"],
  NombreCompleto: ["Cliente", "CLIENTE", "Contratante", "RazonSocial"],
  "Clave de Agente": ["ClaveAgente", "CAgente", "AgenteClave"],
  FPago: ["FormaPago", "FormaDePago", "FPago_TXT"],
  PrimaNetaDocto: ["PrimaNetaDocumento"],
  PrimaTotalDocto: ["PrimaTotal", "PrimaTotalDocumento"],
  Status_TXT: ["StatusTxt", "Estatus", "Estatus_TXT", "Status"],
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function normalizeKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

function sanitizeFilter(value?: string): string {
  return (value || "").trim().replace(/[;!|]/g, " ").slice(0, 180);
}

function toSicasDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatDateValue(value: unknown): unknown {
  if (typeof value !== "string" || !value.trim()) return value ?? "";
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s.*)?$/.exec(text);
  if (slash) return `${slash[1].padStart(2, "0")}/${slash[2].padStart(2, "0")}/${slash[3]}`;
  return text;
}

function toFiniteNumber(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const numeric = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeRecord(record: Record<string, unknown>, reportType: ReportType) {
  const source = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) source.set(normalizeKey(key), value);

  const result: Record<string, unknown> = {};
  for (const column of COLUMNS[reportType]) {
    const candidates = [column, ...(FIELD_ALIASES[column] || [])];
    let value: unknown = "";
    for (const candidate of candidates) {
      const normalized = normalizeKey(candidate);
      if (source.has(normalized)) {
        value = source.get(normalized);
        break;
      }
    }

    if (DATE_COLUMNS.has(column)) value = formatDateValue(value);
    if (NUMERIC_COLUMNS.has(column) && value !== "" && value !== null && value !== undefined) {
      const numeric = toFiniteNumber(value);
      value = numeric ?? value;
    }
    result[column] = value ?? "";
  }

  if (reportType === "efectuada") {
    const primaNeta = toFiniteNumber(result.PrimaNeta);
    const tipoCambio = toFiniteNumber(result.TCDocto);
    result["IMPORTE PESOS"] = primaNeta !== null && tipoCambio !== null
      ? Math.round((primaNeta + tipoCambio + Number.EPSILON) * 100) / 100
      : "";
  }

  return result;
}

function condition(
  label: string,
  type: number,
  subtype: number,
  values: string,
  text: string,
  posTitle: number,
  changeTable: number,
  field: string,
): string {
  return `${label};${type};${subtype};${values};${text};${posTitle};${changeTable};${field}`;
}

function buildConditions(reportType: ReportType, rawFilters: ReportFilters) {
  const filters = Object.fromEntries(
    Object.entries(rawFilters || {}).map(([key, value]) => [key, sanitizeFilter(value)]),
  ) as ReportFilters;
  const conditions: string[] = [];
  const direct: string[] = [];

  if (reportType === "efectuada") {
    // Confirmed in the supplied SICAS XML: 3 = Pagado, 4 = Liquidado.
    conditions.push(condition("Cobranza", 2, 0, "3|4", "Pagado|Liquidado", -1, 0, "VDatRecibos.Status"));
    if (filters.fechaDesde && filters.fechaHasta) {
      // El ejemplo real del manual (rango de fechas que sí funciona) siempre trae hora:
      // "11/05/2020 00:00|11/05/2020 23:59:59". Mandábamos solo la fecha (sin hora) en
      // todos los intentos anteriores -- posible causa real del "Índice fuera de los
      // límites" (el parser de SICAS esperaría siempre fecha+hora). Se agrega la hora.
      const from = `${toSicasDate(filters.fechaDesde)} 00:00`;
      const to = `${toSicasDate(filters.fechaHasta)} 23:59:59`;
      // VDatRecibos es la única tabla utilizable en estas condiciones (la usa "Cobranza",
      // que sí funciona); "FechaPago" es el nombre real que devuelve SICAS en la respuesta.
      conditions.push(condition("Fecha de pago desde", 5, 1, from, from, 0, 0, "VDatRecibos.FechaPago"));
      conditions.push(condition("Fecha de pago hasta", 4, 1, to, to, 0, 0, "VDatRecibos.FechaPago"));
    }
    if (filters.compania) conditions.push(condition("Compañía", 0, 1, `*${filters.compania}*`, `*${filters.compania}*`, 1, 0, "VCatCias.CiaNombre"));
    if (filters.documento) conditions.push(condition("Documento", 0, 0, filters.documento, filters.documento, 1, -1, "VDatDocumentos.Documento"));
    if (filters.vendedor) conditions.push(condition("Vendedor", 0, 1, `*${filters.vendedor}*`, `*${filters.vendedor}*`, 1, 0, "VCatVendedores.VendNombre"));
    if (filters.despacho) conditions.push(condition("Despacho", 0, 1, `*${filters.despacho}*`, `*${filters.despacho}*`, 1, 0, "VCatDespachos.DespNombre"));
    if (filters.agente) conditions.push(condition("Agente", 0, 0, filters.agente, filters.agente, 1, 0, "VCatAgentes.CAgente"));
  } else {
    conditions.push(condition("Status", 0, 0, "Pendiente", "Pendiente", 1, 0, "VDatDocumentos.Status_TXT"));
    if (filters.fechaDesde && filters.fechaHasta) {
      // Mismo ajuste de hora que en efectuada (ver comentario ahí) por consistencia,
      // aunque esta condición no ha reportado el mismo error hasta ahora.
      const from = `${toSicasDate(filters.fechaDesde)} 00:00`;
      const to = `${toSicasDate(filters.fechaHasta)} 23:59:59`;
      conditions.push(condition("Límite de pago", 3, 1, `${from}|${to}`, `${from}|${to}`, 0, -1, "VDatDocumentos.FLimPago"));
    }
    if (filters.compania) conditions.push(condition("Compañía", 0, 1, `*${filters.compania}*`, `*${filters.compania}*`, 1, 0, "VCatCias.CiaNombre"));
    if (filters.documento) conditions.push(condition("Documento", 0, 0, filters.documento, filters.documento, 1, -1, "VDatDocumentos.Documento"));
    if (filters.vendedor) conditions.push(condition("Vendedor", 0, 1, `*${filters.vendedor}*`, `*${filters.vendedor}*`, 1, 0, "VCatVendedores.VendNombre"));
    if (filters.despacho) conditions.push(condition("Despacho", 0, 1, `*${filters.despacho}*`, `*${filters.despacho}*`, 1, 0, "VCatDespachos.DespNombre"));
    if (filters.agente) conditions.push(condition("Agente", 0, 0, filters.agente, filters.agente, 1, 0, "VCatAgentes.CAgente"));
    if (filters.ramo) conditions.push(condition("Ramo", 0, 1, `*${filters.ramo}*`, `*${filters.ramo}*`, 1, 0, "VCatRamos.RamosNombre"));
    if (filters.subramo) conditions.push(condition("Subramo", 0, 1, `*${filters.subramo}*`, `*${filters.subramo}*`, 1, 0, "VCatSRamos.SRamoNombre"));
    if (filters.gerencia) conditions.push(condition("Gerencia", 0, 1, `*${filters.gerencia}*`, `*${filters.gerencia}*`, 1, 0, "VCatGerencias.GerenciaNombre"));
  }

  return { conditions: conditions.join("!"), conditionsDirect: direct.join("!") };
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let response: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
      if (![408, 429, 500, 502, 503, 504].includes(response.status)) return response;
      await response.text();
    } catch (error) {
      lastError = error;
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!response) {
    throw new Error(lastError instanceof Error
      ? `SICAS no respondió a tiempo: ${lastError.message}`
      : "SICAS no respondió a tiempo.");
  }
  return response!;
}

async function parseJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
  } catch {
    throw new Error(`SICAS devolvió una respuesta no JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const message = (parsed as Record<string, unknown>)?.Error || (parsed as Record<string, unknown>)?.Message;
    throw new Error(`SICAS HTTP ${response.status}: ${String(message || text).slice(0, 500)}`);
  }
  return parsed as Record<string, unknown>;
}

async function obtainToken(username: string, password: string, codeAuth: string): Promise<string> {
  const officialParams = new URLSearchParams({ sUserName: username, sPassword: password });
  if (codeAuth) officialParams.set("sCodeAuth", codeAuth);

  let result: Record<string, unknown> | null = null;
  try {
    const response = await fetchWithRetry(`${SICAS_REST_BASE}/Security/GetToken?${officialParams}`, {
      method: "POST",
      headers: { Accept: "application/json" },
    });
    result = await parseJsonResponse(response);
  } catch {
    const compatibleParams = new URLSearchParams({ Usuario: username, Password: password });
    if (codeAuth) compatibleParams.set("sCodeAuth", codeAuth);
    const response = await fetchWithRetry(`${SICAS_REST_BASE}/Security/GetToken?${compatibleParams}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    result = await parseJsonResponse(response);
  }

  const token = result.Token || result.token || result.Response;
  if (!token || typeof token !== "string") {
    throw new Error(String(result.Error || result.Message || "SICAS no devolvió un token."));
  }
  return token;
}

function extractRows(payload: Record<string, unknown>) {
  if (payload.Sucess === false) throw new Error(String(payload.Error || payload.Message || "Error de SICAS."));
  let response: unknown = payload.Response ?? payload.response ?? payload;
  if (typeof response === "string") {
    try { response = JSON.parse(response); } catch { /* handled as empty below */ }
  }
  const report = Array.isArray(response) ? response[0] : response;
  const reportObject = (report && typeof report === "object" ? report : {}) as Record<string, unknown>;
  const tableInfo = reportObject.TableInfo ?? reportObject.tableInfo ?? reportObject.Data ?? [];
  const rows = Array.isArray(tableInfo) ? tableInfo : tableInfo && typeof tableInfo === "object" ? [tableInfo] : [];
  const controls = reportObject.TableControl ?? reportObject.tableControl ?? [];
  const control = (Array.isArray(controls) ? controls[0] : controls) as Record<string, unknown> | undefined;
  return { rows: rows as Record<string, unknown>[], control: control || {} };
}

async function readSicasReport(
  token: string,
  reportType: ReportType,
  page: number,
  pageSize: number,
  exportAll: boolean,
  filters: ReportFilters,
) {
  const keyCode = reportType === "efectuada"
    ? Deno.env.get("SICAS_REPORT_EFECTUADA_KEYCODE") || "H02761"
    : Deno.env.get("SICAS_REPORT_PENDIENTE_KEYCODE") || "HWS03669_008";
  const sortFields = reportType === "efectuada" ? "VDatRecibos.IDRecibo" : "Documento";
  const { conditions, conditionsDirect } = buildConditions(reportType, filters);
  const requestBody: Record<string, unknown> = {
    PageRequested: page,
    ItemsForPages: exportAll ? -1 : pageSize,
    SortFields: sortFields,
    FormatResponse: 2,
    SingleKey: true,
  };
  if (conditions) {
    requestBody.Conditions = conditions;
    requestBody.ConditionsAdd = conditions;
  }
  if (conditionsDirect) requestBody.ConditionsDirect = conditionsDirect;

  let lastError: Error | null = null;
  for (const authorization of [`Bearer ${token}`, token]) {
    for (const asForm of [false, true]) {
      try {
        const headers: Record<string, string> = {
          Authorization: authorization,
          "Prop_KeyCode": keyCode,
          Accept: "application/json",
          "ReactiveIF": "true",
        };
        let body: BodyInit;
        if (asForm) {
          headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
          const form = new URLSearchParams();
          for (const [key, value] of Object.entries(requestBody)) form.set(key, String(value));
          body = form;
        } else {
          headers["Content-Type"] = "application/json";
          body = JSON.stringify(requestBody);
        }
        const response = await fetchWithRetry(`${SICAS_REST_BASE}/Report/ReadData`, { method: "POST", headers, body });
        const payload = await parseJsonResponse(response);
        const extracted = extractRows(payload);
        return { ...extracted, keyCode };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
  }
  throw lastError || new Error("No fue posible consultar el reporte SICAS.");
}

function normalizeFiltersForCache(rawFilters: ReportFilters = {}): ReportFilters {
  return Object.fromEntries(
    Object.entries(rawFilters)
      .map(([key, value]) => [key, sanitizeFilter(value)])
      .filter(([, value]) => Boolean(value))
      .sort(([left], [right]) => left.localeCompare(right)),
  ) as ReportFilters;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function buildCacheKey(reportType: ReportType, filters: ReportFilters = {}): Promise<string> {
  const normalized = normalizeFiltersForCache(filters);
  const filterKey = Object.keys(normalized).length ? JSON.stringify(normalized) : "full-local-sync";
  return `${reportType}:${await sha256(filterKey)}`;
}

// Ventana por defecto de la sincronización automática: no interesa el histórico
// completo de SICAS (llega hasta 2011), solo lo reciente/relevante para el negocio.
function defaultAutoSyncFilters(reportType: ReportType): ReportFilters {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  if (reportType === "efectuada") {
    // Tope cercano a hoy (+7 días de colchón por zona horaria) en vez de una
    // fecha lejana: SICAS responde "Índice fuera de los límites de la matriz"
    // (error interno de su servidor) si el rango de Fecha de Pago usa un tope
    // demasiado extremo (se probó con 2099-12-31 y falló).
    const tope = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return { fechaDesde: `${currentYear - 1}-01-01`, fechaHasta: tope };
  }
  return { fechaDesde: `${currentYear - 1}-09-01`, fechaHasta: `${currentYear}-12-31` };
}

function scheduleReportWorker(runId: string) {
  const projectUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = getSupabaseSecretKey()!;
  EdgeRuntime.waitUntil(
    fetch(`${projectUrl}/functions/v1/sicas-ccj-reports`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        Apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "processReportRun", runId }),
    }).then(async (response) => {
      if (!response.ok) console.error("[SICAS CCJ worker chain]", response.status, await response.text());
    }).catch((error) => console.error("[SICAS CCJ worker chain]", error)),
  );
}

function toIsoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

async function buildRecordKey(
  raw: Record<string, unknown>,
  row: Record<string, unknown>,
  reportType: ReportType,
): Promise<string> {
  const rawByKey = new Map(Object.entries(raw).map(([key, value]) => [normalizeKey(key), value]));
  const idCandidates = reportType === "efectuada"
    ? ["IDRecibo", "IDDocto", "IDDocumento"]
    : ["IDDocto", "IDDocumento", "IDRecibo"];
  const ids = idCandidates
    .map((key) => rawByKey.get(normalizeKey(key)))
    .filter((value) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(String);
  if (ids.length) {
    const discriminator = reportType === "efectuada"
      ? [row.Documento, row.Serie, row.Endoso, row["Fecha de Pago"], row.FDesde, row.FHasta, row.CAgente]
      : [row.Documento, row.Serie, row.Endoso, row.FLimPago, row.FDesde, row.FHasta, row.NombreCompleto];
    return `id:${await sha256(JSON.stringify([ids, discriminator]))}`;
  }

  const identity = reportType === "efectuada"
    ? [row.Documento, row.Serie, row.Endoso, row["Fecha de Pago"], row.PrimaNeta, row.ClaveVend, row.CAgente]
    : [row.Documento, row.Serie, row.Endoso, row.FLimPago, row.PrimaNeta, row.NombreCompleto, row.Concepto, row.FPago];
  return `natural:${await sha256(JSON.stringify(identity))}`;
}

function recordProjection(
  reportType: ReportType,
  row: Record<string, unknown>,
  sourcePage: number,
  sourceIndex: number,
) {
  return {
    report_type: reportType,
    row_data: row,
    document: String(row.Documento || "") || null,
    company: String(row["Nombre Compañía"] || "") || null,
    vendor: String(row.VendNombre || row.ClaveVend || "") || null,
    despacho: String(row.DespNombre || "") || null,
    agent: String(row.CAgente || row["Clave de Agente"] || "") || null,
    ramo: String(row.RamosNombre || "") || null,
    subramo: String(row["Sub Ramo"] || row.SRamoNombre || "") || null,
    gerencia: String(row.GerenciaNombre || "") || null,
    report_date: toIsoDate(reportType === "efectuada" ? row["Fecha de Pago"] : row.FLimPago),
    source_page: sourcePage,
    source_index: sourceIndex,
  };
}

async function readSicasReportViaSOAP(
  username: string,
  password: string,
  filters: ReportFilters,
): Promise<{ rows: Record<string, unknown>[]; control: Record<string, unknown>; keyCode: string }> {
  const endpoint = Deno.env.get("SICAS_SOAP_ENDPOINT");
  if (!endpoint) throw new Error("SICAS_SOAP_ENDPOINT no configurado.");

  const client = new SicasSoapReportClient({ endpoint, username, password });
  const isEfectuada = filters.reportType === "efectuada" || (!filters.reportType && filters.fechaDesde);
  const targetKeyCode = isEfectuada ? "H03846_Cob" : "H03430_001";
  const soapFilters = isEfectuada ? [] : [SicasSoapReportClient.createCobranzaFilter()];

  if (filters.fechaDesde && filters.fechaHasta) {
    const from = `${toSicasDate(filters.fechaDesde)} 00:00`;
    const to = `${toSicasDate(filters.fechaHasta)} 23:59:59`;
    soapFilters.push(SicasSoapReportClient.createDateRangeFilter(from, to, from, to, "DatPagosRec.FPago"));
  }

  const result = await client.executeReport({
    keyCode: targetKeyCode,
    itemsPerPage: -1,
    sortField: "DatRecibos.FDesde",
    filters: soapFilters,
  });

  return {
    rows: result.records as Record<string, unknown>[],
    // Pages:1 hace que el loop de paginación marque completed en la primera pasada
    control: { Pages: 1 },
    keyCode: targetKeyCode,
  };
}

async function processReportRun(
  supabase: ReturnType<typeof createClient>,
  runId: string,
  username: string,
  password: string,
  codeAuth: string,
) {
  let workerToken = "";
  try {
    const { data: run, error: runError } = await supabase.from("sicas_ccj_report_runs")
      .select("id, cache_key, report_type, filters, status, next_page, source_rows_processed, requested_by, trigger_source, retry_count")
      .eq("id", runId)
      .maybeSingle();
    if (runError) throw runError;
    if (!run || !["queued", "running"].includes(run.status)) return;
    const reportType = run.report_type as ReportType;
    workerToken = crypto.randomUUID();
    const claimTime = new Date();
    const leaseUntil = new Date(claimTime.getTime() + 110_000).toISOString();
    const { data: claimed, error: claimError } = await supabase.from("sicas_ccj_report_runs").update({
      status: "running",
      worker_token: workerToken,
      lease_until: leaseUntil,
      ...(run.status === "queued" ? { started_at: claimTime.toISOString() } : {}),
      updated_at: claimTime.toISOString(),
      error: null,
    }).eq("id", runId).in("status", ["queued", "running"])
      .or(`lease_until.is.null,lease_until.lt.${claimTime.toISOString()}`)
      .select("id").maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return;

    const startPage = Math.max(1, Number(run.next_page) || 1);
    if (Number(run.source_rows_processed || 0) >= REPORT_MAX_PAGES * REPORT_CHUNK_SIZE) {
      const continuationKey = `${run.cache_key}:continuacion:${startPage}`;
      const { data: continuation, error: continuationError } = await supabase.from("sicas_ccj_report_runs")
        .insert({
          cache_key: continuationKey,
          report_type: reportType,
          filters: run.filters || {},
          status: "queued",
          next_page: startPage,
          requested_by: run.requested_by,
          trigger_source: run.trigger_source,
        })
        .select("id").single();
      if (continuationError) throw continuationError;
      await supabase.from("sicas_ccj_report_runs").update({
        status: "completed",
        completed_at: new Date().toISOString(),
        worker_token: null,
        lease_until: null,
        updated_at: new Date().toISOString(),
      }).eq("id", runId).eq("worker_token", workerToken);
      scheduleReportWorker(continuation.id);
      return;
    }
    const pageNumbers = Array.from(
      { length: REPORT_PAGES_PER_WORKER },
      (_, index) => startPage + index,
    );
    const runFilters = (run.filters as ReportFilters) || {};
    runFilters.reportType = reportType;
    const useSOAP = reportType === "efectuada" && !!runFilters.fechaDesde;
    const pageResults: Array<{ rows: Record<string, unknown>[]; control: Record<string, unknown>; keyCode: string }> = [];
    if (useSOAP) {
      // SOAP ProcesarWS con H03846_Cob: soporta ConditionsAdd y devuelve todo en una llamada sin timeout.
      // REST /Report/ReadData no soporta ConditionsAdd para efectuada (retorna "Índice fuera de límites").
      pageResults.push(await readSicasReportViaSOAP(username, password, runFilters));
    } else {
      const sicasToken = await obtainToken(username, password, codeAuth);
      // SICAS rechaza ráfagas concurrentes en algunos reportes. Consumimos varias
      // páginas por ejecución, pero una por una, para respetar el servicio origen.
      for (const requestedPage of pageNumbers) {
        pageResults.push(await readSicasReport(sicasToken, reportType, requestedPage, REPORT_CHUNK_SIZE, false, runFilters));
      }
    }

    const synchronizedRows: Array<Record<string, unknown> & { record_key: string; data_hash: string }> = [];
    let sourceRowsProcessed = 0;
    let nextPage = startPage;
    let completed = false;

    for (let resultIndex = 0; resultIndex < pageResults.length; resultIndex++) {
      const sourcePage = pageNumbers[resultIndex];
      const rawRows = pageResults[resultIndex].rows;
      const control = pageResults[resultIndex].control;
      const totalPages = Number(control.Pages ?? control.TotalPages ?? 0) || 0;
      sourceRowsProcessed += rawRows.length;
      for (let sourceIndex = 0; sourceIndex < rawRows.length; sourceIndex++) {
        const rawRow = rawRows[sourceIndex];
        const row = normalizeRecord(rawRow, reportType);
        if (reportType === "pendiente" && String(row.Status_TXT || "").trim().toLocaleLowerCase("es-MX") !== "pendiente") continue;
        synchronizedRows.push({
          ...recordProjection(reportType, row, sourcePage, sourceIndex),
          record_key: await buildRecordKey(rawRow, row, reportType),
          data_hash: await sha256(JSON.stringify(row)),
        });
      }
      nextPage = sourcePage + 1;
      if (rawRows.length < REPORT_CHUNK_SIZE || (totalPages > 0 && sourcePage >= totalPages)) {
        completed = true;
        break;
      }
    }

    let insertedRows = 0;
    let updatedRows = 0;
    let unchangedRows = 0;
    if (synchronizedRows.length) {
      // SICAS puede repetir una misma fila dentro de una página. Postgres no permite
      // actualizar dos veces la misma llave en un solo UPSERT, así que consolidamos
      // duplicados idénticos antes de comparar y persistir.
      const uniqueRows = Array.from(new Map(
        synchronizedRows.map((row) => [String(row.record_key), row]),
      ).values());
      const keys = uniqueRows.map((row) => String(row.record_key));
      const { data: existing, error: existingError } = await supabase.from("sicas_ccj_records")
        .select("record_key, data_hash, updated_at")
        .eq("report_type", reportType)
        .in("record_key", keys);
      if (existingError) throw existingError;
      const existingByKey = new Map((existing || []).map((row) => [row.record_key, row]));
      const nowIso = new Date().toISOString();
      const upserts = uniqueRows.map((row) => {
        const previous = existingByKey.get(String(row.record_key));
        if (!previous) insertedRows++;
        else if (previous.data_hash !== row.data_hash) updatedRows++;
        else unchangedRows++;
        return {
          ...row,
          seen_run_id: runId,
          is_active: true,
          last_seen_at: nowIso,
          updated_at: previous && previous.data_hash === row.data_hash ? previous.updated_at : nowIso,
        };
      });
      const { error: rowsError } = await supabase.from("sicas_ccj_records")
        .upsert(upserts, { onConflict: "report_type,record_key" });
      if (rowsError) throw rowsError;
    }

    const { count: resultRows, error: countError } = await supabase.from("sicas_ccj_records")
      .select("record_key", { count: "exact", head: true })
      .eq("report_type", reportType).eq("seen_run_id", runId);
    if (countError) throw countError;

    const { data: currentRun, error: currentError } = await supabase.from("sicas_ccj_report_runs")
      .select("source_rows_processed, inserted_rows, updated_rows, unchanged_rows")
      .eq("id", runId).single();
    if (currentError) throw currentError;
    const now = new Date();
    // La réplica es acumulativa: no desactivamos registros al cerrar un segmento,
    // porque un histórico grande puede abarcar varios segmentos consecutivos.
    const deactivatedRows = 0;
    const update = completed
      ? {
        status: "completed",
        next_page: nextPage,
        source_rows_processed: Number(currentRun.source_rows_processed || 0) + sourceRowsProcessed,
        result_rows: resultRows || 0,
        completed_at: now.toISOString(),
        expires_at: null,
        inserted_rows: Number(currentRun.inserted_rows || 0) + insertedRows,
        updated_rows: Number(currentRun.updated_rows || 0) + updatedRows,
        unchanged_rows: Number(currentRun.unchanged_rows || 0) + unchangedRows,
        deactivated_rows: deactivatedRows,
        retry_count: 0,
        worker_token: null,
        lease_until: null,
        updated_at: now.toISOString(),
      }
      : {
        status: "running",
        next_page: nextPage,
        source_rows_processed: Number(currentRun.source_rows_processed || 0) + sourceRowsProcessed,
        result_rows: resultRows || 0,
        inserted_rows: Number(currentRun.inserted_rows || 0) + insertedRows,
        updated_rows: Number(currentRun.updated_rows || 0) + updatedRows,
        unchanged_rows: Number(currentRun.unchanged_rows || 0) + unchangedRows,
        retry_count: 0,
        worker_token: null,
        lease_until: null,
        updated_at: now.toISOString(),
      };
    const { error: updateError } = await supabase.from("sicas_ccj_report_runs").update(update)
      .eq("id", runId).eq("worker_token", workerToken);
    if (updateError) throw updateError;
    if (!completed) scheduleReportWorker(runId);
  } catch (error) {
    console.error("[SICAS CCJ report worker]", error);
    const errorMessage = error instanceof Error
      ? error.message
      : (() => {
        try {
          return JSON.stringify(error);
        } catch {
          return String(error);
        }
      })();
    const { data: failedRun } = await supabase.from("sicas_ccj_report_runs")
      .select("retry_count").eq("id", runId).maybeSingle();
    const retryCount = Number(failedRun?.retry_count || 0);
    const transient = /no respondió a tiempo|signal timed? ?out|HTTP (408|429|5\d\d)/i.test(errorMessage);
    if (transient && retryCount < 5) {
      await supabase.from("sicas_ccj_report_runs").update({
        status: "queued",
        retry_count: retryCount + 1,
        error: errorMessage,
        worker_token: null,
        lease_until: null,
        updated_at: new Date().toISOString(),
      }).eq("id", runId).eq("worker_token", workerToken);
      scheduleReportWorker(runId);
    } else {
      await supabase.from("sicas_ccj_report_runs").update({
        status: "failed",
        error: errorMessage,
        worker_token: null,
        lease_until: null,
        updated_at: new Date().toISOString(),
      }).eq("id", runId).eq("worker_token", workerToken);
    }
  }
}

async function latestRun(supabase: ReturnType<typeof createClient>, reportType: ReportType, statuses: string[]) {
  const { data, error } = await supabase.from("sicas_ccj_report_runs")
    .select("id, status, next_page, source_rows_processed, result_rows, inserted_rows, updated_rows, unchanged_rows, deactivated_rows, trigger_source, started_at, completed_at, updated_at, error")
    .eq("report_type", reportType).in("status", statuses)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

// A diferencia de latestRun (que agrupa por report_type sin importar el filtro),
// esto solo mira corridas que pertenecen a la MISMA ventana de fechas (el cache_key
// de una continuación es "<cacheKey>:continuacion:<page>", por eso el prefijo).
async function latestRunByCachePrefix(supabase: ReturnType<typeof createClient>, cachePrefix: string, statuses: string[]) {
  const { data, error } = await supabase.from("sicas_ccj_report_runs")
    .select("id, status, next_page, source_rows_processed, result_rows, inserted_rows, updated_rows, unchanged_rows, deactivated_rows, trigger_source, started_at, completed_at, updated_at, error")
    .like("cache_key", `${cachePrefix}%`).in("status", statuses)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

async function ensureSync(
  supabase: ReturnType<typeof createClient>,
  reportType: ReportType,
  triggerSource: "automatic" | "manual" | "initial",
  requestedBy: string | null,
  force: boolean,
  filters: ReportFilters = {},
) {
  const cacheKey = await buildCacheKey(reportType, filters);

  const active = await latestRunByCachePrefix(supabase, cacheKey, ["queued", "running"]);
  if (active) {
    // Las consultas del panel no deben lanzar trabajadores duplicados. Solo
    // iniciamos una cola nueva o recuperamos una ejecución sin actividad.
    const stale = !active.updated_at || new Date(active.updated_at).getTime() < Date.now() - 2 * 60_000;
    if (active.status === "queued" || stale) scheduleReportWorker(active.id);
    return active;
  }

  const resumable = await latestRunByCachePrefix(supabase, cacheKey, ["failed"]);
  if (resumable?.next_page > 1) {
    await supabase.from("sicas_ccj_report_runs").update({
      status: "queued",
      retry_count: 0,
      error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", resumable.id);
    scheduleReportWorker(resumable.id);
    return { ...resumable, status: "queued", error: null };
  }

  if (!force) {
    const completed = await latestRunByCachePrefix(supabase, cacheKey, ["completed"]);
    const { data: config } = await supabase.from("sicas_ccj_sync_config")
      .select("interval_hours").eq("id", true).maybeSingle();
    const intervalHours = Number(config?.interval_hours) || DEFAULT_SYNC_INTERVAL_HOURS;
    if (completed?.completed_at && new Date(completed.completed_at).getTime() > Date.now() - intervalHours * 60 * 60_000) {
      return null;
    }
  }

  const { data: created, error } = await supabase.from("sicas_ccj_report_runs")
    .insert({
      cache_key: cacheKey,
      report_type: reportType,
      filters,
      status: "queued",
      requested_by: requestedBy,
      trigger_source: triggerSource,
    })
    .select("id, status, next_page, source_rows_processed, result_rows, inserted_rows, updated_rows, unchanged_rows, deactivated_rows, trigger_source, started_at, completed_at, updated_at, error")
    .single();
  if (error) {
    if (error.code === "23505") return await latestRunByCachePrefix(supabase, cacheKey, ["queued", "running"]);
    throw error;
  }
  scheduleReportWorker(created.id);
  return created;
}

function applyLocalFilters(query: any, filters: ReportFilters) {
  let filtered = query;
  if (filters.fechaDesde) filtered = filtered.gte("report_date", filters.fechaDesde);
  if (filters.fechaHasta) filtered = filtered.lte("report_date", filters.fechaHasta);
  if (filters.documento) filtered = filtered.ilike("document", `%${sanitizeFilter(filters.documento)}%`);
  if (filters.compania) filtered = filtered.ilike("company", `%${sanitizeFilter(filters.compania)}%`);
  if (filters.vendedor) filtered = filtered.ilike("vendor", `%${sanitizeFilter(filters.vendedor)}%`);
  if (filters.despacho) filtered = filtered.ilike("despacho", `%${sanitizeFilter(filters.despacho)}%`);
  if (filters.agente) filtered = filtered.ilike("agent", `%${sanitizeFilter(filters.agente)}%`);
  if (filters.ramo) filtered = filtered.ilike("ramo", `%${sanitizeFilter(filters.ramo)}%`);
  if (filters.subramo) filtered = filtered.ilike("subramo", `%${sanitizeFilter(filters.subramo)}%`);
  if (filters.gerencia) filtered = filtered.ilike("gerencia", `%${sanitizeFilter(filters.gerencia)}%`);
  return filtered;
}

async function readLocalRecords(
  supabase: ReturnType<typeof createClient>,
  reportType: ReportType,
  filters: ReportFilters,
  page: number,
  pageSize: number,
  exportAll: boolean,
) {
  if (!exportAll) {
    const from = (page - 1) * pageSize;
    const query = supabase.from("sicas_ccj_records")
      .select("row_data", { count: "exact" })
      .eq("report_type", reportType).eq("is_active", true)
      .order("source_page").order("source_index")
      .range(from, from + pageSize - 1);
    const { data, count, error } = await applyLocalFilters(query, filters);
    if (error) throw error;
    return { rows: (data || []).map((item: any) => item.row_data), total: count || 0 };
  }

  const rows: Record<string, unknown>[] = [];
  for (let from = 0;; from += 1000) {
    const query = supabase.from("sicas_ccj_records").select("row_data")
      .eq("report_type", reportType).eq("is_active", true)
      .order("source_page").order("source_index")
      .range(from, from + 999);
    const { data, error } = await applyLocalFilters(query, filters);
    if (error) throw error;
    rows.push(...(data || []).map((item: any) => item.row_data));
    if (!data || data.length < 1000) break;
  }
  return { rows, total: rows.length };
}

function progressFromRun(run: any) {
  if (!run) return undefined;
  return {
    runId: run.id,
    nextPage: run.next_page,
    sourceRowsProcessed: run.source_rows_processed,
    resultRows: run.result_rows,
    insertedRows: run.inserted_rows,
    updatedRows: run.updated_rows,
    unchangedRows: run.unchanged_rows,
    deactivatedRows: run.deactivated_rows,
    triggerSource: run.trigger_source,
    startedAt: run.started_at,
    updatedAt: run.updated_at,
    completedAt: run.completed_at,
  };
}

async function cronAuthorized(supabase: ReturnType<typeof createClient>, req: Request) {
  const supplied = req.headers.get("X-Sicas-CCJ-Cron") || "";
  if (!supplied) return false;
  const { data, error } = await supabase.from("sicas_ccj_sync_config")
    .select("cron_secret_hash").eq("id", true).maybeSingle();
  if (error || !data?.cron_secret_hash) return false;
  return await sha256(supplied) === data.cron_secret_hash;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse(405, { ok: false, error: "Método no permitido." });

  try {
    const serviceRoleKey = getSupabaseSecretKey()!;
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      serviceRoleKey,
    );
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse(401, { ok: false, error: "No autorizado." });

    const body = await req.json().catch(() => ({})) as ReportRequest;
    const { data: config } = await supabase.from("sicas_config")
      .select("sicas_usuario, sicas_password, code_auth").limit(1).maybeSingle();
    const username = Deno.env.get("SICAS_USUARIO") || Deno.env.get("SICAS_USERNAME") || config?.sicas_usuario || "";
    const password = Deno.env.get("SICAS_PASSWORD") || config?.sicas_password || "";
    const codeAuth = Deno.env.get("SICAS_CODE_AUTH") || config?.code_auth || "";

    if (body.action === "processReportRun" || body.action === "processPendingRun") {
      if (!isSupabaseSecretKey(token) || !body.runId) {
        return jsonResponse(403, { ok: false, error: "Worker no autorizado." });
      }
      if (!username || !password) {
        await supabase.from("sicas_ccj_report_runs").update({
          status: "failed",
          error: "Las credenciales REST de SICAS no están configuradas.",
          updated_at: new Date().toISOString(),
        }).eq("id", body.runId);
        return jsonResponse(503, { ok: false, error: "Credenciales SICAS no configuradas." });
      }
      EdgeRuntime.waitUntil(processReportRun(supabase, body.runId, username, password, codeAuth));
      return jsonResponse(202, { ok: true, status: "worker_started", runId: body.runId });
    }

    if (body.action === "scheduledSync") {
      if (!await cronAuthorized(supabase, req)) {
        return jsonResponse(403, { ok: false, error: "Cron no autorizado." });
      }
      if (!username || !password) {
        return jsonResponse(503, { ok: false, error: "Credenciales SICAS no configuradas." });
      }
      const [efectuada, pendiente] = await Promise.all([
        ensureSync(supabase, "efectuada", "automatic", null, true, defaultAutoSyncFilters("efectuada")),
        ensureSync(supabase, "pendiente", "automatic", null, true, defaultAutoSyncFilters("pendiente")),
      ]);
      return jsonResponse(202, {
        ok: true,
        status: "queued",
        runs: { efectuada: progressFromRun(efectuada), pendiente: progressFromRun(pendiente) },
      });
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return jsonResponse(401, { ok: false, error: "Sesión no válida." });
    const { data: profile } = await supabase.from("usuarios").select("rol, activo").eq("id", user.id).maybeSingle();
    const role = String(profile?.rol || "").toLowerCase();
    if (!profile?.activo || !["administrador", "admin"].includes(role)) {
      return jsonResponse(403, { ok: false, error: "Este reporte es exclusivo para administradores." });
    }

    const reportType: ReportType = body.reportType === "pendiente" ? "pendiente" : "efectuada";

    if (body.action === "cancelSync") {
      await supabase.from("sicas_ccj_report_runs")
        .update({ status: "failed", error: "Cancelado manualmente.", worker_token: null, lease_until: null, updated_at: new Date().toISOString() })
        .eq("report_type", reportType).in("status", ["queued", "running"]);
      return jsonResponse(200, { ok: true });
    }

    const page = Math.max(1, Math.floor(Number(body.page) || 1));
    const pageSize = Math.min(100, Math.max(10, Math.floor(Number(body.pageSize) || 50)));
    const exportAll = body.exportAll === true;
    const filters = normalizeFiltersForCache(body.filters || {});

    if (body.forceRefresh && (!username || !password)) {
      return jsonResponse(503, { ok: false, error: "Las credenciales REST de SICAS no están configuradas." });
    }

    let active = await latestRun(supabase, reportType, ["queued", "running"]);
    if (body.forceRefresh) {
      active = await ensureSync(supabase, reportType, "manual", user.id, true, defaultAutoSyncFilters(reportType));
    } else if (!active && username && password) {
      active = await ensureSync(supabase, reportType, "automatic", user.id, false, defaultAutoSyncFilters(reportType));
    }

    const local = await readLocalRecords(supabase, reportType, filters, page, pageSize, exportAll);
    const completed = await latestRun(supabase, reportType, ["completed"]);
    if (!active && local.total === 0 && username && password) {
      active = await ensureSync(supabase, reportType, "initial", user.id, true, defaultAutoSyncFilters(reportType));
    }
    const syncRun = active || completed;
    const keyCode = reportType === "efectuada" ? "H02761" : "HWS03669_008";

    return jsonResponse(200, {
      ok: true,
      status: active?.status || "completed",
      reportType,
      columns: COLUMNS[reportType],
      rows: local.rows,
      pagination: {
        page,
        pageSize: exportAll ? local.rows.length : pageSize,
        total: local.total,
        pages: Math.max(1, Math.ceil(local.total / pageSize)),
      },
      progress: progressFromRun(syncRun),
      source: { api: "Base local · sincronizada con SICAS", keyCode, live: true },
    });
  } catch (error) {
    console.error("[SICAS CCJ Reports]", error);
    return jsonResponse(502, {
      ok: false,
      error: error instanceof Error ? error.message : "Error inesperado al consultar SICAS.",
    });
  }
});
