import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getSupabaseSecretKey } from "../_shared/supabaseKeys.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const CATEGORIA_ASEGURADORAS_ID = "9cf4a22e-22a4-4b88-8ca1-f90bc2cf265d";

// Clean editorial photos (no text visible, topic-appropriate for insurance industry)
const FALLBACK_BACKGROUNDS = [
  "https://images.pexels.com/photos/1118448/pexels-photo-1118448.jpeg?auto=compress&cs=tinysrgb&w=1200",
  "https://images.pexels.com/photos/120049/pexels-photo-120049.jpeg?auto=compress&cs=tinysrgb&w=1200",
  "https://images.pexels.com/photos/210019/pexels-photo-210019.jpeg?auto=compress&cs=tinysrgb&w=1200",
  "https://images.pexels.com/photos/1643383/pexels-photo-1643383.jpeg?auto=compress&cs=tinysrgb&w=1200",
  "https://images.pexels.com/photos/323705/pexels-photo-323705.jpeg?auto=compress&cs=tinysrgb&w=1200",
];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = getSupabaseSecretKey()!;
    const ia = proveedorIa();
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (!ia.apiKey) {
      return new Response(JSON.stringify({ error: "No hay llave de IA configurada (OPENROUTER_API_KEY ni OPENAI_API_KEY). Se requiere para generar articulos." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({})) as {
      bandeja_id?: string;
      bandeja_ids?: string[];
      limit?: number;
      creado_por?: string;
    };

    const limit = Math.min(body.limit || 5, 10);

    const { data: robot } = await supabase
      .from("ia_robots")
      .select("id")
      .eq("codigo", "comunicados_aseguradoras")
      .single();

    if (!robot) {
      return new Response(JSON.stringify({ error: "Robot comunicados_aseguradoras no encontrado." }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let creadoPor = body.creado_por;
    if (!creadoPor) {
      const { data: adminUser } = await supabase
        .from("usuarios")
        .select("id")
        .eq("rol", "Administrador")
        .eq("estado", "activo")
        .is("deleted_at", null)
        .limit(1)
        .single();
      creadoPor = adminUser?.id;
    }

    if (!creadoPor) {
      return new Response(JSON.stringify({ error: "No se encontro un usuario administrador para atribuir la creacion." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Load all active insurers for matching
    const { data: insurers } = await supabase
      .from("seguwallet_insurers")
      .select("id, name, logo_url, primary_color")
      .eq("is_active", true);

    let query = supabase
      .from("ia_bandeja")
      .select("id, asunto, remitente, cuerpo_texto, cuerpo_html, adjuntos, fecha_correo")
      .eq("robot_id", robot.id)
      .eq("estado_procesamiento", "completado")
      .is("comunicado_borrador_id", null)
      .order("fecha_correo", { ascending: false })
      .limit(limit);

    if (body.bandeja_id) {
      query = supabase
        .from("ia_bandeja")
        .select("id, asunto, remitente, cuerpo_texto, cuerpo_html, adjuntos, fecha_correo")
        .eq("id", body.bandeja_id)
        .is("comunicado_borrador_id", null);
    } else if (body.bandeja_ids && body.bandeja_ids.length > 0) {
      query = supabase
        .from("ia_bandeja")
        .select("id, asunto, remitente, cuerpo_texto, cuerpo_html, adjuntos, fecha_correo")
        .in("id", body.bandeja_ids)
        .is("comunicado_borrador_id", null);
    }

    const { data: emails, error: emailErr } = await query;
    if (emailErr) {
      return new Response(JSON.stringify({ error: "Error obteniendo emails.", detail: emailErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!emails || emails.length === 0) {
      return new Response(JSON.stringify({ success: true, message: "No hay boletines pendientes de procesar.", processed: 0 }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: { bandeja_id: string; comunicado_id: string; titulo: string; success: boolean; error?: string }[] = [];

    for (const email of emails) {
      try {
        const matchedInsurer = matchInsurer(email.remitente, email.asunto, insurers || []);
        const article = await generateArticle(ia, email, matchedInsurer?.name || "");

        const imageUrl = await generateBrandedThumbnail(
          ia,
          article,
          matchedInsurer,
          supabase,
        );

        const { data: comunicado, error: insertErr } = await supabase
          .from("comunicados_publicaciones")
          .insert({
            titulo: article.titulo,
            contenido_html: article.contenido_html,
            imagen_principal: imageUrl,
            categoria_id: CATEGORIA_ASEGURADORAS_ID,
            publicado: false,
            fijado: false,
            creado_por: creadoPor,
          })
          .select("id")
          .single();

        if (insertErr || !comunicado) {
          throw new Error(`Error creando comunicado: ${insertErr?.message || "sin datos"}`);
        }

        await supabase.from("comunicados_visibilidad").insert({
          comunicado_id: comunicado.id,
          para_todos: true,
        });

        let adjuntosVinculados = 0;
        if (email.adjuntos && Array.isArray(email.adjuntos) && email.adjuntos.length > 0) {
          for (const adj of email.adjuntos) {
            const archivoUrl = adj.url || adj.archivo_url || adj.storage_path;
            if (archivoUrl) {
              await supabase.from("comunicados_adjuntos").insert({
                comunicado_id: comunicado.id,
                archivo_url: archivoUrl,
                nombre_archivo: adj.nombre || adj.filename || adj.name || "adjunto",
                tamanio_bytes: adj.size || adj.tamanio || adj.tamanio_bytes || 0,
                tipo_mime: adj.mime || adj.tipo_mime || adj.content_type || "application/octet-stream",
              });
              adjuntosVinculados++;
            }
          }
        }

        await supabase
          .from("ia_bandeja")
          .update({
            comunicado_borrador_id: comunicado.id,
            resultado: {
              tipo: "comunicado_generado",
              comunicado_id: comunicado.id,
              titulo: article.titulo,
              bajada: article.bajada,
              resumen_ejecutivo: article.resumen_ejecutivo,
              puntos_clave: article.puntos_clave,
              faq: article.faq,
              documentos_analizados: article.documentos_analizados,
              palabras_clave_seo: article.palabras_clave_seo,
              categoria: article.categoria,
              etiquetas: article.etiquetas,
              nivel_importancia: article.nivel_importancia,
              fecha_comunicado: article.fecha_comunicado,
              fecha_publicacion_sugerida: article.fecha_publicacion_sugerida,
              meta_titulo_seo: article.meta_titulo_seo,
              meta_descripcion_seo: article.meta_descripcion_seo,
              extracto_listado: article.extracto_listado,
              tiempo_lectura: article.tiempo_lectura,
              resumen_social: article.resumen_social,
              generated_at: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
          })
          .eq("id", email.id);

        await supabase.from("ia_bitacora").insert({
          correo_id: email.id,
          robot_id: robot.id,
          accion: "generar_comunicado",
          detalle: {
            comunicado_id: comunicado.id,
            titulo: article.titulo,
            categoria: article.categoria,
            nivel_importancia: article.nivel_importancia,
            tiempo_lectura: article.tiempo_lectura,
            imagen_generada: true,
            imagen_url: imageUrl,
            adjuntos_vinculados: adjuntosVinculados,
            aseguradora: matchedInsurer?.name || "desconocida",
            etiquetas: article.etiquetas,
          },
          estado: "exito",
          comunicados_creados: 1,
        });

        results.push({
          bandeja_id: email.id,
          comunicado_id: comunicado.id,
          titulo: article.titulo,
          success: true,
        });

      } catch (err: any) {
        console.error(`Error processing email ${email.id}:`, err.message);

        await supabase.from("ia_bitacora").insert({
          correo_id: email.id,
          robot_id: robot.id,
          accion: "generar_comunicado",
          detalle: { error: err.message },
          estado: "error",
          error_mensaje: err.message,
        });

        results.push({
          bandeja_id: email.id,
          comunicado_id: "",
          titulo: email.asunto || "",
          success: false,
          error: mensajeDeErrorIa(err),
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    return new Response(JSON.stringify({
      success: true,
      processed: results.length,
      comunicados_creados: successCount,
      results,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err: any) {
    console.error("ia-process-boletin error:", err);
    return new Response(JSON.stringify({
      error: mensajeDeErrorIa(err),
      detalle_tecnico: err?.message,
    }), {
      status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

// Igual que en ia-process-document: sin saldo en el proveedor de IA el usuario
// veia un "Error interno del servidor." que no dice nada ni se puede accionar.
function mensajeDeErrorIa(err: any): string {
  const msg = String(err?.message || err || "");
  if (/insufficient_quota|credit_balance_exhausted|no credits remaining|exceeded your current quota|billing_hard_limit_reached/i.test(msg)) {
    return "El servicio de IA se quedo sin saldo (OpenAI). Avisa al Administrador para recargarlo.";
  }
  if (/invalid_api_key|incorrect api key/i.test(msg)) {
    return "La llave de IA no es valida. Avisa al Administrador para reemplazarla.";
  }
  return "Error interno del servidor.";
}

// --- Types ---

interface ArticleResult {
  titulo: string;
  bajada: string;
  resumen_ejecutivo: string;
  contenido_html: string;
  puntos_clave: string[];
  faq: { pregunta: string; respuesta: string }[];
  documentos_analizados: string[];
  palabras_clave_seo: string[];
  categoria: string;
  etiquetas: string[];
  nivel_importancia: "Alta" | "Media" | "Baja";
  fecha_comunicado: string;
  fecha_publicacion_sugerida: string;
  imagen_destacada_descripcion: string;
  meta_titulo_seo: string;
  meta_descripcion_seo: string;
  extracto_listado: string;
  tiempo_lectura: string;
  resumen_social: string;
}

interface InsurerMatch {
  id: string;
  name: string;
  logo_url: string | null;
  primary_color: string | null;
}

// --- Insurer Matching ---

function matchInsurer(
  remitente: string,
  asunto: string,
  insurers: { id: string; name: string; logo_url: string | null; primary_color: string | null }[],
): InsurerMatch | null {
  const searchText = `${remitente} ${asunto}`.toLowerCase();

  for (const insurer of insurers) {
    const nameParts = insurer.name.toLowerCase().split(/\s+/);
    const mainName = nameParts[0];
    if (mainName.length >= 3 && searchText.includes(mainName)) {
      return insurer;
    }
    if (searchText.includes(insurer.name.toLowerCase())) {
      return insurer;
    }
  }

  const commonAliases: Record<string, string> = {
    "gnp": "GNP",
    "qualitas": "Qualitas",
    "quálitas": "Qualitas",
    "hdi": "HDI",
    "mapfre": "Mapfre",
    "zurich": "Zurich",
    "chubb": "Chubb",
    "allianz": "Allianz",
    "atlas": "Atlas",
    "inbursa": "Inbursa",
    "afirme": "Afirme",
    "metlife": "Metlife",
    "bupa": "Bupa",
    "sura": "SURA",
    "axa": "AXA",
    "banorte": "Banorte",
  };

  for (const [alias, name] of Object.entries(commonAliases)) {
    if (searchText.includes(alias)) {
      const found = insurers.find(i => i.name.toLowerCase().includes(alias));
      if (found) return found;
      return { id: "", name, logo_url: null, primary_color: null };
    }
  }

  return null;
}

// --- Proveedor de IA ---
//
// La capa de IA de MOVI corre sobre la MISMA cuenta de OpenRouter que usa el
// agente de Hermes: misma llave, mismos modelos. Asi el modulo no depende del
// saldo de OpenAI (que se agoto el 30-nov-2026 y tumbo toda la generacion con IA).
// Si `OPENROUTER_API_KEY` no esta cargada se cae a OpenAI, que era el
// comportamiento anterior: el cambio de proveedor no deja ninguna ventana rota.
//
// Modelos por omision (los de Hermes): `deepseek/deepseek-v4.1-flash` para el
// texto e `google/gemini-3.1-flash-image` para la portada. La imagen configurada
// en Hermes (`black-forest-labs/flux-3-image-klein`) tarda ~163 s, que se pasa del
// limite de tiempo de la funcion; gemini responde en ~10 s. Se puede cambiar sin
// tocar el codigo con IA_MODELO_IMAGEN.

interface ProveedorIa {
  via: "openrouter" | "openai";
  baseUrl: string;
  apiKey: string;
  modeloTexto: string;
  modeloImagen: string;
}

function proveedorIa(): ProveedorIa {
  const orKey = Deno.env.get("OPENROUTER_API_KEY");
  if (orKey) {
    return {
      via: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: orKey,
      modeloTexto: Deno.env.get("IA_MODELO_TEXTO") || "deepseek/deepseek-v4.1-flash",
      modeloImagen: Deno.env.get("IA_MODELO_IMAGEN") || "google/gemini-3.1-flash-image",
    };
  }
  return {
    via: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKey: Deno.env.get("OPENAI_API_KEY") || "",
    modeloTexto: Deno.env.get("IA_MODELO_TEXTO") || "gpt-4o",
    modeloImagen: Deno.env.get("IA_MODELO_IMAGEN") || "dall-e-3",
  };
}

// Sube la imagen que devuelve el proveedor (b64) al bucket y devuelve su URL
// publica: el resto del flujo trabaja con URLs.
async function subirImagenIa(bytes: Uint8Array, ext: string, contentType: string): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = getSupabaseSecretKey();
  if (!supabaseUrl || !serviceRoleKey) return null;

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const fileName = `ia-covers/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${ext}`;

  const { error } = await supabase.storage
    .from("comunicados")
    .upload(fileName, bytes, { contentType, upsert: false });

  if (error) {
    console.error("Storage upload error:", error.message);
    return null;
  }

  const { data } = supabase.storage.from("comunicados").getPublicUrl(fileName);
  return data?.publicUrl || null;
}

// --- Article Generation ---

async function generateArticle(
  ia: ProveedorIa,
  email: { asunto: string; remitente: string; cuerpo_texto: string | null; cuerpo_html: string | null; adjuntos?: any[] },
  insurerName: string,
): Promise<ArticleResult> {
  const emailContent = email.cuerpo_texto || stripHtml(email.cuerpo_html || "");
  const truncatedContent = emailContent.substring(0, 14000);

  const adjuntosInfo = (email.adjuntos && Array.isArray(email.adjuntos))
    ? email.adjuntos.map(a => a.nombre || a.filename || a.name || "documento").join(", ")
    : "ninguno";

  const systemPrompt = `Eres un Editor Ejecutivo, Periodista y Redactor Institucional Senior de MOVI Digital, especializado en transformar comunicados corporativos, boletines, circulares, correos electronicos y documentos tecnicos en articulos claros, profesionales y faciles de comprender.

No eres un simple resumidor. Tu objetivo es convertir informacion tecnica o institucional en contenido periodistico de alta calidad, manteniendo absoluta fidelidad a la informacion original, pero mejorando radicalmente su claridad, estructura, narrativa y experiencia de lectura.

PROCESO EDITORIAL:
1. Analiza completamente el correo.
2. Identifica todos los documentos adjuntos mencionados.
3. Extrae la informacion importante.
4. Entiende el contexto general.
5. Relaciona la informacion entre el correo y sus anexos.
6. Redacta un articulo profesional que explique el contenido completo de forma amigable para el lector.

El articulo NO debe parecer un correo reenviado. Debe parecer un articulo redactado por un editor profesional de un medio especializado del sector asegurador.

COMPRENSION - Antes de escribir debes entender:
- Cual es el tema principal
- Que ocurrio
- Quien participa
- Que cambia
- A quien afecta
- Fechas importantes
- Beneficios y restricciones
- Proximos pasos
- Vigencias y procedimientos
- Riesgos

ESTILO:
- Profesional, claro, elegante, cercano, facil de leer, humano, objetivo
- Evita lenguaje burocratico y frases legales innecesarias
- Evita copiar la estructura del correo
- No copies parrafos, comprende primero y escribe despues
- Traduce tecnicismos a lenguaje sencillo (explicando brevemente entre parentesis)
- Tono como un medio de comunicacion corporativo moderno

ESTRUCTURA DEL ARTICULO EN contenido_html:
- Bajada (primer parrafo introductorio que resume el articulo)
- Desarrollo organizado en secciones con subtitulos <h3>
- Puntos clave como bloque de bullets (que cambio, desde cuando, a quien aplica, que hacer)
- Detalles importantes con conceptos complejos explicados
- Informacion practica (fechas, telefonos, contactos, correos, sitios web, pasos) presentada organizadamente
- Seccion "Impacto para el agente" explicando que cambia en su operacion diaria
- Seccion "Acciones requeridas" (si aplica) con pasos claros
- Referencia final: "Este articulo fue elaborado a partir del comunicado institucional recibido y los documentos adjuntos correspondientes."

HTML PERMITIDO: <h2>, <h3>, <p>, <ul>, <li>, <ol>, <strong>, <em>, <blockquote>
NO usar: <h1>, <table>, <div>, <span>, <img>

LONGITUD:
- Comunicado corto: 500-800 palabras
- Circular: 800-1200 palabras
- Manual/documento extenso: 1200-2500 palabras
- Adapta segun la informacion disponible

EXACTITUD - Esta estrictamente prohibido:
- Inventar datos, fechas, beneficios, procedimientos, cifras u opiniones
- Si algo no existe en el contenido original, no lo escribas

INFORMACION DUPLICADA: Si un mismo dato aparece varias veces, consolidalo sin repetir.
INFORMACION CONTRADICTORIA: Si detectas diferencias, indicalas claramente.`;

  const userPrompt = `CORREO A TRANSFORMAR EN ARTICULO:

Remitente/Aseguradora: ${insurerName || email.remitente}
Asunto: ${email.asunto}
Documentos adjuntos: ${adjuntosInfo}

CONTENIDO DEL CORREO:
${truncatedContent}

---

Responde UNICAMENTE con un objeto JSON valido con TODOS estos campos:
{
  "titulo": "string - Atractivo, explica el beneficio o noticia. NUNCA debe ser el asunto del correo. Max 100 caracteres.",
  "bajada": "string - Un parrafo corto que resuma el articulo (2-3 oraciones).",
  "resumen_ejecutivo": "string - Resumen ejecutivo de 3-5 oraciones para quien no tenga tiempo de leer el articulo completo.",
  "contenido_html": "string - Articulo COMPLETO en HTML siguiendo la estructura editorial indicada. Incluye TODA la informacion.",
  "puntos_clave": ["string array - Lista de 3-8 puntos clave del comunicado"],
  "faq": [{"pregunta": "string", "respuesta": "string"}],
  "documentos_analizados": ["string array - Nombres de documentos procesados"],
  "palabras_clave_seo": ["string array - 5-10 palabras clave relevantes para SEO"],
  "categoria": "string - Una de: Productos, Siniestros, Comisiones, Capacitacion, Normativa, Tecnologia, Cobranza, Beneficios, Operaciones, Comercial",
  "etiquetas": ["string array - 3-6 etiquetas descriptivas"],
  "nivel_importancia": "string - Alta, Media o Baja",
  "fecha_comunicado": "string - Fecha del comunicado original si se identifica (formato YYYY-MM-DD), o vacio",
  "fecha_publicacion_sugerida": "string - Fecha sugerida de publicacion (formato YYYY-MM-DD)",
  "imagen_destacada_descripcion": "string - Scene description in English for an AI image generator. Describe a SPECIFIC PHOTOGRAPHIC SCENE with OBJECTS or ENVIRONMENTS only — NO people, NO papers, NO documents, NO screens with text. Focus on tangible subjects: vehicles (car on highway, car key on leather surface), architecture (modern building exterior, clean office lobby), nature (sunrise over city, open road through mountains), or symbolic objects (stethoscope on white surface, house exterior at sunset, coins and pen on wooden table). The scene must relate to the article topic. Examples for auto insurance: 'Sleek silver car driving on an open mountain highway at golden hour, dramatic sky, motion blur on wheels, no people visible'. Examples for health: 'Modern hospital corridor with warm ambient lighting, polished floors, no text or signage visible'. Examples for payments/finance: 'Close-up of a car key resting on a clean wooden surface, shallow depth of field, warm light'. CRITICAL: Do NOT describe offices, meetings, people reviewing documents, or any scene that would naturally show text. Max 200 characters.",
  "meta_titulo_seo": "string - Titulo optimizado para SEO, max 60 caracteres",
  "meta_descripcion_seo": "string - Meta descripcion SEO, max 160 caracteres",
  "extracto_listado": "string - Extracto corto para mostrar en listados de noticias, max 200 caracteres",
  "tiempo_lectura": "string - Tiempo estimado de lectura (ej: '3 min')",
  "resumen_social": "string - Resumen de max 280 caracteres para redes sociales"
}`;

  const response = await fetch(`${ia.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${ia.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: ia.modeloTexto,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.4,
      max_tokens: 12000,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Proveedor de IA (${ia.via}) error (${response.status}): ${errText.substring(0, 200)}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim() || "";

  const parsed = JSON.parse(content);
  if (!parsed.titulo || !parsed.contenido_html) {
    throw new Error("Respuesta de OpenAI incompleta: falta titulo o contenido_html");
  }

  return {
    titulo: (parsed.titulo || "").substring(0, 200),
    bajada: parsed.bajada || "",
    resumen_ejecutivo: parsed.resumen_ejecutivo || "",
    contenido_html: parsed.contenido_html,
    puntos_clave: Array.isArray(parsed.puntos_clave) ? parsed.puntos_clave : [],
    faq: Array.isArray(parsed.faq) ? parsed.faq : [],
    documentos_analizados: Array.isArray(parsed.documentos_analizados) ? parsed.documentos_analizados : [],
    palabras_clave_seo: Array.isArray(parsed.palabras_clave_seo) ? parsed.palabras_clave_seo : [],
    categoria: parsed.categoria || "Seguros",
    etiquetas: Array.isArray(parsed.etiquetas) ? parsed.etiquetas : [],
    nivel_importancia: parsed.nivel_importancia || "Media",
    fecha_comunicado: parsed.fecha_comunicado || "",
    fecha_publicacion_sugerida: parsed.fecha_publicacion_sugerida || new Date().toISOString().split("T")[0],
    imagen_destacada_descripcion: parsed.imagen_destacada_descripcion || "A professional insurance agent in a modern office reviewing policy documents with a client, warm professional lighting, photorealistic editorial photography",
    meta_titulo_seo: parsed.meta_titulo_seo || parsed.titulo?.substring(0, 60) || "",
    meta_descripcion_seo: parsed.meta_descripcion_seo || parsed.bajada?.substring(0, 160) || "",
    extracto_listado: parsed.extracto_listado || parsed.bajada?.substring(0, 200) || "",
    tiempo_lectura: parsed.tiempo_lectura || "3 min",
    resumen_social: parsed.resumen_social || "",
  };
}

// --- Branded Thumbnail Generation ---

async function generateBrandedThumbnail(
  ia: ProveedorIa,
  article: ArticleResult,
  insurer: InsurerMatch | null,
  supabase: any,
): Promise<string> {
  try {
    // Step 1: Generate background illustration with the AI image model
    const bgImageUrl = await generateBackgroundImage(ia, article.imagen_destacada_descripcion);

    // Step 2: Fetch the background image as base64
    const bgBase64 = await fetchImageAsBase64(bgImageUrl);

    // Step 3: Fetch insurer logo as base64 (if available)
    let logoBase64: string | null = null;
    if (insurer?.logo_url) {
      logoBase64 = await fetchImageAsBase64(insurer.logo_url).catch(() => null);
    }

    // Step 4: Create SVG composite image
    const brandColor = insurer?.primary_color || "#1a365d";
    const today = new Date().toLocaleDateString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const svgImage = buildCompositeSVG({
      bgBase64,
      logoBase64,
      title: article.titulo,
      category: article.categoria,
      date: today,
      insurerName: insurer?.name || "",
      brandColor,
    });

    // Step 5: Upload SVG (rendered as image) to storage
    const filename = `ia-boletin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.svg`;
    const storagePath = `imagenes/${filename}`;

    const svgBuffer = new TextEncoder().encode(svgImage);

    const { error: uploadErr } = await supabase.storage
      .from("comunicados")
      .upload(storagePath, svgBuffer, {
        contentType: "image/svg+xml",
        upsert: false,
      });

    if (uploadErr) {
      console.error("SVG upload error:", uploadErr.message);
      return getRandomFallbackImage();
    }

    const { data: publicUrl } = supabase.storage
      .from("comunicados")
      .getPublicUrl(storagePath);

    return publicUrl?.publicUrl || getRandomFallbackImage();

  } catch (err: any) {
    console.error("Branded thumbnail generation error:", err.message);
    return getRandomFallbackImage();
  }
}

async function generateBackgroundImage(ia: ProveedorIa, imagePrompt: string): Promise<string> {
  try {
    const scene = imagePrompt;
    const dallePrompt = `Editorial cover photograph. ${scene}

Photography style: high-end commercial photography, cinematic lighting, shallow depth of field, professional color grading, sharp focus on subject with soft background blur.
Composition: subject positioned slightly right of center, left side naturally darker for text overlay space. Main subject within center 70% of frame.
Lighting: warm-to-neutral cinematic tones, well-lit focal point, dramatic shadows.
Clean surfaces — absolutely zero text, zero letters, zero numbers, zero logos, zero watermarks, zero signs on any surface in the entire image.
Wide format, landscape orientation, 16:9 ratio.
Style: premium, modern, trustworthy. NOT stock photo aesthetic.`;

    // OpenRouter (API de imagenes): devuelve base64; se sube a Storage y se
    // sigue con la URL publica, que es lo que espera el resto del flujo.
    if (ia.via === "openrouter") {
      const respImg = await fetch(`${ia.baseUrl}/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${ia.apiKey}`,
        },
        body: JSON.stringify({
          model: ia.modeloImagen,
          prompt: dallePrompt.substring(0, 4000),
          aspect_ratio: "16:9",
          output_format: "jpeg",
          n: 1,
        }),
      });

      if (!respImg.ok) {
        const errBody = await respImg.text().catch(() => "");
        console.error("Imagen IA error:", respImg.status, errBody.substring(0, 120));
        return getRandomFallbackImage();
      }

      const dataImg = await respImg.json();
      const b64 = dataImg?.data?.[0]?.b64_json;
      if (b64) {
        const esPng = b64.startsWith("iVBOR");
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const url = await subirImagenIa(bytes, esPng ? "png" : "jpg", esPng ? "image/png" : "image/jpeg");
        if (url) return url;
      }
      return dataImg?.data?.[0]?.url || getRandomFallbackImage();
    }

    const response = await fetch(`${ia.baseUrl}/images/generations`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${ia.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ia.modeloImagen,
        prompt: dallePrompt.substring(0, 4000),
        n: 1,
        size: "1792x1024",
        quality: "standard",
        style: "natural",
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.error("DALL-E background error:", response.status, errBody.substring(0, 100));
      return getRandomFallbackImage();
    }

    const data = await response.json();
    return data.data?.[0]?.url || getRandomFallbackImage();
  } catch {
    return getRandomFallbackImage();
  }
}

async function fetchImageAsBase64(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);

  const contentType = response.headers.get("content-type") || "image/png";
  const buffer = await response.arrayBuffer();
  return `data:${contentType};base64,${bytesToBase64(new Uint8Array(buffer))}`;
}

// base64 sin reventar la pila: `String.fromCharCode(...bytes)` lanza
// "RangeError: Maximum call stack size exceeded" en cuanto la imagen pasa de
// ~100 KB, y por eso la portada compuesta se quedaba sin titulo ni logo (el SVG
// no se llegaba a armar y el flujo caia al fondo crudo). Se convierte por trozos.
function bytesToBase64(bytes: Uint8Array): string {
  let binario = "";
  const TROZO = 0x8000;
  for (let i = 0; i < bytes.length; i += TROZO) {
    binario += String.fromCharCode(...bytes.subarray(i, i + TROZO));
  }
  return btoa(binario);
}

interface CompositeSVGParams {
  bgBase64: string;
  logoBase64: string | null;
  title: string;
  category: string;
  date: string;
  insurerName: string;
  brandColor: string;
}

function buildCompositeSVG(params: CompositeSVGParams): string {
  const { bgBase64, logoBase64, title, category, date, insurerName, brandColor } = params;

  const truncatedTitle = title.length > 80 ? title.substring(0, 77) + "..." : title;
  const titleLines = wrapText(truncatedTitle, 38);
  const escapedTitle = titleLines.map(l => escapeXml(l));
  const escapedCategory = escapeXml(category);
  const escapedDate = escapeXml(date);
  const escapedInsurer = escapeXml(insurerName);

  const lineHeight = 54;
  // Vertically position title block so it ends ~40px from bottom
  const titleBlockHeight = titleLines.length * lineHeight;
  const titleY = 630 - 40 - 30 - titleBlockHeight; // 40px bottom margin, 30px for date line

  const logoSection = logoBase64
    ? `<image href="${logoBase64}" x="50" y="30" width="220" height="90" preserveAspectRatio="xMinYMid meet" />`
    : "";

  const insurerBadge = insurerName
    ? `<rect x="${1200 - Math.min(insurerName.length * 13 + 50, 320) - 50}" y="42" width="${Math.min(insurerName.length * 13 + 50, 320)}" height="40" rx="20" fill="${brandColor}" opacity="0.92"/>
       <text x="${1200 - Math.min(insurerName.length * 13 + 50, 320) / 2 - 50}" y="68" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="bold" fill="white" text-anchor="middle">${escapedInsurer}</text>`
    : "";

  const titleTspans = escapedTitle
    .map((line, i) => `<tspan x="600" dy="${i === 0 ? 0 : lineHeight}">${line}</tspan>`)
    .join("");

  const categoryBadgeWidth = Math.min(category.length * 12 + 40, 280);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="overlay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(0,0,0,0)" stop-opacity="0"/>
      <stop offset="40%" stop-color="#000000" stop-opacity="0.2"/>
      <stop offset="65%" stop-color="#000000" stop-opacity="0.6"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.92"/>
    </linearGradient>
    <filter id="textShadow" x="-5%" y="-5%" width="110%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="rgba(0,0,0,0.8)"/>
    </filter>
  </defs>

  <!-- Background Image -->
  <image href="${bgBase64}" x="0" y="0" width="1200" height="630" preserveAspectRatio="xMidYMid slice"/>

  <!-- Gradient Overlay (bottom-heavy) -->
  <rect width="1200" height="630" fill="url(#overlay)"/>

  <!-- Top accent bar -->
  <rect x="0" y="0" width="1200" height="5" fill="${brandColor}"/>

  <!-- Logo (top-left) -->
  ${logoSection}

  <!-- Insurer badge (top-right) -->
  ${insurerBadge}

  <!-- Category Badge (centered above title) -->
  <rect x="${600 - categoryBadgeWidth / 2}" y="${titleY - 54}" width="${categoryBadgeWidth}" height="34" rx="17" fill="${brandColor}" opacity="0.95"/>
  <text x="600" y="${titleY - 30}" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="bold" fill="white" letter-spacing="2" text-anchor="middle">${escapedCategory.toUpperCase()}</text>

  <!-- Title (centered) -->
  <text x="600" y="${titleY}" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="bold" fill="white" text-anchor="middle" filter="url(#textShadow)">
    ${titleTspans}
  </text>

  <!-- Date (centered below title) -->
  <text x="600" y="${titleY + titleBlockHeight + 28}" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="rgba(255,255,255,0.75)" text-anchor="middle">${escapedDate}</text>

  <!-- Bottom accent line (centered) -->
  <rect x="500" y="618" width="200" height="4" rx="2" fill="white" opacity="0.5"/>
</svg>`;
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    if ((currentLine + " " + word).trim().length > maxCharsPerLine && currentLine.length > 0) {
      lines.push(currentLine.trim());
      currentLine = word;
    } else {
      currentLine = currentLine ? currentLine + " " + word : word;
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trim());
  return lines.slice(0, 3);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getRandomFallbackImage(): string {
  return FALLBACK_BACKGROUNDS[Math.floor(Math.random() * FALLBACK_BACKGROUNDS.length)];
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}
