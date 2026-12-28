/**
 * Textos del resultado de `process-poliza-pdf`.
 *
 * La función contesta `{ ok: true, estado: 'error' }` cuando el PDF quedó
 * adjunto pero el lector no sacó datos: no es un fallo de subida, y tampoco un
 * éxito. En ese caso el Excel SICAS sale sin la póliza en la primera hoja.
 */
export const AVISO_SIN_LECTURA =
  'Archivo guardado. No se leyeron sus datos: captúralos a mano (en el Excel SICAS está en la hoja «No extraidas»).';

export function sinLecturaAutomatica(r: { ok?: boolean; estado?: string } | null | undefined): boolean {
  return r?.ok === true && r.estado === 'error';
}
