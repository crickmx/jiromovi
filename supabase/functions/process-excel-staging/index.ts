import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import * as XLSX from 'npm:xlsx@0.18.5';
import { getSupabaseSecretKey, getSupabasePublishableKey } from "../_shared/supabaseKeys.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function normalizeHeader(header: string): string {
  if (!header) return '';
  let normalized = header.toString().trim().toLowerCase();
  normalized = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  normalized = normalized.replace(/[\s\-_.]/g, '');
  return normalized;
}

function parseNumberMx(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return isNaN(value) ? null : value;

  let str = String(value).trim();
  if (str === '' || str === '-' || str === 'N/A' || str.toLowerCase() === 'na') return null;

  str = str.replace(/\$/g, '').replace(/\s/g, '').replace(/,/g, '');
  if (str.includes('%')) str = str.replace(/%/g, '');

  const num = parseFloat(str);
  return isNaN(num) ? null : num;
}

function parseDate(value: any): Date | null {
  if (!value) return null;

  if (typeof value === 'number') {
    const excelEpoch = new Date(1899, 11, 30);
    const date = new Date(excelEpoch.getTime() + value * 86400000);
    if (!isNaN(date.getTime())) return date;
  }

  const str = String(value).trim();
  if (!str) return null;

  const patterns = [
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
  ];

  for (const pattern of patterns) {
    const match = str.match(pattern);
    if (match) {
      if (pattern.source.startsWith('^(\\d{1,2})')) {
        const day = parseInt(match[1]);
        const month = parseInt(match[2]);
        const year = parseInt(match[3]);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          const date = new Date(year, month - 1, day);
          if (!isNaN(date.getTime())) return date;
        }
      } else {
        const year = parseInt(match[1]);
        const month = parseInt(match[2]);
        const day = parseInt(match[3]);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          const date = new Date(year, month - 1, day);
          if (!isNaN(date.getTime())) return date;
        }
      }
    }
  }

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No autorizado' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseServiceKey = getSupabaseSecretKey() ?? '';
    const supabaseAnon = getSupabasePublishableKey() ?? '';

    const supabaseUser = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'No autorizado' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: userData } = await supabaseUser
      .from('usuarios')
      .select('rol')
      .eq('id', user.id)
      .maybeSingle();

    if (userData?.rol !== 'Administrador') {
      return new Response(
        JSON.stringify({ error: 'Solo administradores pueden cargar comisiones' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const formData = await req.formData();
    const file = formData.get('file') as File;
    const fileName = formData.get('fileName') as string || file?.name || 'sin-nombre.xlsx';

    if (!file) {
      return new Response(
        JSON.stringify({ error: 'No se recibió archivo' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[process-excel-staging] Processing file:', fileName, 'Size:', file.size);

    const fileBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(fileBuffer, { type: 'array' });
    const sheetNames = workbook.SheetNames;

    if (sheetNames.length === 0) {
      return new Response(
        JSON.stringify({ error: 'El archivo Excel no contiene hojas' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let bestSheet: { name: string; rowCount: number } | null = null;

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: false });
      const rowCount = jsonData.length;

      if (!bestSheet || rowCount > bestSheet.rowCount) {
        bestSheet = { name: sheetName, rowCount };
      }
    }

    if (!bestSheet) {
      return new Response(
        JSON.stringify({ error: 'No se pudo determinar la hoja con datos' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const sheet = workbook.Sheets[bestSheet.name];
    const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: false, blankrows: false });

    if (jsonData.length === 0) {
      return new Response(
        JSON.stringify({ error: `La hoja "${bestSheet.name}" no contiene datos` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const firstRow = jsonData[0] as Record<string, any>;
    const headersOriginal = Object.keys(firstRow);
    const headersNormalizedMap: Record<string, string> = {};

    for (const header of headersOriginal) {
      const normalized = normalizeHeader(header);
      if (normalized) {
        headersNormalizedMap[normalized] = header;
      }
    }

    const detectedColumns: any = {};
    detectedColumns.vendNombre = headersNormalizedMap['vendnombre'];
    detectedColumns.documento = headersNormalizedMap['documento'] || headersNormalizedMap['poliza'];
    detectedColumns.ramo = headersNormalizedMap['ramo'];
    detectedColumns.importe = headersNormalizedMap['importe'];
    detectedColumns.porPart = headersNormalizedMap['porpart'];
    detectedColumns.fPago = headersNormalizedMap['fpago'];
    detectedColumns.aseguradora = headersNormalizedMap['aseguradora'] || headersNormalizedMap['ciaabreviacion'];

    if (!detectedColumns.vendNombre) {
      return new Response(
        JSON.stringify({
          error: 'No se encontró la columna VendNombre en el Excel. Este campo es obligatorio.',
          available_columns: headersOriginal
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const requiredColumns = ['documento', 'ramo', 'importe', 'porPart'];
    const missing = requiredColumns.filter(col => !detectedColumns[col]);
    if (missing.length > 0) {
      return new Response(
        JSON.stringify({
          error: `Faltan columnas obligatorias: ${missing.join(', ')}`,
          available_columns: headersOriginal
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: session, error: sessionError } = await supabase
      .from('commission_staging_sessions')
      .insert({
        file_name: fileName,
        sheet_name_used: bestSheet.name,
        total_rows_read: jsonData.length,
        headers_detected: {
          original: headersOriginal,
          detected: detectedColumns
        },
        status: 'processing',
        uploaded_by: user.id
      })
      .select()
      .single();

    if (sessionError || !session) {
      console.error('Error al crear sesión:', sessionError);
      return new Response(
        JSON.stringify({ error: 'Error al crear sesión de staging' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[process-excel-staging] Session created: ${session.id}`);

    const { data: usuarios } = await supabase
      .from('usuarios')
      .select('id, nombre_completo, nombre_completo_norm')
      .not('nombre_completo_norm', 'is', null);

    const usuariosMap = new Map<string, { id: string; nombre: string }>();
    if (usuarios) {
      usuarios.forEach(u => {
        if (u.nombre_completo_norm) {
          usuariosMap.set(u.nombre_completo_norm, { id: u.id, nombre: u.nombre_completo });
        }
      });
    }

    const { data: persistentMappings } = await supabase
      .from('vendor_mapping_persistent')
      .select('vendor_key, movi_user_id')
      .eq('is_active', true);

    const mappingsMap = new Map<string, string>();
    if (persistentMappings) {
      persistentMappings.forEach(m => {
        mappingsMap.set(m.vendor_key, m.movi_user_id);
      });
    }

    console.log(`[process-excel-staging] Loaded ${usuarios?.length || 0} users, ${mappingsMap.size} persistent mappings`);

    const vendorNamesRaw = jsonData
      .map((row: any) => row[detectedColumns.vendNombre]?.toString()?.trim() || '')
      .filter(name => name.length > 0);

    const uniqueVendorNames = Array.from(new Set(vendorNamesRaw));

    const normalizedNamesMap = new Map<string, string>();
    for (const rawName of uniqueVendorNames) {
      const { data: normalizedName } = await supabase.rpc('normalize_person_name', {
        name_input: rawName
      });
      if (normalizedName) {
        normalizedNamesMap.set(rawName, normalizedName);
      }
    }

    console.log(`[process-excel-staging] Normalized ${normalizedNamesMap.size} unique vendor names`);

    const itemsToInsert: any[] = [];

    for (let i = 0; i < jsonData.length; i++) {
      const row = jsonData[i] as Record<string, any>;

      const vendorNameRaw = row[detectedColumns.vendNombre]?.toString()?.trim() || '';
      const documentoValue = row[detectedColumns.documento]?.toString()?.trim() || '';
      const ramoValue = row[detectedColumns.ramo]?.toString()?.trim() || '';
      const importeValue = parseNumberMx(row[detectedColumns.importe]);
      const porPartValue = parseNumberMx(row[detectedColumns.porPart]);

      let status: 'valid' | 'warning' | 'discard' = 'valid';
      let discardReason: string | null = null;

      if (!documentoValue) {
        status = 'discard';
        discardReason = 'Documento vacío';
      } else if (!ramoValue) {
        status = 'discard';
        discardReason = 'Ramo vacío';
      } else if (importeValue === null) {
        status = 'discard';
        discardReason = 'Importe no numérico o vacío';
      } else if (porPartValue === null) {
        status = 'discard';
        discardReason = 'PorPart no numérico o vacío';
      } else if (!vendorNameRaw) {
        status = 'discard';
        discardReason = 'VendNombre vacío';
      }

      let fpagoValue: Date | null = null;
      if (detectedColumns.fPago && row[detectedColumns.fPago]) {
        fpagoValue = parseDate(row[detectedColumns.fPago]);
      }

      const aseguradoraValue = detectedColumns.aseguradora
        ? row[detectedColumns.aseguradora]?.toString()?.trim() || 'NO_ESPECIFICADA'
        : 'NO_ESPECIFICADA';

      const comisionCalculada = (importeValue !== null && porPartValue !== null)
        ? importeValue * (porPartValue / 100)
        : 0;

      let vendorNameNorm = '';
      let agentKey = '';
      let matchedUserId: string | null = null;
      let matchStatus = 'pending';
      let matchMethod = 'none';
      let matchConfidence = 0;

      if (vendorNameRaw && status !== 'discard') {
        vendorNameNorm = normalizedNamesMap.get(vendorNameRaw) || '';
        agentKey = vendorNameNorm ? `name:${vendorNameNorm}` : 'unknown';

        const persistentMatch = mappingsMap.get(agentKey);
        if (persistentMatch) {
          matchedUserId = persistentMatch;
          matchStatus = 'matched_manual';
          matchMethod = 'mapping_name';
          matchConfidence = 100;
        } else {
          const exactMatch = usuariosMap.get(vendorNameNorm);
          if (exactMatch) {
            matchedUserId = exactMatch.id;
            matchStatus = 'matched_auto';
            matchMethod = 'auto_exact';
            matchConfidence = 100;
          } else {
            matchStatus = 'pending';
            matchMethod = 'none';
            matchConfidence = 0;
          }
        }
      }

      if (status === 'valid') {
        const item = {
          staging_session_id: session.id,
          vendor_name_raw: vendorNameRaw || null,
          vendor_name_norm: vendorNameNorm || null,
          vendor_key: agentKey,
          poliza: documentoValue,
          ramo: ramoValue,
          aseguradora: aseguradoraValue,
          prima_neta: parseNumberMx(row[headersNormalizedMap['primaneta']]) || importeValue || 0,
          importe_base: importeValue || 0,
          porcentaje_base: porPartValue || 0,
          date_fpago: fpagoValue ? fpagoValue.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
          concepto: row[headersNormalizedMap['concepto']]?.toString()?.trim() || null,
          nombre_asegurado: row[headersNormalizedMap['nombrecompleto']]?.toString()?.trim()
                        || row[headersNormalizedMap['nombreasegurado']]?.toString()?.trim()
                        || row[headersNormalizedMap['asegurado']]?.toString()?.trim()
                        || null,
          movi_user_id: matchedUserId,
          match_method: matchMethod,
          pending_assignment: matchStatus === 'pending'
        };

        itemsToInsert.push(item);
      }
    }

    console.log(`[process-excel-staging] Inserting ${itemsToInsert.length} items...`);

    const CHUNK_SIZE = 500;
    for (let i = 0; i < itemsToInsert.length; i += CHUNK_SIZE) {
      const chunk = itemsToInsert.slice(i, i + CHUNK_SIZE);
      const { error: insertError } = await supabase
        .from('commission_items_staging')
        .insert(chunk);

      if (insertError) {
        console.error('Error inserting chunk:', insertError);
        await supabase
          .from('commission_staging_sessions')
          .update({ status: 'error', parse_errors: [{ message: insertError.message }] })
          .eq('id', session.id);

        return new Response(
          JSON.stringify({ error: 'Error al procesar documentos: ' + insertError.message }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Aplicar mapeos de vendedores automáticamente
    console.log('[process-excel-staging] Applying vendor mappings...');
    const { data: mappingResult, error: mappingError } = await supabase.rpc(
      'apply_vendor_mappings_to_staging_session',
      { p_session_id: session.id }
    );

    if (mappingError) {
      console.error('[process-excel-staging] Error applying vendor mappings:', mappingError);
      // No bloqueamos el proceso, solo registramos el error
    } else if (mappingResult && mappingResult.length > 0) {
      const result = mappingResult[0];
      console.log(`[process-excel-staging] Vendor mappings applied - Processed: ${result.total_processed}, Matched: ${result.matched}, Unmatched: ${result.still_unmatched}`);
    }

    // Obtener contadores finales después de aplicar mapeos
    const { data: finalCounts } = await supabase
      .from('commission_items_staging')
      .select('pending_assignment', { count: 'exact' })
      .eq('staging_session_id', session.id);

    const finalRecognizedCount = finalCounts?.filter(item => !item.pending_assignment).length || 0;
    const finalPendingCount = finalCounts?.filter(item => item.pending_assignment).length || 0;

    await supabase
      .from('commission_staging_sessions')
      .update({
        status: 'ready',
        total_items: itemsToInsert.length,
        recognized_count: finalRecognizedCount,
        pending_assignment_count: finalPendingCount,
        processed_at: new Date().toISOString()
      })
      .eq('id', session.id);

    console.log(`[process-excel-staging] Completed - Total: ${itemsToInsert.length}, Matched: ${finalRecognizedCount}, Pending: ${finalPendingCount}`);

    return new Response(
      JSON.stringify({
        success: true,
        session: {
          id: session.id,
          file_name: session.file_name,
          total_items: itemsToInsert.length,
          recognized_count: finalRecognizedCount,
          pending_assignment_count: finalPendingCount,
          status: 'ready'
        },
        message: 'Archivo procesado exitosamente'
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('[process-excel-staging] Error:', error);
    return new Response(
      JSON.stringify({ error: error.message || 'Error al procesar archivo' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});