import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx";
import { marcarSiNoSeExtrajo, datosUtilesExtraidos } from "./extraccionExitosa.ts";
import { getSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

const LECTOR_URL = "https://lector.movi.digital";
const MOVI_BETA_API_KEY = Deno.env.get("MOVI_BETA_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = getSupabaseSecretKey()!;
const STORAGE_BUCKET = "ticket-archivos";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function parseNum(v: string | null | undefined): number | null {
  if (!v) return null;
  const n = parseFloat(String(v).replace(/,/g, ""));
  return isNaN(n) ? null : n;
}

const MONTH_MAP: Record<string, string> = {
  ene: "01", feb: "02", mar: "03", abr: "04", may: "05", jun: "06",
  jul: "07", ago: "08", sep: "09", oct: "10", nov: "11", dic: "12",
  jan: "01", apr: "04", aug: "08", dec: "12",
};

function parseDate(v: string | null | undefined): string | null {
  if (!v || v === "No encontrada") return null;
  // dd/mm/yyyy or dd-mm-yyyy
  const m = v.match(/(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  // dd/Mon/yyyy (e.g. 27/Feb/2026)
  const m2 = v.match(/(\d{1,2})[\/\-]([A-Za-z]{3})[\/\-](\d{4})/);
  if (m2) {
    const mon = MONTH_MAP[m2[2].toLowerCase()];
    if (mon) return `${m2[3]}-${mon}-${m2[1].padStart(2, "0")}`;
  }
  return null;
}

function buildMessage(campos: Record<string, string>, aseguradora?: string, subRamo?: string, folio?: string): string {
  const lineas = [
    folio && `Trámite: ${folio}`,
    campos.documento && `Póliza: ${campos.documento}`,
    aseguradora && `Aseguradora: ${aseguradora}`,
    subRamo && `Sub ramo: ${subRamo}`,
    campos.nombre_cliente && `Cliente: ${campos.nombre_cliente}`,
    campos.rfc && `RFC: ${campos.rfc}`,
    campos.desde && `Vigencia: ${campos.desde} – ${campos.hasta || ""}`,
    campos.prima_total && `Prima Total: $${campos.prima_total}`,
    campos.placas && `Placas: ${campos.placas}`,
    campos.serie && `Serie: ${campos.serie}`,
  ].filter(Boolean);
  return lineas.join("\n");
}

const SICAS_HEADERS = [
  "Entidad", "Apellido Paterno", "Apellido Materno", "Nombre",
  "Razón Social", "R.F.C.", "Grupo", "Ejecutivo de Cuenta", "Despacho",
  "Tipo Documento", "Documento", "Agente", "Forma Pago", "Moneda",
  "Sub Ramo", "Vendedor", "Renovación", "Fecha Antigüedad", "Desde", "Hasta",
  "Estatus", "Prima Neta", "Descuento", "Recargos", "Derechos", "Sub Total",
  "IVA", "Prima Total", "Concepto", "Serie", "Descripción", "Modelo", "Motor", "Placas",
  "Nombre Archivo", "Observaciones",
];

function parseName(nombreCompleto: string | null, esMoral: boolean) {
  if (esMoral || !nombreCompleto) return { apellidoP: "", apellidoM: "", nombre: nombreCompleto ?? "" };
  const parts = nombreCompleto.trim().split(/\s+/);
  if (parts.length === 1) return { apellidoP: "", apellidoM: "", nombre: parts[0] };
  if (parts.length === 2) return { apellidoP: parts[1], apellidoM: "", nombre: parts[0] };
  // Format from PDF: NOMBRE(S) AP_PATERNO AP_MATERNO
  return { apellidoP: parts[parts.length - 2], apellidoM: parts[parts.length - 1], nombre: parts.slice(0, -2).join(" ") };
}

function buildSicasRow(d: Record<string, unknown>, despacho: string | null, nombreArchivo: string): unknown[] {
  const moral = d.entidad === 1;
  const { apellidoP, apellidoM, nombre } = parseName(d.nombre_completo as string | null, moral);
  return [
    d.entidad === 0 ? "Física" : d.entidad === 1 ? "Moral" : "",
    apellidoP, apellidoM, nombre,
    d.razon_social ?? "", d.rfc ?? "", "", d.ejecutivo_cuenta ?? "", despacho ?? "",
    d.tipo_documento ?? "Póliza", d.documento ?? "", d.agente_clave ?? "",
    d.forma_pago ?? "", d.moneda ?? "", d.sub_ramo ?? "", d.vendedor ?? "",
    d.renovacion ?? "", d.fecha_antiguedad ?? "", d.desde ?? "", d.hasta ?? "",
    "Vigente",
    d.prima_neta ?? "", d.descuento ?? "", d.recargos ?? "", d.derechos ?? "",
    d.sub_total ?? "", d.iva ?? "", d.prima_total ?? "",
    d.concepto ?? "", d.serie ?? "", d.descripcion_veh ?? "",
    d.modelo ?? "", d.motor ?? "", d.placas ?? "",
    nombreArchivo,
    d.observaciones ?? "",
  ];
}

type NotifConfig = {
  notificar_agente: boolean;
  notificar_grupos: string[];
  plantilla_agente: string | null;
  plantilla_equipo: string | null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Solo POST" }, 405);

  let ticket_id: string, archivo_id: string;
  try {
    const body = await req.json();
    ticket_id = body.ticket_id;
    archivo_id = body.archivo_id;
    if (!ticket_id || !archivo_id) throw new Error("ticket_id y archivo_id son requeridos");
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Body inválido" }, 400);
  }

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  // 1. Obtener ticket
  const { data: ticket, error: ticketErr } = await sb
    .from("tickets")
    .select("tipo_tramite, agente_id, folio, agente:usuarios!agente_id(nombre_sicas, nombre)")
    .eq("id", ticket_id)
    .single();
  if (!ticket) return json({ ok: false, error: `Ticket no encontrado: ${ticketErr?.message}` }, 404);
  const agente = ticket.agente as { nombre_sicas: string | null; nombre: string | null } | null;
  const agenteSicasNombre = agente?.nombre_sicas || agente?.nombre || null;

  // 1b. Obtener valor del campo "Oficina Jiro" para columna Despacho en SICAS
  const { data: respData } = await sb
    .from("tramite_respuestas")
    .select("valor_texto, campo:tramite_tipo_campos!campo_id(tipo)")
    .eq("tramite_id", ticket_id);
  const despacho = (respData ?? [])
    .find((r: any) => r.campo?.tipo === "oficina_jiro")
    ?.valor_texto ?? null;

  // 2. Verificar si hay config activa para este tipo de trámite
  const [{ data: tipoRow }, { data: catRow }] = await Promise.all([
    sb.from("ticket_tipos").select("id").eq("value", ticket.tipo_tramite).maybeSingle(),
    sb.from("maestro_adjunto_categorias").select("id").eq("nombre", "Póliza PDF").maybeSingle(),
  ]);

  let config: NotifConfig | null = null;
  if (tipoRow && catRow) {
    const { data: cfg } = await sb
      .from("poliza_pdf_extraccion_config")
      .select("notificar_agente, notificar_grupos, plantilla_agente, plantilla_equipo")
      .eq("ticket_tipo_id", tipoRow.id)
      .eq("categoria_id", catRow.id)
      .eq("activo", true)
      .maybeSingle();
    config = cfg;
  }

  // Sin config activa → no procesar
  if (!config) return json({ ok: true, estado: "no_configurado" });

  // 3. Marcar pendiente
  await sb.from("poliza_datos_extraidos").upsert(
    { ticket_id, archivo_id, estado: "pendiente" },
    { onConflict: "archivo_id" }
  );

  // Encolar para entrenamiento es lo último que se puede perder: si el PDF no se
  // pudo leer, el equipo del lector necesita verlo justamente por eso. Vive aquí
  // arriba —y no dentro del try— para que el `catch` final también pueda llamarlo:
  // cuando la función reventaba (PDF que no se pudo descargar, URL firmada que
  // falló, guardado que tronó) el archivo se marcaba en rojo y NO se encolaba.
  // Ese es el caso del trámite TKFA89F-A: salió "Error al extraer datos" y nunca
  // llegó al lector.
  let archivoUrl: string | null = null;
  const encolarParaEntrenamiento = async (aseguradora: string | null) => {
    if (!archivoUrl) return; // sin el archivo no hay nada que mandar
    // El bucket ticket-archivos es privado; se guarda el path para que lector
    // genere sus propias signed URLs.
    const archivoPath = archivoUrl.split("/storage/v1/object/public/ticket-archivos/")[1] ?? null;
    const { error: colaErr } = await sb.from("lector_cola_entrenamiento").upsert(
      { ticket_id, archivo_id, archivo_url: archivoUrl, archivo_path: archivoPath, aseguradora, estado: "pendiente" },
      { onConflict: "archivo_id", ignoreDuplicates: true }
    );
    if (colaErr) console.error("Error encolando a lector_cola_entrenamiento:", colaErr.message);
  };

  try {
    // 4. Obtener info del archivo
    const { data: archivo, error: archivoErr } = await sb
      .from("ticket_archivos")
      .select("url, nombre")
      .eq("id", archivo_id)
      .single();
    if (archivoErr || !archivo) throw new Error("Archivo no encontrado");
    archivoUrl = archivo.url;

    // 5. Extraer path del storage y generar signed URL
    const match = archivo.url.match(/ticket-archivos\/(.+)$/);
    if (!match) throw new Error("No se pudo extraer el path del archivo");
    const storagePath = decodeURIComponent(match[1]);

    const { data: signed, error: signedErr } = await sb.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(storagePath, 300);
    if (signedErr || !signed) throw new Error("No se pudo generar URL firmada del PDF");

    // 6. Descargar PDF
    const pdfResp = await fetch(signed.signedUrl);
    if (!pdfResp.ok) throw new Error(`Error descargando PDF: ${pdfResp.status}`);
    const pdfBytes = await pdfResp.arrayBuffer();

    // 7. Llamar al extractor Python en lector.movi.digital
    // Ruta síncrona autenticada por X-API-Key (server-to-server), NO /api/extraer
    // (esa exige sesión de usuario logueado en el lector) ni /api/integraciones/
    // movi_beta/cola (esa es async, para catalogación en background, nunca
    // regresa datos extraídos).
    const formData = new FormData();
    formData.append("file", new Blob([pdfBytes], { type: "application/pdf" }), archivo.nombre || "poliza.pdf");

    const extractResp = await fetch(`${LECTOR_URL}/api/integraciones/movi_beta/extraer`, {
      method: "POST",
      headers: { "X-API-Key": MOVI_BETA_API_KEY },
      body: formData,
    });

    let extracted: { aseguradora?: string; ramo?: string; sub_ramo?: string; estado?: string; campos?: Record<string, string> } = {};
    let extraccionError: string | null = null;
    if (!extractResp.ok) {
      extraccionError = `Extractor error ${extractResp.status}: ${await extractResp.text().catch(() => "")}`;
    } else {
      try { extracted = await extractResp.json(); } catch { extraccionError = "Respuesta del extractor no es JSON válido"; }
    }

    const campos = extracted.campos || {};
    const rfc = campos.rfc;
    const entidad = rfc ? (rfc.length <= 12 ? 1 : 0) : null;

    // El extractor responde `estado: "ok"` incluso cuando no reconoció casi
    // nada: devuelve la clasificación y los campos vacíos. Creerle tenía tres
    // consecuencias, las tres vistas en el trámite TK0F7A2-A: el Excel sacaba
    // una fila de aspecto normal, el archivo decía "Datos extraídos" en
    // pantalla, y el PDF NO se mandaba a entrenamiento — justo el que más falta
    // hacía entrenar. Ahora además tiene que haber llegado algo con qué
    // trabajar; la lista de lo que cuenta está en extraccionExitosa.ts.
    const extraccionOk =
      !extraccionError && extracted.estado === "ok" && datosUtilesExtraidos(campos);
    const observaciones = extraccionOk
      ? null
      : "El sistema no pudo extraer de forma automática los datos para este archivo, favor de capturar manualmente";

    // 8. Guardar en poliza_datos_extraidos
    const { error: saveErr } = await sb.from("poliza_datos_extraidos").upsert({
      ticket_id,
      archivo_id,
      estado: extraccionOk ? "ok" : "error",
      error_detalle: extraccionError ?? null,
      observaciones,
      aseguradora: extracted.aseguradora ?? null,
      ramo: extracted.ramo ?? null,
      sub_ramo: extracted.sub_ramo ?? null,
      entidad,
      nombre_completo: campos.nombre_cliente ?? null,
      razon_social: entidad === 1 ? (campos.nombre_cliente ?? null) : null,
      rfc: rfc ?? null,
      tipo_documento: "Póliza",
      documento: campos.documento ?? null,
      agente_clave: campos.agente_clave ?? null,
      agente_nombre: campos.agente_nombre ?? null,
      forma_pago: campos.forma_pago ?? null,
      moneda: campos.moneda ?? null,
      desde: parseDate(campos.desde),
      hasta: parseDate(campos.hasta),
      prima_neta: parseNum(campos.prima_neta),
      descuento: parseNum(campos.descuento),
      recargos: parseNum(campos.recargos),
      derechos: parseNum(campos.derechos),
      sub_total: parseNum(campos.sub_total),
      iva: parseNum(campos.iva),
      prima_total: parseNum(campos.prima_total),
      concepto: campos.descripcion_veh ?? null,
      serie: campos.serie ?? null,
      descripcion_veh: campos.descripcion_veh ?? null,
      modelo: campos.modelo ?? null,
      motor: campos.motor ?? null,
      placas: campos.placas ?? null,
      cp: campos.cp ?? null,
      colonia: campos.colonia ?? null,
      municipio: campos.municipio ?? null,
    }, { onConflict: "archivo_id" });

    if (saveErr) throw new Error(`Error guardando: ${saveErr.message}`);

    // 8a. Todo PDF que no se extrajo bien va a la cola de entrenamiento, incluido
    // cuando el extractor mismo falló — antes ese caso se perdía sin encolar.
    const enviarEntrenamiento = !extraccionOk;
    if (enviarEntrenamiento) await encolarParaEntrenamiento(extracted.aseguradora ?? null);

    // 8b. Generar y adjuntar XLSX para SICAS — una fila por cada archivo del ticket
    let xlsxError: string | null = null;
    try {
      const { data: todosExtraidos, error: qErr } = await sb
        .from("poliza_datos_extraidos")
        .select("*, archivo:ticket_archivos!archivo_id(nombre)")
        .eq("ticket_id", ticket_id)
        .not("archivo_id", "is", null); // excluir filas huérfanas de archivos borrados
      if (qErr) throw new Error(`Query extraídos: ${qErr.message}`);

      // Una póliza que no se pudo leer salía con una fila de aspecto normal: con
      // el archivo, el vendedor, el despacho y "Vigente" puestos. Nada de eso lo
      // extrajo el lector, así que esa fila está vacía y el Excel tiene que
      // decirlo en vez de dejar que parezca buena.
      const aFila = (d: any) =>
        marcarSiNoSeExtrajo(
          SICAS_HEADERS,
          buildSicasRow(
            { ...d, vendedor: agenteSicasNombre },
            despacho,
            d.archivo?.nombre ?? ""
          ),
          d.estado === "ok",
        );

      // Dos hojas, y el orden importa: la carga masiva de SICAS lee la PRIMERA,
      // así que ahí va solo lo que de verdad se extrajo. Lo que no se pudo leer
      // va en la segunda, con su aviso, para capturarlo a mano sin que ensucie
      // la carga. La segunda hoja se crea siempre, aunque venga vacía: que el
      // archivo tenga siempre la misma forma evita sustos al abrirlo.
      const extraidas = (todosExtraidos ?? []).filter((d: any) => d.estado === "ok");
      const noExtraidas = (todosExtraidos ?? []).filter((d: any) => d.estado !== "ok");

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([SICAS_HEADERS, ...extraidas.map(aFila)]),
        "SICAS",
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([SICAS_HEADERS, ...noExtraidas.map(aFila)]),
        "No extraidas",
      );
      const xlsxArr: number[] = XLSX.write(wb, { type: "array", bookType: "xlsx" });
      const xlsxBytes = new Uint8Array(xlsxArr);
      const xlsxName = `${ticket.folio ?? ticket_id}-SICAS.xlsx`;
      const xlsxPath = `${ticket_id}/sicas/${xlsxName}`;

      const { error: uploadXlsxErr } = await sb.storage
        .from(STORAGE_BUCKET)
        .upload(xlsxPath, xlsxBytes, {
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          upsert: true,
        });
      if (uploadXlsxErr) throw new Error(`Upload XLSX: ${uploadXlsxErr.message}`);

      const { data: { publicUrl: xlsxUrl } } = sb.storage.from(STORAGE_BUCKET).getPublicUrl(xlsxPath);
      await sb.from("ticket_archivos").delete().eq("ticket_id", ticket_id).ilike("nombre", "%-SICAS.xlsx");
      const { error: insertXlsxErr } = await sb.from("ticket_archivos").insert({
        ticket_id,
        usuario_id: ticket.agente_id ?? null,
        nombre: xlsxName,
        url: xlsxUrl,
        tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        tamano: xlsxBytes.byteLength,
        categoria_id: catRow?.id ?? null,
      });
      if (insertXlsxErr) throw new Error(`Insert ticket_archivos XLSX: ${insertXlsxErr.message}`);
    } catch (xlsxErr) {
      xlsxError = xlsxErr instanceof Error ? xlsxErr.message : "Error generando XLSX";
      console.error("XLSX generation error:", xlsxError);
    }

    const fracaso = !extraccionOk;
    const mensaje = fracaso
      ? `No fue posible extraer automáticamente los datos del archivo "${archivo.nombre}".\n${observaciones ?? "Favor de capturar manualmente."}`
      : buildMessage(campos, extracted.aseguradora, extracted.sub_ramo, ticket.folio);
    const ticketUrl = `/tramites/${ticket_id}`;

    // 9. Notificar al agente
    if (config.notificar_agente !== false && ticket.agente_id) {
      const texto = config.plantilla_agente
        ? config.plantilla_agente
            .replace("{folio}", ticket.folio ?? "")
            .replace("{numero_poliza}", campos.documento ?? "")
            .replace("{aseguradora}", extracted.aseguradora ?? "")
            .replace("{cliente}", campos.nombre_cliente ?? "")
            .replace("{desde}", campos.desde ?? "")
            .replace("{hasta}", campos.hasta ?? "")
            .replace("{prima_total}", campos.prima_total ?? "")
            .replace("{placas}", campos.placas ?? "")
        : `El PDF de tu póliza fue recibido en el trámite ${ticket.folio ?? ticket_id}.\n\nDatos extraídos:\n${mensaje}`;

      // `enviar_notificacion_individual`, no `crear_notificacion`: esta última
      // NO EXISTE en la base. Llevaba fallando en silencio desde que se
      // escribió, así que los avisos de la pestaña "Extracción PDF" nunca
      // habían salido. El `.rpc()` devuelve el error en vez de lanzarlo, y
      // nadie lo revisaba — por eso no había ni un síntoma.
      const { error: errAviso } = await sb.rpc("enviar_notificacion_individual", {
        p_user_id: ticket.agente_id,
        p_titulo: "Datos de póliza extraídos",
        p_mensaje: texto,
        p_modulo: "Tramites",
        p_accion_url: ticketUrl,
        p_enviar_whatsapp: true,
      });
      if (errAviso) console.error("No se pudo avisar al agente:", errAviso.message);
    }

    // 10. Notificar equipos configurados
    const grupos: string[] = config.notificar_grupos ?? [];
    if (grupos.length > 0) {
      const textoEquipo = config.plantilla_equipo
        ? config.plantilla_equipo
            .replace("{folio}", ticket.folio ?? "")
            .replace("{numero_poliza}", campos.documento ?? "")
            .replace("{aseguradora}", extracted.aseguradora ?? "")
            .replace("{cliente}", campos.nombre_cliente ?? "")
            .replace("{agente_nombre}", campos.agente_nombre ?? "")
            .replace("{desde}", campos.desde ?? "")
            .replace("{hasta}", campos.hasta ?? "")
            .replace("{prima_total}", campos.prima_total ?? "")
            .replace("{placas}", campos.placas ?? "")
        : `Nueva póliza lista para captura en SICAS.\nTrámite: ${ticket.folio ?? ticket_id}\n\n${mensaje}`;

      for (const grupoId of grupos) {
        const { data: miembros } = await sb
          .from("tramites_grupos_miembros")
          .select("usuario_id")
          .eq("grupo_id", grupoId)
          .eq("activo", true);

        for (const m of miembros ?? []) {
          const { error: errEquipo } = await sb.rpc("enviar_notificacion_individual", {
            p_user_id: m.usuario_id,
            p_titulo: "Póliza lista para captura en SICAS",
            p_mensaje: textoEquipo,
            p_modulo: "Tramites",
            p_accion_url: ticketUrl,
            p_enviar_whatsapp: true,
          });
          if (errEquipo) console.error("No se pudo avisar al equipo:", errEquipo.message);
        }
      }
    }

    // 11. Insertar comentario en el trámite
    const comentarioTexto = fracaso ? mensaje : `Datos extraídos de póliza:\n${mensaje}`;
    let comentarioPendiente: string | null = null;
    if (ticket.agente_id) {
      const { error: commentErr } = await sb.from("ticket_comentarios").insert({
        ticket_id,
        usuario_id: ticket.agente_id,
        mensaje: comentarioTexto,
      });
      if (commentErr) {
        console.error("Error insertando comentario:", JSON.stringify(commentErr));
        comentarioPendiente = comentarioTexto;
      }
    } else {
      comentarioPendiente = comentarioTexto;
    }

    return json({ ok: true, estado: extraccionOk ? "ok" : "error", ...(extraccionError ? { extraccion_error: extraccionError } : {}), ...(!extraccionOk && !extraccionError ? { extraccion_error: `Póliza no reconocida por el extractor (${extracted.aseguradora ?? "aseguradora desconocida"})` } : {}), ...(xlsxError ? { xlsx_error: xlsxError } : {}), ...(comentarioPendiente ? { comentario_pendiente: comentarioPendiente } : {}), ...(enviarEntrenamiento ? { enviado_entrenamiento: true } : {}) });

  } catch (err) {
    const message = err instanceof Error ? err.message : "Error interno";
    await sb.from("poliza_datos_extraidos").upsert(
      { ticket_id, archivo_id, estado: "error", error_detalle: message },
      { onConflict: "archivo_id" }
    );
    // Reventar es la razón MÁS fuerte para mandarlo a entrenamiento, no la menos.
    await encolarParaEntrenamiento(null);
    return json({ ok: false, error: message }, 500);
  }
});
