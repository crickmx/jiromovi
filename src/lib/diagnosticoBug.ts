// `functions.invoke` no lanza cuando la función falla: devuelve `{ error }`.
// Devuelve el motivo del fallo, o null si el diagnóstico se ejecutó.
export async function motivoFalloDiagnostico(
  invocar: () => Promise<{ error: unknown }>,
): Promise<string | null> {
  try {
    const { error } = await invocar();
    if (!error) return null;
    // FunctionsHttpError trae la respuesta en `context`, con el mensaje real.
    const res = (error as { context?: Response }).context;
    const cuerpo = await res?.json?.().catch(() => null);
    return cuerpo?.error || (error as Error).message || 'Error desconocido';
  } catch (e) {
    return e instanceof Error ? e.message : 'Error desconocido';
  }
}
