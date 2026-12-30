import { supabase } from './supabase';

export const PROD_ORIGIN = 'https://app.movi.digital';
export const BETA_ORIGIN = 'https://beta.movi.digital';

const SKIP_BETA_KEY = 'movi_skip_beta_redirect';

export function isBetaHost(): boolean {
  return window.location.hostname === 'beta.movi.digital';
}

/**
 * Host público de marketing (movi.digital / www.movi.digital). Ahí vive la
 * landing, no la app: entrar o iniciar sesión en ese host nunca debe desviar a
 * beta.movi.digital.
 */
export function isMoviMainHost(): boolean {
  const h = window.location.hostname;
  return h === 'movi.digital' || h === 'www.movi.digital';
}

/**
 * Rutas que por ahora sólo viven en beta. Hoy está VACÍA: lo que había sólo en
 * beta (/saludtoday, /asistencia) se publicó a producción, así que el menú, los
 * hubs y el dashboard lo muestran en los dos entornos. El mecanismo se conserva
 * por si algún día hay que volver a esconder algo por entorno: agregar la ruta
 * aquí la oculta fuera de beta.movi.digital.
 */
export const RUTAS_SOLO_BETA: string[] = [];

export function esRutaSoloBeta(path: string): boolean {
  return RUTAS_SOLO_BETA.some(p => path === p || path.startsWith(`${p}/`));
}

/** `false` cuando la ruta es de beta y la app no corre en beta.movi.digital. */
export function rutaDisponibleAqui(path: string): boolean {
  return !esRutaSoloBeta(path) || isBetaHost();
}

/** Landing pública de seguros.education (no es la app; no debe redirigir a beta). */
export function isEducationHost(): boolean {
  const h = window.location.hostname;
  return h === 'seguros.education' || h.endsWith('.seguros.education');
}

export function skipBetaRedirectActive(): boolean {
  return sessionStorage.getItem(SKIP_BETA_KEY) === '1';
}

/** Arma la URL de destino (por defecto el mismo path actual) llevando la sesión por query params. */
export async function crossDomainUrl(
  targetOrigin: string,
  extraParams?: Record<string, string>,
  path: string = window.location.pathname + window.location.search,
): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  const url = new URL(path, targetOrigin);
  if (session) {
    url.searchParams.set('movi_at', session.access_token);
    url.searchParams.set('movi_rt', session.refresh_token);
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) url.searchParams.set(k, v);
  }
  return url.toString();
}

/**
 * Al cargar la app: si venimos de un redirect entre subdominios, recupera la
 * sesión de los query params y limpia la URL. Llamar una sola vez, antes de
 * cualquier otra lectura de sesión de Supabase.
 */
export async function consumeIncomingSession(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const at = params.get('movi_at');
  const rt = params.get('movi_rt');
  const skip = params.get('skip_beta');

  if (skip === '1') sessionStorage.setItem(SKIP_BETA_KEY, '1');

  if (at && rt) {
    await supabase.auth.setSession({ access_token: at, refresh_token: rt });
  }

  if (at || rt || skip) {
    params.delete('movi_at');
    params.delete('movi_rt');
    params.delete('skip_beta');
    const clean = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
    window.history.replaceState({}, '', clean);
  }
}
