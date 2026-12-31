import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { SicasSoapReportClient } from "../_shared/sicasSoapReportClient.ts";
import { getSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// DISCOVERY_ITEMS_PER_PAGE=10 evita timeouts en la fase de descubrimiento.
// Una vez confirmada la conexión, cada página subsecuente usa SYNC_ITEMS_PER_PAGE.
// Incrementar SYNC_ITEMS_PER_PAGE gradualmente (10→25→50→100) tras validar estabilidad.
const DISCOVERY_ITEMS_PER_PAGE = 10;
const SYNC_ITEMS_PER_PAGE = 10;
const ITEMS_PER_PAGE = SYNC_ITEMS_PER_PAGE; // alias para compatibilidad interna
const MAX_SECONDS = 90; // increased from 45 — gives SICAS more time to respond
const PAGES_PER_BATCH = 999;
const MAX_RETRIES_PER_PAGE = 3;
const RETRY_DELAY_MS = 5000;
// Adaptive backoff: base delay grows exponentially after consecutive timeouts
const BACKOFF_BASE_MS = 3000;    // increased from 1500
const BACKOFF_MAX_MS = 30000;    // cap at 30s between pages
const BACKOFF_MULTIPLIER = 1.8;

// Valid terminal reasons for a sync job
type FinalReason =
  | "completed_last_page_short"   // normal: last page < itemsPerPage
  | "completed_single_page"       // all data fit in one page
  | "failed_timeout"              // SICAS didn't respond
  | "failed_sicas_error"          // SICAS returned error
  | "cancelled"                   // user cancelled
  | "stuck_job_detected"          // auto-recovery: job was stuck
  | "partial_no_data"             // SICAS responded but no records
  | "unknown";

interface PageLogEntry {
  page: number;
  itemsPerPage: number;
  recordsReceived: number;
  hasMore: boolean;
  durationMs: number;
  totalFetchedSoFar: number;
  inserted: number;
  updated: number;
  errors: number;
}

interface SyncState {
  currentPage: number;
  totalPages: number;
  totalRecordsInSicas: number;
  totalFetched: number;
  totalInserted: number;
  totalUpdated: number;
  totalUpserted: number;
  totalErrors: number;
  emptyPages: number;
  retriedPages: number;
  failedPages: number[];
  droppedPages: number[];
  retryAttempts: Record<string, number>;
  incrementalSince?: string;
  transport: "soap";
  probeMode?: boolean;
  lastPageWasFull?: boolean;
  finalReason?: FinalReason;
  // Rolling log: last 20 pages only (to avoid bloating error_message column)
  recentPages?: PageLogEntry[];
  pagesProcessed?: number;
  docsBeforeSync?: number;
  consecutiveTimeouts?: number; // adaptive backoff counter — resets on success
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatNumber(n: number): string {
  return n.toLocaleString("es-MX");
}

function maskSecret(s: string): string {
  if (!s || s.length < 3) return "***";
  return s.substring(0, 3) + "*".repeat(Math.min(s.length - 3, 6));
}

function appendPageLog(syncState: SyncState, entry: PageLogEntry): void {
  if (!syncState.recentPages) syncState.recentPages = [];
  syncState.recentPages.push(entry);
  // Keep only last 20 pages to avoid bloating the state column
  if (syncState.recentPages.length > 20) {
    syncState.recentPages = syncState.recentPages.slice(-20);
  }
  syncState.pagesProcessed = (syncState.pagesProcessed || 0) + 1;
}

async function triggerSelfContinuation(jobId: string): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = getSupabaseSecretKey()!;
  const url = `${supabaseUrl}/functions/v1/sicas-bulk-sync`;
  try {
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({ action: "continue", jobId }),
    });
  } catch (e) {
    console.error(`[BULK-SYNC] Self-continuation failed: ${(e as Error).message}`);
  }
}

async function fetchSoapPage(
  client: SicasSoapReportClient,
  keyCode: string,
  page: number,
  itemsPerPage: number,
  _incrementalSince?: string
): Promise<{ records: Record<string, unknown>[]; totalPages: number; totalRecords: number; currentPage: number; hasMore: boolean; durationMs: number }> {
  const t0 = Date.now();
  const result = await client.executeReport({
    keyCode,
    page,
    itemsPerPage,
    sortField: "DatDocumentos.FCaptura DESC",
    typeFormat: "XML",
  });
  const durationMs = Date.now() - t0;

  if (!result.success && result.message) {
    throw new Error(`SICAS SOAP error: ${result.message}`);
  }

  const records = result.records || [];

  // SICAS SOAP does NOT return a grand total — probe-based pagination:
  // keep fetching while page is full; stop when page is short.
  const hasMore = records.length >= itemsPerPage;
  const UNKNOWN_TOTAL_SENTINEL = 999999;
  const totalPages = hasMore ? UNKNOWN_TOTAL_SENTINEL : page;
  const totalRecords = hasMore ? UNKNOWN_TOTAL_SENTINEL : (page - 1) * itemsPerPage + records.length;

  console.log(`[BULK-SYNC] Page ${page}: ${records.length}/${itemsPerPage} records | hasMore=${hasMore} | ${durationMs}ms`);

  return { records, totalPages, totalRecords, currentPage: page, hasMore, durationMs };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action: string = body.action || "start";

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = getSupabaseSecretKey()!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Read config
    const { data: sicasConfig } = await supabase
      .from("sicas_config")
      .select("id, endpoint, sicas_usuario, sicas_password, code_auth, use_rest, current_report_code, last_successful_report, alternate_report_codes, report_test_history, local_first_mode, auto_sync_enabled, soap_diagnostic_enabled")
      .limit(1)
      .maybeSingle();

    // LOCAL_FIRST_SAFE_MODE: block massive sync unless explicitly allowed
    if (sicasConfig?.local_first_mode && action === "start") {
      const hasValidatedReport = !!sicasConfig.current_report_code || !!sicasConfig.report_test_history?.recommended_code;
      if (!hasValidatedReport) {
        return jsonResponse(403, {
          ok: false,
          error: "Modo Local First activo. La sincronizacion masiva esta deshabilitada hasta que un KeyCode SOAP sea validado via diagnostico.",
          local_first_mode: true,
        });
      }
    }

    // Block cron-triggered syncs when auto_sync is disabled
    if (action === "start" && sicasConfig?.auto_sync_enabled === false) {
      const triggeredBy: string = body.triggeredBy || "";
      if (triggeredBy.startsWith("cron")) {
        return jsonResponse(200, {
          ok: false,
          error: "Sincronizacion automatica pausada (auto_sync_enabled=false).",
          auto_sync_paused: true,
        });
      }
    }

    // Block diagnostic if explicitly disabled
    if (action === "diagnostic" && sicasConfig?.soap_diagnostic_enabled === false) {
      return jsonResponse(403, {
        ok: false,
        error: "El diagnostico SOAP esta deshabilitado en la configuracion.",
      });
    }

    // Check circuit breaker before proceeding
    const { data: cbData } = await supabase.rpc('check_sicas_circuit_breaker');
    const cbState = cbData || { is_open: false };
    if (cbState.is_open && action !== "status" && action !== "cancel") {
      return jsonResponse(503, {
        ok: false,
        error: "SICAS esta respondiendo con errores o lentitud. MOVI pauso temporalmente los procesos automaticos para evitar saturacion.",
        circuit_breaker: cbState,
      });
    }

    // SOAP-only transport (REST not available for this SICAS license)
    // Fallback uses .com (HTTPS valid cert). .com.mx has invalid TLS (UnknownIssuer).
    const soapEndpoint = sicasConfig?.endpoint || "https://www.sicasonline.com/SICASOnline/WS_SICASOnline.asmx";
    const wsUsername = Deno.env.get("SICAS_USERNAME") || sicasConfig?.sicas_usuario || "";
    const wsPassword = Deno.env.get("SICAS_PASSWORD") || sicasConfig?.sicas_password || "";
    const sicasUser = Deno.env.get("SICAS_USUARIO") || sicasConfig?.sicas_usuario || "";
    const sicasUserPassword = sicasConfig?.sicas_password || Deno.env.get("SICAS_PASSWORD") || "";

    if (!wsUsername || !wsPassword) {
      return jsonResponse(400, { ok: false, error: "Credenciales SICAS no configuradas. Revisa la configuracion SICAS." });
    }

    // Diagnostic validated that variant F (no CredentialsUserSICAS) works for this account
    const skipCredSicas = sicasConfig?.report_test_history?.recommended_variant === "F_no_credsicas_xml";
    // Security: never log full credentials
    console.log(`[BULK-SYNC] SOAP client: user=${maskSecret(wsUsername)}, endpoint=${soapEndpoint}, skipCredSicas=${skipCredSicas}`);
    const soapClient = new SicasSoapReportClient({
      endpoint: soapEndpoint,
      username: wsUsername,
      password: wsPassword,
      sicasUser: sicasUser || undefined,
      sicasPassword: sicasUser ? sicasUserPassword : undefined,
      skipCredentialsUserSICAS: skipCredSicas,
    });

    // Determine keycode from DB config with fallback chain (SOAP ProcesarWS)
    // NOTE: HAPPDATAL_D004 is for cobranza (receivables), NOT documents - excluded intentionally
    const DOCUMENT_REPORT_CODES = [
      sicasConfig?.last_successful_report,
      sicasConfig?.current_report_code,
      "HWS_DOCTOS",
      "H03117",
      "HWS03668_WS",
      "H03400",
    ].filter((c): c is string => !!c && c.length > 0);
    const reportCodesToTry = [...new Set(DOCUMENT_REPORT_CODES)];
    const keyCode = body.keyCode || reportCodesToTry[0] || "HWS_DOCTOS";

    console.log(`[BULK-SYNC] Using SOAP ProcesarWS with keyCode: ${keyCode} (fallbacks: ${reportCodesToTry.slice(1).join(", ")})`);

    // ── ACTION: start ──────────────────────────────────────────────────
    if (action === "start") {
      // Auto-recover stale jobs (stuck for more than 10 minutes without update)
      await supabase
        .from("sicas_sync_jobs")
        .update({
          status: "failed",
          error_message: "Auto-recovery: job stuck sin actualizacion por mas de 10 minutos",
          finished_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .in("status", ["queued", "running"])
        .lt("updated_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());

      // Check if there's already a running job (not stale)
      const { data: activeJob } = await supabase
        .from("sicas_sync_jobs")
        .select("id, status, percent, current_page, total_pages, total_synced, total_in_sicas")
        .in("status", ["queued", "running"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (activeJob) {
        return jsonResponse(200, {
          ok: true,
          jobId: activeJob.id,
          status: activeJob.status,
          message: "Ya hay una sincronizacion en progreso.",
          alreadyRunning: true,
          progress: {
            percent: activeJob.percent,
            currentPage: activeJob.current_page,
            totalPages: activeJob.total_pages,
            totalSynced: activeJob.total_synced,
            totalInSicas: activeJob.total_in_sicas,
          },
        });
      }

      // Determine incremental date filter
      const mode: string = body.mode || "full";
      let incrementalSince: string | undefined;
      if (mode === "incremental") {
        const { data: lastJob } = await supabase
          .from("sicas_sync_jobs")
          .select("finished_at")
          .eq("status", "completed")
          .order("finished_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (lastJob?.finished_at) {
          const since = new Date(lastJob.finished_at);
          since.setDate(since.getDate() - 3);
          incrementalSince = since.toISOString().split("T")[0];
          console.log(`[BULK-SYNC] Incremental mode: fetching since ${incrementalSince}`);
        } else {
          console.log(`[BULK-SYNC] No previous sync, falling back to full mode`);
        }
      }

      // Snapshot doc count before sync for the final report
      const { count: docsBeforeSync } = await supabase
        .from("sicas_documents")
        .select("*", { count: "exact", head: true });

      // Create the job record
      const syncState: SyncState = {
        currentPage: 0,
        totalPages: 0,
        totalRecordsInSicas: 0,
        totalFetched: 0,
        totalInserted: 0,
        totalUpdated: 0,
        totalUpserted: 0,
        totalErrors: 0,
        emptyPages: 0,
        retriedPages: 0,
        failedPages: [],
        droppedPages: [],
        retryAttempts: {},
        incrementalSince,
        transport: "soap",
        probeMode: true,
        lastPageWasFull: undefined,
        pagesProcessed: 0,
        recentPages: [],
        docsBeforeSync: docsBeforeSync || 0,
      };

      const { data: job, error: jobError } = await supabase
        .from("sicas_sync_jobs")
        .insert({
          mode: mode || "full",
          status: "running",
          triggered_by: body.triggeredBy || null,
          keycode: `${keyCode}_SOAP`,
          started_at: new Date().toISOString(),
          total_pages: 0,
          current_page: 0,
          total_synced: 0,
          total_in_sicas: 0,
          total_errors: 0,
          percent: 0,
          error_message: JSON.stringify(syncState),
        })
        .select("id")
        .single();

      if (jobError) throw new Error(`Error creating job: ${jobError.message}`);

      console.log(`[BULK-SYNC] Created job ${job.id}. Using SOAP ProcesarWS.`);

      // Trigger self-continuation to begin actual sync work
      EdgeRuntime.waitUntil(
        sleep(500).then(() => triggerSelfContinuation(job.id))
      );

      return jsonResponse(200, {
        ok: true,
        jobId: job.id,
        status: "running",
        transport: "soap",
      });
    }

    // ── ACTION: continue ───────────────────────────────────────────────
    if (action === "continue" && body.jobId) {
      const jobId = body.jobId as string;
      const { data: job } = await supabase
        .from("sicas_sync_jobs")
        .select("*")
        .eq("id", jobId)
        .maybeSingle();

      if (!job || job.status !== "running") {
        return jsonResponse(200, {
          ok: true,
          status: job?.status || "not_found",
        });
      }

      // Use the keycode stored in the job
      const effectiveKeyCode = job.keycode
        ? job.keycode.replace(/_SOAP$/, "").replace(/_REST$/, "")
        : keyCode;

      let syncState: SyncState;
      try {
        syncState = JSON.parse(job.error_message || "{}");
      } catch {
        return jsonResponse(200, { ok: true, status: "invalid_state" });
      }

      // Initialize fields for backward compat
      if (syncState.emptyPages === undefined) syncState.emptyPages = 0;
      if (syncState.retriedPages === undefined) syncState.retriedPages = 0;
      if (!Array.isArray(syncState.failedPages)) syncState.failedPages = [];
      if (!Array.isArray(syncState.droppedPages)) syncState.droppedPages = [];
      if (!syncState.retryAttempts || typeof syncState.retryAttempts !== "object") syncState.retryAttempts = {};
      if (!syncState.transport) syncState.transport = "soap";

      // Mark as actively running
      await supabase
        .from("sicas_sync_jobs")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", jobId);

      // Discovery phase: totalPages === 0 means we need to fetch page 1
      if (syncState.totalPages === 0) {
        // Track discovery attempts to prevent infinite loops
        const discoveryAttempts = ((syncState as any).discoveryAttempts || 0) + 1;
        (syncState as any).discoveryAttempts = discoveryAttempts;

        // Persist attempt counter immediately so it survives edge function timeouts
        await supabase.from("sicas_sync_jobs").update({
          error_message: JSON.stringify(syncState),
          updated_at: new Date().toISOString(),
        }).eq("id", jobId);

        if (discoveryAttempts > 5) {
          await supabase.from("sicas_sync_jobs").update({
            status: "failed",
            error_message: "Conexion SICAS correcta, autenticacion correcta, pero el reporte HWS_DOCTOS no devolvio registros utiles de poliza tras multiples intentos. Verificar formato o acceso del reporte con SICAS.",
            finished_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }).eq("id", jobId);
          return jsonResponse(200, { ok: false, status: "failed", error: "Conexion SICAS correcta pero el reporte no devolvio polizas utiles tras multiples intentos." });
        }

        console.log(`[BULK-SYNC] Discovery phase (attempt ${discoveryAttempts}/5): fetching page 1 via SOAP — itemsPerPage=${DISCOVERY_ITEMS_PER_PAGE}...`);
        let firstPageResult: { records: Record<string, unknown>[]; totalPages: number; totalRecords: number; currentPage: number } | null = null;
        let usedKeyCode = effectiveKeyCode;

        // Try primary keycode, then fallbacks (limit to 1 code per invocation to stay within edge function time limit)
        const codesToAttempt = [effectiveKeyCode, ...reportCodesToTry.filter(c => c !== effectiveKeyCode)];
        let lastError = "";

        for (const tryCode of codesToAttempt) {
          let succeeded = false;
          for (let attempt = 1; attempt <= 1; attempt++) {
            try {
              // Use DISCOVERY_ITEMS_PER_PAGE (10) to avoid timeouts on first contact
              const result = await fetchSoapPage(soapClient, tryCode, 1, DISCOVERY_ITEMS_PER_PAGE, syncState.incrementalSince);
              if (result.records.length > 0 || result.totalRecords > 0) {
                firstPageResult = result;
                usedKeyCode = tryCode;
                succeeded = true;
              } else {
                console.log(`[BULK-SYNC] Code "${tryCode}" returned 0 records. Trying next code...`);
              }
              break;
            } catch (e: unknown) {
              const errMsg = (e as Error).message || "";
              lastError = errMsg;
              console.error(`[BULK-SYNC] Page 1 with code "${tryCode}" attempt ${attempt}/${MAX_RETRIES_PER_PAGE} failed: ${errMsg}`);

              const isNonRetryable = /no encontrado|not found|no existe|no habilitado|not enabled|invalid.*report|credenciales|unauthorized|forbidden|denegad|timeout|SICAS no respondio/i.test(errMsg);
              if (isNonRetryable) {
                console.warn(`[BULK-SYNC] Non-retryable error for code "${tryCode}". Trying next code...`);
                if (sicasConfig?.id) {
                  await supabase.from("sicas_config").update({
                    report_test_history: {
                      ...(sicasConfig?.report_test_history || {}),
                      last_test_at: new Date().toISOString(),
                      last_failed_code: tryCode,
                      last_failed_error: errMsg,
                    },
                    updated_at: new Date().toISOString(),
                  }).eq("id", sicasConfig.id);
                }
                break;
              }

              if (attempt === MAX_RETRIES_PER_PAGE) break;
              await sleep(RETRY_DELAY_MS * attempt);
            }
          }
          if (succeeded) {
            if (sicasConfig?.id && tryCode !== sicasConfig?.last_successful_report) {
              await supabase.from("sicas_config").update({
                last_successful_report: tryCode,
                report_test_history: {
                  ...(sicasConfig?.report_test_history || {}),
                  last_test_at: new Date().toISOString(),
                  successful_codes: [...new Set([...(sicasConfig?.report_test_history?.successful_codes || []), tryCode])],
                },
                updated_at: new Date().toISOString(),
              }).eq("id", sicasConfig.id);
            }
            console.log(`[BULK-SYNC] SOAP connected with code "${tryCode}", ${firstPageResult?.records.length || 0} records on page 1`);
            break;
          }
        }

        if (!firstPageResult || firstPageResult.records.length === 0) {
          const { count: localDocsCount } = await supabase
            .from("sicas_documents")
            .select("*", { count: "exact", head: true });

          const hasLocalData = (localDocsCount || 0) > 0;

          // Distinguish between timeout (server unreachable) and metadata-only response (server responds but no useful records)
          const isTimeout = /timeout|no respondio|no responde/i.test(lastError);
          let message: string;
          let syncStatus: string;

          if (isTimeout) {
            message = `Conexion SICAS: timeout. El servidor SOAP no respondio en el tiempo esperado. Codigos probados: ${codesToAttempt.join(", ")}.`;
            syncStatus = hasLocalData ? "empty" : "failed";
          } else if (lastError) {
            message = `Conexion SICAS correcta pero el reporte no devolvio polizas utiles. Codigos probados: ${codesToAttempt.join(", ")}. Detalle: ${lastError}`;
            syncStatus = "partial_response";
          } else {
            message = `Conexion SICAS correcta, autenticacion correcta, pero el reporte ${codesToAttempt[0]} no devolvio registros de poliza. Verificar formato o acceso del reporte con SICAS.`;
            syncStatus = "partial_response";
          }

          const finalMessage = hasLocalData
            ? `${message} (${formatNumber(localDocsCount || 0)} documentos locales disponibles de sincronizaciones anteriores)`
            : message;

          await supabase.from("sicas_sync_jobs").update({
            status: syncStatus,
            error_message: finalMessage,
            finished_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            percent: hasLocalData ? 100 : 0,
            total_synced: localDocsCount || 0,
          }).eq("id", jobId);

          return jsonResponse(200, {
            ok: hasLocalData,
            status: syncStatus,
            message: finalMessage,
            localDocsAvailable: localDocsCount || 0,
            triedCodes: codesToAttempt,
            transport: "soap",
          });
        }

        // Update job keycode if we used a different one
        if (usedKeyCode !== effectiveKeyCode) {
          await supabase.from("sicas_sync_jobs").update({
            keycode: `${usedKeyCode}_SOAP`,
          }).eq("id", jobId);
        }

        syncState.probeMode = true;
        syncState.totalPages = firstPageResult.totalPages;
        syncState.totalRecordsInSicas = firstPageResult.totalRecords;
        syncState.totalFetched = firstPageResult.records.length;
        syncState.lastPageWasFull = firstPageResult.hasMore;
        syncState.currentPage = 1;

        console.log(`[BULK-SYNC] Discovery: page 1 returned ${firstPageResult.records.length}/${DISCOVERY_ITEMS_PER_PAGE} records | hasMore=${firstPageResult.hasMore} | ${firstPageResult.durationMs}ms`);

        // Process page 1 records
        let p1Inserted = 0, p1Updated = 0;
        if (firstPageResult.records.length > 0) {
          const despachoNameToOffice = await loadDespachoNameMap(supabase);
          const { vendorToUser, vendorToOficina } = await loadVendorMaps(supabase);
          const documents = firstPageResult.records
            .map((raw) => mapDocument(raw, usedKeyCode, despachoNameToOffice, vendorToUser, vendorToOficina))
            .filter((d) => d !== null);
          const result = await upsertDocuments(supabase, documents);
          syncState.totalUpserted += result.upserted;
          syncState.totalInserted = (syncState.totalInserted || 0) + result.inserted;
          syncState.totalUpdated = (syncState.totalUpdated || 0) + result.updated;
          syncState.totalErrors += result.errors;
          p1Inserted = result.inserted;
          p1Updated = result.updated;
          console.log(`[BULK-SYNC] Page 1 upsert: +${result.inserted} inserted, ~${result.updated} updated, ${result.errors} errors`);
        }

        appendPageLog(syncState, {
          page: 1,
          itemsPerPage: DISCOVERY_ITEMS_PER_PAGE,
          recordsReceived: firstPageResult.records.length,
          hasMore: firstPageResult.hasMore,
          durationMs: firstPageResult.durationMs,
          totalFetchedSoFar: syncState.totalFetched,
          inserted: p1Inserted,
          updated: p1Updated,
          errors: 0,
        });

        syncState.currentPage = 2;

        // percent: show 5% after page 1 (we don't know total yet)
        const p1Percent = firstPageResult.hasMore ? 5 : 100;

        await supabase.from("sicas_sync_jobs").update({
          total_pages: syncState.totalPages,
          total_in_sicas: syncState.totalRecordsInSicas,
          current_page: 1,
          total_synced: syncState.totalUpserted,
          percent: p1Percent,
          error_message: JSON.stringify(syncState),
          updated_at: new Date().toISOString(),
        }).eq("id", jobId).eq("status", "running");

        // If first page wasn't full, all data was on page 1 — done
        if (!firstPageResult.hasMore) {
          console.log("[BULK-SYNC] SOAP returned all records in single page. Completing.");
          syncState.finalReason = "completed_single_page";
          await markComplete(supabase, jobId, syncState);
          return jsonResponse(200, { ok: true, jobId, status: "completed", transport: "soap" });
        }

        EdgeRuntime.waitUntil(sleep(1000).then(() => triggerSelfContinuation(jobId)));
        return jsonResponse(200, { ok: true, jobId, status: "running", progress: {
          percent: p1Percent, currentPage: 1, totalPages: syncState.totalPages,
          totalRecordsInSicas: syncState.totalRecordsInSicas,
          totalFetched: syncState.totalFetched,
          probeMode: true,
        }});
      }

      // Probe mode: done when last page was not full (hasMore=false)
      const probeComplete = syncState.probeMode && syncState.lastPageWasFull === false;
      const pageCountComplete = syncState.currentPage > syncState.totalPages && syncState.totalPages > 0 && syncState.totalPages < 999999;

      if (probeComplete || pageCountComplete) {
        if (syncState.failedPages.length > 0) {
          console.log(`[BULK-SYNC] All pages visited, retrying ${syncState.failedPages.length} failed pages...`);
          syncState.currentPage = -1;
        } else {
          if (!syncState.finalReason) syncState.finalReason = probeComplete ? "completed_last_page_short" : "completed_last_page_short";
          await markComplete(supabase, jobId, syncState);
          return jsonResponse(200, { ok: true, status: "completed" });
        }
      }

      const batchStart = Date.now();
      const despachoNameToOffice = await loadDespachoNameMap(supabase);
      const { vendorToUser, vendorToOficina } = await loadVendorMaps(supabase);

      let pagesThisBatch = 0;

      // Safety check: too many dropped pages
      if (syncState.droppedPages.length > syncState.totalPages * 0.6 && syncState.totalPages > 10) {
        console.log(`[BULK-SYNC] Too many dropped pages (${syncState.droppedPages.length}/${syncState.totalPages}). Marking as partial.`);
        syncState.currentPage = syncState.totalPages + 1;
        syncState.failedPages = [];
        await markComplete(supabase, jobId, syncState);
        return jsonResponse(200, { ok: true, status: "completed" });
      }

      // Retry mode
      if (syncState.currentPage === -1) {
        const pagesToRetry = [...syncState.failedPages];
        syncState.failedPages = [];
        let retryIdx = 0;

        for (const page of pagesToRetry) {
          const elapsed = (Date.now() - batchStart) / 1000;
          if (elapsed >= MAX_SECONDS) {
            syncState.failedPages.push(...pagesToRetry.slice(retryIdx));
            break;
          }

          const pageKey = String(page);
          const attempts = (syncState.retryAttempts[pageKey] || 0) + 1;
          syncState.retryAttempts[pageKey] = attempts;

          if (attempts > MAX_RETRIES_PER_PAGE) {
            console.log(`[BULK-SYNC] DROPPING page ${page} after ${MAX_RETRIES_PER_PAGE} failed attempts.`);
            syncState.droppedPages.push(page);
            retryIdx++;
            pagesThisBatch++;
            continue;
          }

          if (retryIdx > 0) {
            await sleep(RETRY_DELAY_MS);
          }

          console.log(`[BULK-SYNC] RETRY: page ${page} attempt ${attempts}/${MAX_RETRIES_PER_PAGE}...`);
          try {
            const pageResult = await fetchSoapPage(soapClient, effectiveKeyCode, page, ITEMS_PER_PAGE, syncState.incrementalSince);

            if (pageResult.records.length > 0) {
              syncState.totalFetched += pageResult.records.length;
              syncState.retriedPages++;
              delete syncState.retryAttempts[pageKey];
              const documents = pageResult.records
                .map((raw) => mapDocument(raw, effectiveKeyCode, despachoNameToOffice, vendorToUser, vendorToOficina))
                .filter((d) => d !== null);
              const result = await upsertDocuments(supabase, documents);
              syncState.totalUpserted += result.upserted;
              console.log(`[BULK-SYNC] RETRY page ${page}: ${pageResult.records.length} fetched, ${result.upserted} upserted`);
            } else {
              console.log(`[BULK-SYNC] RETRY page ${page}: still empty (attempt ${attempts}).`);
              syncState.failedPages.push(page);
            }
          } catch (e: unknown) {
            console.error(`[BULK-SYNC] RETRY page ${page} error (attempt ${attempts}): ${(e as Error).message}`);
            syncState.failedPages.push(page);
          }
          retryIdx++;
          pagesThisBatch++;
        }

        if (syncState.failedPages.length === 0) {
          syncState.currentPage = syncState.totalPages + 1;
          if (!syncState.finalReason) syncState.finalReason = "completed_last_page_short";
          await markComplete(supabase, jobId, syncState);
          return jsonResponse(200, { ok: true, status: "completed" });
        }
      } else {
        // Normal sequential page processing
        // In probe mode totalPages=999999 (sentinel), so we loop until lastPageWasFull=false
        while (
          (syncState.probeMode ? syncState.lastPageWasFull !== false : syncState.currentPage <= syncState.totalPages) &&
          pagesThisBatch < PAGES_PER_BATCH
        ) {
          const elapsed = (Date.now() - batchStart) / 1000;
          if (elapsed >= MAX_SECONDS) break;

          // Check circuit breaker mid-batch
          if (pagesThisBatch > 0 && pagesThisBatch % 5 === 0) {
            const { data: midCbData } = await supabase.rpc('check_sicas_circuit_breaker');
            if (midCbData?.is_open) {
              console.log("[BULK-SYNC] Circuit breaker tripped mid-batch. Pausing.");
              break;
            }
          }

          const page = syncState.currentPage;

          if (pagesThisBatch > 0) {
            const consecutiveTimeouts = syncState.consecutiveTimeouts || 0;
            const adaptiveDelay = Math.min(
              BACKOFF_MAX_MS,
              BACKOFF_BASE_MS * Math.pow(BACKOFF_MULTIPLIER, consecutiveTimeouts)
            );
            if (consecutiveTimeouts > 0) {
              console.log(`[BULK-SYNC] Adaptive backoff: ${adaptiveDelay}ms (consecutiveTimeouts=${consecutiveTimeouts})`);
            }
            await sleep(adaptiveDelay);
          }

          try {
            const pageResult = await fetchSoapPage(soapClient, effectiveKeyCode, page, ITEMS_PER_PAGE, syncState.incrementalSince);

            if (pageResult.records.length === 0) {
              console.log(`[BULK-SYNC] Page ${page} returned 0 records.`);
              syncState.emptyPages++;

              const retryElapsed = (Date.now() - batchStart) / 1000;
              if (retryElapsed < MAX_SECONDS - 8) {
                await sleep(RETRY_DELAY_MS);
                try {
                  const retryResult = await fetchSoapPage(soapClient, effectiveKeyCode, page, ITEMS_PER_PAGE, syncState.incrementalSince);
                  if (retryResult.records.length > 0) {
                    syncState.totalFetched += retryResult.records.length;
                    syncState.retriedPages++;
                    const documents = retryResult.records
                      .map((raw) => mapDocument(raw, effectiveKeyCode, despachoNameToOffice, vendorToUser, vendorToOficina))
                      .filter((d) => d !== null);
                    const result = await upsertDocuments(supabase, documents);
                    syncState.totalUpserted += result.upserted;
                    console.log(`[BULK-SYNC] Page ${page} RETRY success: ${retryResult.records.length} fetched`);
                  } else {
                    syncState.failedPages.push(page);
                  }
                } catch (retryErr: unknown) {
                  console.error(`[BULK-SYNC] Page ${page} retry error: ${(retryErr as Error).message}`);
                  syncState.failedPages.push(page);
                }
              } else {
                syncState.failedPages.push(page);
              }

              syncState.currentPage++;
              pagesThisBatch++;
              continue;
            }

            // Update totalPages if server provides more info
            if (
              pageResult.totalPages > 0 &&
              pageResult.totalPages !== syncState.totalPages
            ) {
              console.log(
                `[BULK-SYNC] Updated totalPages: ${syncState.totalPages} -> ${pageResult.totalPages}`
              );
              syncState.totalPages = pageResult.totalPages;
              if (pageResult.totalRecords > 0) {
                syncState.totalRecordsInSicas = pageResult.totalRecords;
              }
            }

            syncState.totalFetched += pageResult.records.length;

            // Reset adaptive backoff counter on successful fetch
            syncState.consecutiveTimeouts = 0;

            // Track probe-mode pagination state
            syncState.lastPageWasFull = pageResult.hasMore;

            const documents = pageResult.records
              .map((raw) =>
                mapDocument(raw, effectiveKeyCode, despachoNameToOffice, vendorToUser, vendorToOficina)
              )
              .filter((d) => d !== null);

            const result = await upsertDocuments(supabase, documents);
            syncState.totalUpserted += result.upserted;
            syncState.totalInserted = (syncState.totalInserted || 0) + result.inserted;
            syncState.totalUpdated = (syncState.totalUpdated || 0) + result.updated;
            syncState.totalErrors += result.errors;

            // Log every page for audit trail
            appendPageLog(syncState, {
              page,
              itemsPerPage: ITEMS_PER_PAGE,
              recordsReceived: pageResult.records.length,
              hasMore: pageResult.hasMore,
              durationMs: pageResult.durationMs,
              totalFetchedSoFar: syncState.totalFetched,
              inserted: result.inserted,
              updated: result.updated,
              errors: result.errors,
            });

            if (pagesThisBatch % 10 === 0 || !pageResult.hasMore) {
              console.log(
                `[BULK-SYNC] Page ${page}: ${pageResult.records.length}/${ITEMS_PER_PAGE} | hasMore=${pageResult.hasMore} | +${result.inserted}ins ~${result.updated}upd | total=${syncState.totalFetched} | ${pageResult.durationMs}ms`
              );
            }

            // If page wasn't full, we've reached the end of SICAS data
            if (!pageResult.hasMore) {
              console.log(`[BULK-SYNC] END OF DATA: page ${page} returned ${pageResult.records.length}/${ITEMS_PER_PAGE} (short page). totalFetched=${syncState.totalFetched}`);
              syncState.finalReason = "completed_last_page_short";
              // Update totalRecordsInSicas with the real count now that we know it
              syncState.totalRecordsInSicas = pageResult.totalRecords;
              syncState.totalPages = page;
              syncState.currentPage = page + 1;
              pagesThisBatch++;
              break;
            }
          } catch (e: unknown) {
            const errMsg = (e as Error).message || "";
            const pageErrorMs = Date.now() - batchStart;
            console.error(`[BULK-SYNC] Page ${page} error: ${errMsg}`);
            syncState.totalErrors++;
            syncState.failedPages.push(page);

            // Increment adaptive backoff counter on timeout
            const isTimeout = errMsg.includes("timeout") || errMsg.includes("Timeout");
            if (isTimeout) {
              syncState.consecutiveTimeouts = (syncState.consecutiveTimeouts || 0) + 1;
              console.warn(`[BULK-SYNC] Timeout #${syncState.consecutiveTimeouts} on page ${page}. Next inter-page delay will be longer.`);
            }

            // Record error in circuit breaker
            await supabase.rpc("record_sicas_error", { p_is_timeout: isTimeout });

            // Log the failed call with actual elapsed time
            await supabase.from("sicas_api_call_logs").insert({
              process_type: "sync",
              module: "documents",
              method: "ProcesarWS",
              key_code: effectiveKeyCode,
              response_success: false,
              response_time_ms: pageErrorMs,
              retry_count: 0,
              was_cached: false,
              was_rate_limited: false,
              was_blocked: false,
              error_message: errMsg,
              error_code: isTimeout ? "TIMEOUT" : "SOAP_ERROR",
            });
          }

          syncState.currentPage++;
          pagesThisBatch++;
        }
      }

      const probeFinished = syncState.probeMode && syncState.lastPageWasFull === false;
      const isComplete = (probeFinished || syncState.currentPage > syncState.totalPages || syncState.currentPage === -1) && syncState.failedPages.length === 0;

      if (isComplete && !syncState.finalReason) {
        syncState.finalReason = probeFinished ? "completed_last_page_short" : "completed_last_page_short";
      }

      const { count: uniqueCount } = await supabase
        .from("sicas_documents")
        .select("*", { count: "exact", head: true });

      let percent: number;
      if (isComplete) {
        percent = 100;
      } else if (syncState.currentPage === -1) {
        const totalFailedOriginal = syncState.failedPages.length + syncState.droppedPages.length + syncState.retriedPages;
        const processed = syncState.droppedPages.length + syncState.retriedPages;
        percent = Math.min(99, Math.round(90 + (processed / Math.max(1, totalFailedOriginal)) * 10));
      } else if (syncState.probeMode) {
        // Probe mode: logarithmic scale since total is unknown
        // 10k=30%, 50k=60%, 100k=75%, 200k=89%
        const fetched = syncState.totalFetched;
        if (fetched === 0) percent = 5;
        else percent = Math.min(89, Math.round(Math.log10(fetched + 1) / Math.log10(300000) * 90));
      } else if (syncState.totalPages > 0) {
        percent = Math.min(89, Math.round((Math.max(0, syncState.currentPage - 1) / syncState.totalPages) * 90));
      } else {
        percent = 0;
      }

      // Sanitize sentinel values for DB storage
      const dbTotalPages = syncState.totalPages < 999999 ? syncState.totalPages : (syncState.pagesProcessed || 0);
      const dbTotalInSicas = syncState.totalRecordsInSicas < 999999 ? syncState.totalRecordsInSicas : syncState.totalFetched;
      const dbCurrentPage = syncState.currentPage === -1 ? dbTotalPages : Math.max(0, syncState.currentPage - 1);

      const { data: updateResult } = await supabase
        .from("sicas_sync_jobs")
        .update({
          status: isComplete ? "completed" : "running",
          total_synced: uniqueCount || 0,
          total_in_sicas: dbTotalInSicas,
          total_errors: syncState.totalErrors,
          current_page: dbCurrentPage,
          total_pages: dbTotalPages,
          percent,
          error_message: JSON.stringify(syncState),
          updated_at: new Date().toISOString(),
          ...(isComplete ? { finished_at: new Date().toISOString() } : {}),
        })
        .eq("id", jobId)
        .eq("status", "running")
        .select("id");

      const wasCancelled = !updateResult || updateResult.length === 0;

      if (isComplete) {
        console.log(
          `[BULK-SYNC] Batch COMPLETE: finalReason=${syncState.finalReason} | page=${dbCurrentPage} | ` +
          `fetched=${syncState.totalFetched} | +${syncState.totalInserted || 0}ins ~${syncState.totalUpdated || 0}upd | ` +
          `errors=${syncState.totalErrors} | docs_in_db=${uniqueCount} | ${percent}%`
        );
      } else {
        console.log(
          `[BULK-SYNC] Batch: page=${dbCurrentPage} | fetched=${syncState.totalFetched} | ` +
          `+${syncState.totalInserted || 0}ins ~${syncState.totalUpdated || 0}upd | ` +
          `docs_in_db=${uniqueCount} | ${percent}% | retry=${syncState.failedPages.length} | dropped=${syncState.droppedPages.length}` +
          (wasCancelled ? " | CANCELLED" : "")
        );
      }

      if (!isComplete && !wasCancelled) {
        EdgeRuntime.waitUntil(
          sleep(2000).then(() => triggerSelfContinuation(jobId))
        );
      } else if (wasCancelled) {
        console.log(`[BULK-SYNC] Job ${jobId} was cancelled externally, stopping.`);
      }

      return jsonResponse(200, {
        ok: true,
        jobId,
        status: isComplete ? "completed" : "running",
        transport: "soap",
        progress: {
          percent,
          currentPage: dbCurrentPage,
          totalPages: dbTotalPages,
          totalRecordsInSicas: dbTotalInSicas,
          uniqueDocs: uniqueCount,
          totalFetched: syncState.totalFetched,
          totalInserted: syncState.totalInserted || 0,
          totalUpdated: syncState.totalUpdated || 0,
          totalErrors: syncState.totalErrors,
          emptyPages: syncState.emptyPages,
          retriedPages: syncState.retriedPages,
          failedPagesRemaining: syncState.failedPages.length,
          droppedPages: syncState.droppedPages.length,
        },
      });
    }

    // ── ACTION: diagnostic ──────────────────────────────────────────────
    if (action === "diagnostic") {
      const testItems = Math.min(body.items || 3, 5);
      const codesToTest = body.testAll !== false ? reportCodesToTry : [body.keyCode || keyCode];

      console.log(`[BULK-SYNC] DIAGNOSTIC: Testing ${codesToTest.length} keyCodes with ${testItems} items, multiple variants...`);
      console.log(`[BULK-SYNC] DIAGNOSTIC CREDS: wsUsername=${maskSecret(wsUsername)}, sicasUser=${maskSecret(sicasUser)}, codeAuth=${(Deno.env.get("SICAS_CODE_AUTH") || sicasConfig?.code_auth || "").length > 0 ? "present" : "empty"}, endpoint=${soapEndpoint}`);

      interface DiagVariant {
        variant: string;
        description: string;
        conditionsAdd: string;
        typeFormat: "XML" | "JSON";
        records: number;
        totalRecords: number;
        responseLength: number;
        durationMs: number;
        parseStatus: "parsed" | "no_data" | "parse_failed" | "soap_error";
        error?: string;
        sampleFields?: string[];
        responsePreview?: string;
        responseTxt?: string;
        responseNbr?: string;
      }

      interface DiagResult {
        code: string;
        variants: DiagVariant[];
        bestVariant: string | null;
        hasData: boolean;
      }

      const results: DiagResult[] = [];

      // Build date range for last 365 days
      const now = new Date();
      const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
      const formatDDMMYYYY = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
      const dateFrom = `${formatDDMMYYYY(oneYearAgo)} 00:00`;
      const dateTo = `${formatDDMMYYYY(now)} 23:59:59`;
      const dateFromText = formatDDMMYYYY(oneYearAgo);
      const dateToText = formatDDMMYYYY(now);

      // ConditionsAdd for FCaptura range
      const condFCaptura = `Desde|Hasta|Captura;3;1;${dateFrom}|${dateTo};${dateFromText}|${dateToText};0;-1;DatDocumentos.FCaptura`;
      // ConditionsAdd for FDesde range
      const condFDesde = `Desde|Hasta|Desde;3;1;${dateFrom}|${dateTo};${dateFromText}|${dateToText};0;-1;DatDocumentos.FDesde`;
      // ConditionsAdd for FEmision range
      const condFEmision = `Desde|Hasta|Emision;3;1;${dateFrom}|${dateTo};${dateFromText}|${dateToText};0;-1;DatDocumentos.FEmision`;

      // Determine CredentialsUserSICAS for diagnostic
      const diagSicasUser = sicasUser || sicasConfig?.sicas_usuario || "";
      const diagSicasUserPassword = sicasUserPassword || sicasConfig?.sicas_password || "";
      const codeAuth = Deno.env.get("SICAS_CODE_AUTH") || sicasConfig?.code_auth || "";

      for (const code of codesToTest) {
        const variants: DiagVariant[] = [];

        // Define test variants for this keycode
        const testVariants: { variant: string; description: string; conditionsAdd: string; typeFormat: "XML" | "JSON" }[] = [
          { variant: "A_no_conditions_xml", description: "Sin ConditionsAdd (XML)", conditionsAdd: "", typeFormat: "XML" },
          { variant: "B_fcaptura_xml", description: "FCaptura 365 dias (XML)", conditionsAdd: condFCaptura, typeFormat: "XML" },
          { variant: "C_fdesde_xml", description: "FDesde 365 dias (XML)", conditionsAdd: condFDesde, typeFormat: "XML" },
          { variant: "D_no_conditions_json", description: "Sin ConditionsAdd (JSON)", conditionsAdd: "", typeFormat: "JSON" },
          { variant: "E_codeauth_xml", description: "CodeAuth como CredUserSICAS (XML)", conditionsAdd: "", typeFormat: "XML" },
          { variant: "F_no_credsicas_xml", description: "Sin CredentialsUserSICAS (XML)", conditionsAdd: "", typeFormat: "XML" },
        ];

        for (const tv of testVariants) {
          const startMs = Date.now();
          try {
            // Build SOAP envelope manually for full control
            const encodedWsPassword = wsPassword.replace(/ /g, "%20");
            const encodedSicasUserPassword = diagSicasUserPassword.replace(/ /g, "%20");

            // Build CredentialsUserSICAS based on variant
            let credentialsUserSicasXml = "";
            if (tv.variant === "F_no_credsicas_xml") {
              // Intentionally omit CredentialsUserSICAS
            } else if (tv.variant === "E_codeauth_xml" && codeAuth) {
              credentialsUserSicasXml = `<tem:CredentialsUserSICAS><tem:UserName>${codeAuth}</tem:UserName><tem:Password>${encodedSicasUserPassword}</tem:Password></tem:CredentialsUserSICAS>`;
            } else if (diagSicasUser) {
              credentialsUserSicasXml = `<tem:CredentialsUserSICAS><tem:UserName>${diagSicasUser}</tem:UserName><tem:Password>${encodedSicasUserPassword}</tem:Password></tem:CredentialsUserSICAS>`;
            }
            const condXml = tv.conditionsAdd ? `<tem:ConditionsAdd>${tv.conditionsAdd}</tem:ConditionsAdd>` : "";

            const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/">
  <soapenv:Header/>
  <soapenv:Body>
    <tem:ProcesarWS>
      <tem:oDataWS>
        <tem:Credentials>
          <tem:UserName>${wsUsername}</tem:UserName>
          <tem:Password>${encodedWsPassword}</tem:Password>
        </tem:Credentials>
        ${credentialsUserSicasXml}
        <tem:TypeFormat>${tv.typeFormat}</tem:TypeFormat>
        <tem:KeyProcess>REPORT</tem:KeyProcess>
        <tem:KeyCode>${code}</tem:KeyCode>
        <tem:Page>1</tem:Page>
        <tem:ItemForPage>${testItems}</tem:ItemForPage>
        ${condXml}
      </tem:oDataWS>
    </tem:ProcesarWS>
  </soapenv:Body>
</soapenv:Envelope>`;

            const response = await fetch(soapEndpoint, {
              method: "POST",
              headers: {
                "Content-Type": "text/xml; charset=utf-8",
                "SOAPAction": "http://tempuri.org/ProcesarWS",
              },
              body: soapBody,
            });

            const durationMs = Date.now() - startMs;

            if (!response.ok) {
              variants.push({
                ...tv,
                records: 0,
                totalRecords: 0,
                responseLength: 0,
                durationMs,
                parseStatus: "soap_error",
                error: `HTTP ${response.status} ${response.statusText}`,
              });
              continue;
            }

            const responseText = await response.text();
            const responseLength = responseText.length;

            // Decode XML entities
            const decoded = responseText
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&amp;/g, "&")
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'");

            // Extract RESPONSENBR and RESPONSETXT
            const responseTxt = decoded.match(/<RESPONSETXT>([\s\S]*?)<\/RESPONSETXT>/i)?.[1]?.trim() || "";
            const responseNbr = decoded.match(/<RESPONSENBR>([\s\S]*?)<\/RESPONSENBR>/i)?.[1]?.trim() || "";
            const message = decoded.match(/<MESSAGE>([\s\S]*?)<\/MESSAGE>/i)?.[1]?.trim() || "";

            // Check for errors in MESSAGE
            const hasError = message && /error|denied|denegad|variable de objeto|no se puede|failed|no encontrado|not found|no existe|no habilitado/i.test(message);

            if (hasError) {
              variants.push({
                ...tv,
                records: 0,
                totalRecords: 0,
                responseLength,
                durationMs,
                parseStatus: "soap_error",
                error: message,
                responseTxt,
                responseNbr,
                responsePreview: decoded.substring(0, 300),
              });
              continue;
            }

            // Try to detect rows using multiple patterns
            let rowsDetected = 0;
            let sampleFields: string[] = [];

            // Pattern 1: DATAINFO/RECORD
            const recordMatches = decoded.match(/<RECORD>/gi);
            if (recordMatches) rowsDetected = recordMatches.length;

            // Pattern 2: NewDataSet/Table
            if (rowsDetected === 0) {
              const tableMatches = decoded.match(/<Table[^>]*>/gi);
              if (tableMatches) rowsDetected = tableMatches.length;
            }

            // Pattern 3: DatDocumentos
            if (rowsDetected === 0) {
              const datDocMatches = decoded.match(/<DatDocumentos[^>]*>/gi);
              if (datDocMatches) rowsDetected = datDocMatches.length;
            }

            // Pattern 4: Any repeated element with document fields
            if (rowsDetected === 0) {
              const docFieldPatterns = ["IDDocto", "Documento", "Poliza", "IDCli", "IDVend", "FDesde", "PrimaNeta", "NombreCompleto"];
              for (const field of docFieldPatterns) {
                const fieldMatches = decoded.match(new RegExp(`<${field}>`, "gi"));
                if (fieldMatches && fieldMatches.length > 0) {
                  rowsDetected = fieldMatches.length;
                  break;
                }
              }
            }

            // Extract sample fields from first record
            if (rowsDetected > 0) {
              const firstRecordMatch = decoded.match(/<RECORD>([\s\S]*?)<\/RECORD>/i)
                || decoded.match(/<Table[^>]*>([\s\S]*?)<\/Table>/i)
                || decoded.match(/<DatDocumentos[^>]*>([\s\S]*?)<\/DatDocumentos>/i);
              if (firstRecordMatch) {
                const fieldTagMatches = firstRecordMatch[1].matchAll(/<([A-Za-z_][A-Za-z0-9_]*)>[^<]*<\/\1>/g);
                sampleFields = [...fieldTagMatches].map(m => m[1]).slice(0, 20);
              }
            }

            // Determine parse status
            let parseStatus: DiagVariant["parseStatus"] = "no_data";
            if (rowsDetected > 0) {
              parseStatus = "parsed";
            } else if (responseLength > 500 && responseTxt.toUpperCase() === "SUCESS") {
              parseStatus = "parse_failed";
            }

            variants.push({
              ...tv,
              records: rowsDetected,
              totalRecords: rowsDetected,
              responseLength,
              durationMs,
              parseStatus,
              sampleFields: sampleFields.length > 0 ? sampleFields : undefined,
              responseTxt,
              responseNbr,
              responsePreview: decoded.substring(0, 300),
              error: parseStatus === "parse_failed" ? "Respuesta recibida pero no parseada como documentos" : undefined,
            });
          } catch (e: unknown) {
            const durationMs = Date.now() - startMs;
            variants.push({
              ...tv,
              records: 0,
              totalRecords: 0,
              responseLength: 0,
              durationMs,
              parseStatus: "soap_error",
              error: (e as Error).message || "Unknown error",
            });
          }

          // Small delay between variants to not overwhelm SICAS
          await sleep(800);
        }

        const bestVariant = variants.find(v => v.parseStatus === "parsed");
        results.push({
          code,
          variants,
          bestVariant: bestVariant?.variant || null,
          hasData: variants.some(v => v.parseStatus === "parsed"),
        });

        // Delay between keycodes
        await sleep(1000);
      }

      // Determine recommendation
      const validResult = results.find(r => r.hasData);
      const recommendedKeyCode = validResult?.code || null;
      const recommendedVariant = validResult?.bestVariant || null;
      const recommendedFormat = validResult?.variants.find(v => v.variant === validResult.bestVariant)?.typeFormat || null;

      // Log diagnostic run in sync_jobs for history
      await supabase.from("sicas_sync_jobs").insert({
        mode: "diagnostic",
        status: results.some(r => r.hasData) ? "completed" : "empty",
        triggered_by: body.triggeredBy || null,
        keycode: `DIAGNOSTIC_${codesToTest.length}_CODES`,
        started_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
        total_pages: 0,
        current_page: 0,
        total_synced: 0,
        total_in_sicas: results.reduce((sum, r) => r.variants.reduce((s, v) => s + v.totalRecords, 0) + sum, 0),
        total_errors: results.filter(r => !r.hasData).length,
        percent: 100,
        error_message: JSON.stringify({ diagnostic: true, codesToTest, recommendedKeyCode, recommendedVariant }),
      });

      // Update config with recommendation if found - also re-enable sync automatically
      if (recommendedKeyCode && sicasConfig?.id) {
        await supabase.from("sicas_config").update({
          last_successful_report: recommendedKeyCode,
          current_report_code: recommendedKeyCode,
          local_first_mode: false,
          auto_sync_enabled: true,
          report_test_history: {
            ...(sicasConfig?.report_test_history || {}),
            last_diagnostic_at: new Date().toISOString(),
            recommended_code: recommendedKeyCode,
            recommended_variant: recommendedVariant,
            recommended_format: recommendedFormat,
            all_results_summary: results.map(r => ({
              code: r.code,
              hasData: r.hasData,
              bestVariant: r.bestVariant,
              variantCount: r.variants.length,
            })),
          },
          updated_at: new Date().toISOString(),
        }).eq("id", sicasConfig.id);
        console.log(`[BULK-SYNC] DIAGNOSTIC: Validated ${recommendedKeyCode} (${recommendedVariant}). Auto-enabled sync, disabled local_first_mode.`);
      }

      return jsonResponse(200, {
        ok: true,
        status: "diagnostic_complete",
        results,
        recommendedKeyCode,
        recommendedVariant,
        recommendedFormat,
      });
    }

    // ── ACTION: status ─────────────────────────────────────────────────
    if (action === "status") {
      const jobId = body.jobId;
      let query = supabase.from("sicas_sync_jobs").select("*");

      if (jobId) {
        query = query.eq("id", jobId);
      } else {
        query = query.order("created_at", { ascending: false }).limit(1);
      }

      const { data: latestJob } = await query.maybeSingle();

      if (!latestJob) {
        return jsonResponse(200, { ok: true, status: "none" });
      }

      const { count: uniqueCount } = await supabase
        .from("sicas_documents")
        .select("*", { count: "exact", head: true });

      let syncState: Partial<SyncState> = {};
      try {
        syncState = JSON.parse(latestJob.error_message || "{}");
      } catch {
        /* ignore */
      }

      return jsonResponse(200, {
        ok: true,
        jobId: latestJob.id,
        status: latestJob.status,
        progress: {
          percent: latestJob.percent,
          currentPage: latestJob.current_page,
          totalPages: latestJob.total_pages,
          totalSynced: latestJob.total_synced,
          totalInSicas: latestJob.total_in_sicas,
          uniqueDocs: uniqueCount,
          totalFetched: syncState.totalFetched || 0,
          totalErrors: latestJob.total_errors,
        },
        startedAt: latestJob.started_at,
        finishedAt: latestJob.finished_at,
      });
    }

    // ── ACTION: cancel ──────────────────────────────────────────────────
    if (action === "cancel" && body.jobId) {
      const jobId = body.jobId as string;
      await supabase
        .from("sicas_sync_jobs")
        .update({
          status: "cancelled",
          finished_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .in("status", ["queued", "running"]);

      return jsonResponse(200, { ok: true, status: "cancelled" });
    }

    return jsonResponse(400, {
      ok: false,
      error: `Unknown action: ${action}`,
    });
  } catch (error) {
    console.error(`[BULK-SYNC] FATAL: ${(error as Error).message}`);
    return jsonResponse(500, { ok: false, error: (error as Error).message });
  }
});


async function markComplete(
  supabase: ReturnType<typeof createClient>,
  jobId: string,
  syncState: SyncState
) {
  const { count: docsAfter } = await supabase
    .from("sicas_documents")
    .select("*", { count: "exact", head: true });

  const finalReason: FinalReason = syncState.finalReason || "unknown";
  const docsNet = (docsAfter || 0) - (syncState.docsBeforeSync || 0);

  console.log(
    `[BULK-SYNC] COMPLETE: finalReason=${finalReason} | pages=${syncState.pagesProcessed || syncState.totalPages} | ` +
    `fetched=${syncState.totalFetched} | inserted=${syncState.totalInserted || 0} | updated=${syncState.totalUpdated || 0} | ` +
    `errors=${syncState.totalErrors} | docsBefore=${syncState.docsBeforeSync || 0} | docsAfter=${docsAfter || 0} | net=${docsNet}`
  );

  await supabase
    .from("sicas_sync_jobs")
    .update({
      status: "completed",
      percent: 100,
      total_synced: docsAfter || 0,
      total_in_sicas: syncState.totalRecordsInSicas < 999999 ? syncState.totalRecordsInSicas : syncState.totalFetched,
      current_page: syncState.totalPages < 999999 ? syncState.totalPages : (syncState.pagesProcessed || 0),
      total_pages: syncState.totalPages < 999999 ? syncState.totalPages : (syncState.pagesProcessed || 0),
      error_message: JSON.stringify({ ...syncState, finalReason }),
      finished_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  // Run post-sync mapping: assign usuario_id from vendor mappings and update vendor stats
  EdgeRuntime.waitUntil(
    (async () => {
      try {
        const { data, error } = await supabase.rpc("run_post_sync_mapping", { p_job_id: jobId });
        if (error) {
          console.error("[BULK-SYNC] Post-sync mapping error:", error.message);
        } else {
          const r = data as any;
          console.log(`[BULK-SYNC] Post-sync mapping: ${r?.docs_mapped ?? 0} docs assigned, ${r?.vendors_updated ?? 0} vendors updated`);
        }
      } catch (e) {
        console.error("[BULK-SYNC] Post-sync mapping exception:", (e as Error).message);
      }
    })()
  );
}

// ===== Helper functions =====

async function loadDespachoNameMap(
  supabase: ReturnType<typeof createClient>
): Promise<Map<string, { oficina_id: string; desp_id: string }>> {
  const map = new Map<string, { oficina_id: string; desp_id: string }>();
  const { data: catalogs } = await supabase
    .from("sicas_catalogos")
    .select("id_sicas, nombre")
    .eq("catalog_type_id", 11);
  if (!catalogs || catalogs.length === 0) return map;
  const { data: mappings } = await supabase
    .from("sicas_mapeo_despacho_oficina")
    .select("id_sicas_despacho, movi_oficina_id");
  if (!mappings) return map;
  const despIdToOficina = new Map<string, string>();
  for (const m of mappings)
    despIdToOficina.set(String(m.id_sicas_despacho), m.movi_oficina_id);
  for (const cat of catalogs) {
    const oficinaId = despIdToOficina.get(String(cat.id_sicas));
    if (oficinaId) {
      map.set(String(cat.nombre).toUpperCase().trim(), {
        oficina_id: oficinaId,
        desp_id: String(cat.id_sicas),
      });
    }
  }
  return map;
}

async function loadVendorMaps(
  supabase: ReturnType<typeof createClient>
): Promise<{
  vendorToUser: Map<string, string>;
  vendorToOficina: Map<string, string>;
}> {
  const vendorToUser = new Map<string, string>();
  const vendorToOficina = new Map<string, string>();
  const [vendorMappingsR, usuariosWithSicasR] = await Promise.all([
    supabase
      .from("sicas_mapeo_vendedor_usuario")
      .select("id_sicas_vendedor, movi_user_id"),
    supabase
      .from("usuarios")
      .select("id, id_sicas, oficina_id")
      .not("id_sicas", "is", null),
  ]);
  for (const m of vendorMappingsR.data || [])
    vendorToUser.set(String(m.id_sicas_vendedor), m.movi_user_id);
  for (const u of usuariosWithSicasR.data || []) {
    if (u.id_sicas && String(u.id_sicas).trim()) {
      const idSicas = String(u.id_sicas).trim();
      if (!vendorToUser.has(idSicas)) vendorToUser.set(idSicas, u.id);
      if (u.oficina_id) vendorToOficina.set(idSicas, u.oficina_id);
    }
  }
  const userIds = [...new Set(vendorToUser.values())];
  if (userIds.length > 0) {
    const { data: usuarios } = await supabase
      .from("usuarios")
      .select("id, oficina_id")
      .in("id", userIds);
    for (const u of usuarios || []) {
      if (u.oficina_id) {
        for (const [vendId, userId] of vendorToUser.entries()) {
          if (userId === u.id && !vendorToOficina.has(vendId))
            vendorToOficina.set(vendId, u.oficina_id);
        }
      }
    }
  }
  return { vendorToUser, vendorToOficina };
}

function mapDocument(
  raw: Record<string, unknown>,
  keycode: string,
  despachoNameToOffice: Map<string, { oficina_id: string; desp_id: string }>,
  vendorToUser: Map<string, string>,
  vendorToOficina: Map<string, string>
): Record<string, unknown> | null {
  const get = (keys: string[]): string => {
    for (const k of keys) {
      const val = raw[k] ?? raw[k?.toLowerCase()] ?? raw[k?.toUpperCase()];
      if (val !== undefined && val !== null && String(val).trim())
        return String(val).trim();
    }
    return "";
  };
  const num = (keys: string[]): number => {
    const v = get(keys);
    if (!v) return 0;
    const n = Number.parseFloat(v.replace(/,/g, ""));
    return isNaN(n) ? 0 : n;
  };

  const idDocto = get(["IDDocto", "IdDocto", "Id_Docto", "iddocto"]);
  if (!idDocto) return null;

  const vendId = get(["IDVend", "VendId", "Vend_Id"]);
  const despNombre = get(["DespNombre", "Despacho"]);

  let oficina_id: string | null = null;
  let desp_id: string | null = null;
  let oficina_nombre: string | null = null;

  if (despNombre) {
    const match = despachoNameToOffice.get(despNombre.toUpperCase().trim());
    if (match) {
      oficina_id = match.oficina_id;
      desp_id = match.desp_id;
      oficina_nombre = despNombre;
    }
  }

  let usuario_id: string | null = null;
  if (vendId && vendorToUser.has(vendId)) {
    usuario_id = vendorToUser.get(vendId)!;
    if (!oficina_id && vendorToOficina.has(vendId))
      oficina_id = vendorToOficina.get(vendId)!;
  }

  const statusTxt = get(["Status_TXT", "Estatus_TXT"]);
  const statusRaw = get(["Status", "Estatus", "StatusDoc"]);
  const statusLetterMap: Record<string, string> = {
    V: "Vigente",
    C: "Cancelada",
    X: "Vencida",
    N: "No Vigente",
    P: "Pendiente",
  };
  const statusNumMap: Record<string, string> = {
    "1": "Vigente",
    "2": "Renovada",
    "3": "Cancelada",
    "4": "No Vigente",
    "5": "Pendiente",
  };
  const statusTexto =
    statusTxt ||
    statusLetterMap[statusRaw] ||
    statusNumMap[statusRaw] ||
    statusRaw ||
    "";

  const tipoDoc = get(["TipoDocto_TXT", "TipoDocto", "Tipo"]);
  const subtipoDoc = get(["SubTipoDocto_TXT", "SubTipoDocto"]);
  const tipoLower = tipoDoc.toLowerCase();
  const isPoliza =
    tipoLower.includes("poliza") ||
    tipoLower.includes("póliza") ||
    (!tipoLower.includes("fianza") && !tipoLower.includes("orden"));
  const isFianza = tipoLower.includes("fianza");

  const fHasta = get(["FHasta", "FechaHasta", "Vigencia_Hasta"]);
  const today = new Date();
  let isVigente = statusTexto.toLowerCase() === "vigente";
  let renewalDays: number | null = null;
  if (fHasta) {
    try {
      const hastaDate = new Date(fHasta);
      if (!isNaN(hastaDate.getTime())) {
        renewalDays = Math.ceil(
          (hastaDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
        );
        if (renewalDays < 0 && isVigente) isVigente = false;
      }
    } catch {
      /* ignore */
    }
  }

  return {
    id_docto: idDocto,
    vend_id: vendId || null,
    vend_nombre: get(["VendNombre", "Vendedor", "Vend_Nombre"]) || null,
    desp_id,
    desp_nombre: despNombre || null,
    usuario_id,
    oficina_id,
    oficina_nombre,
    ramo: get(["RamosNombre", "Ramo", "Ramo_TXT", "NombreRamo"]) || null,
    subramo: get(["SRamoNombre", "SubRamo", "SubRamo_TXT"]) || null,
    compania: get(["CiaNombre", "Aseguradora", "Compania"]) || null,
    aseguradora_nombre:
      get(["CiaAbreviacion", "CiaNombre", "Abreviacion"]) || null,
    poliza: get(["Documento", "NoDocumento", "No_Documento"]) || null,
    cliente:
      get(["NombreCompleto", "Nombre_Completo", "Cliente", "Contratante"]) ||
      null,
    fecha_captura: get(["FCaptura", "FechaCaptura"]) || null,
    fecha_emision: get(["FEmision", "FechaEmision"]) || null,
    vigencia_desde: get(["FDesde", "FechaDesde", "Vigencia_Desde"]) || null,
    vigencia_hasta: fHasta || null,
    importe: num(["Importe", "ImporteTotal"]),
    prima_neta: num(["PrimaNeta", "Prima_Neta", "ImporteNeto"]),
    prima_total: num(["PrimaTotal", "Prima_Total", "ImporteTotal"]),
    derechos: num(["DerechoPoliza", "Derecho"]),
    impuestos: num(["IVA", "Iva"]),
    recargos: num(["Recargos"]),
    moneda: get(["Moneda", "MonedaTXT"]) || "MXN",
    tipo_documento: tipoDoc || null,
    subtipo_documento: subtipoDoc || null,
    sicas_id_agente: get(["IDAgente", "AgenteId", "CAgente"]) || null,
    agente_nombre:
      get(["AgenteNombre", "Agente", "NombreAgente"]) || null,
    status_codigo: statusRaw || null,
    status_texto: statusTexto || null,
    status_cobro: get(["StatusCobro", "Status_Cobro", "EstatusCobro"]) || null,
    is_poliza: isPoliza,
    is_fianza: isFianza,
    is_vigente: isVigente,
    is_cancelada: statusTexto.toLowerCase() === "cancelada",
    is_renewable:
      isVigente &&
      renewalDays !== null &&
      renewalDays >= 0 &&
      renewalDays <= 90,
    renewal_days_remaining: renewalDays,
    source_keycode: keycode,
    raw_data: null,
    raw_hash: null,
    synced_at: new Date().toISOString(),
  };
}

async function upsertDocuments(
  supabase: ReturnType<typeof createClient>,
  documents: Record<string, unknown>[]
): Promise<{ upserted: number; inserted: number; updated: number; errors: number }> {
  const validDocs = documents.filter((d) => d !== null && d.id_docto);
  if (validDocs.length === 0) return { upserted: 0, inserted: 0, updated: 0, errors: 0 };

  // Check which id_docto already exist to calculate inserted vs updated
  const ids = validDocs.map((d) => d.id_docto as string);
  const { data: existing } = await supabase
    .from("sicas_documents")
    .select("id_docto")
    .in("id_docto", ids);
  const existingSet = new Set((existing || []).map((r: { id_docto: string }) => r.id_docto));

  let totalUpserted = 0;
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalErrors = 0;
  const batchSize = 100;

  for (let i = 0; i < validDocs.length; i += batchSize) {
    const batch = validDocs.slice(i, i + batchSize);
    const { error: upsertError } = await supabase
      .from("sicas_documents")
      .upsert(batch, { onConflict: "id_docto", ignoreDuplicates: false });
    if (upsertError) {
      console.error(`[BULK-SYNC] Upsert error: ${upsertError.message}`);
      totalErrors += batch.length;
    } else {
      for (const doc of batch) {
        if (existingSet.has(doc.id_docto as string)) totalUpdated++;
        else totalInserted++;
      }
      totalUpserted += batch.length;
    }
  }
  return { upserted: totalUpserted, inserted: totalInserted, updated: totalUpdated, errors: totalErrors };
}
