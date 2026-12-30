// Quién va en primer plano en el Aula Virtual. Lógica pura, sin React ni Daily.

export const MAX_PRINCIPALES = 4;
export const MINIATURAS_POR_PAGINA = 6;

export interface Persona {
  session_id: string;
  user_id?: string;
  user_name?: string;
  local?: boolean;
  owner?: boolean;
  permissions?: { canAdmin?: unknown; canSend?: unknown };
  tracks?: { video?: { state?: string }; screenVideo?: { state?: string } };
}

const conCamara = (p: Persona) => p.tracks?.video?.state === 'playable';
export const comparte = (p: Persona) => p.tracks?.screenVideo?.state === 'playable';

/** Anfitrión, administrador (owner) o coanfitrión (canAdmin). */
export function esModerador(p: Persona): boolean {
  const admin = p.permissions?.canAdmin;
  return !!p.owner || admin === true || (admin instanceof Set && admin.size > 0);
}

/** Solo el token de ponente externo lista screenVideo explícitamente. */
function esPonenteExterno(p: Persona): boolean {
  const envia = p.permissions?.canSend;
  return !p.owner && envia instanceof Set && envia.has('screenVideo');
}

const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** «Christofer Cruz-Chousal» coincide con «CHRISTOFER CRUZ CHOUSAL · Oficina». */
function seLlama(p: Persona, ponente: string): boolean {
  const palabras = new Set(normalizar((p.user_name ?? '').split('·')[0]).split(' '));
  return ponente.split(/,|\/|&| y /i).some((nombre) => {
    const partes = normalizar(nombre).split(' ').filter(Boolean);
    return partes.length >= 2 && partes.every((x) => palabras.has(x));
  });
}

/** Ponentes identificables: hosts/cohosts registrados, nombre del evento y externos. */
export function ponentesDe(personas: Persona[], idsRegistrados: string[], textoPonente: string): string[] {
  const ids = new Set(idsRegistrados.map((i) => i.slice(0, 36)));
  return personas
    .filter((p) => (p.user_id && ids.has(p.user_id)) || seLlama(p, textoPonente) || esPonenteExterno(p))
    .map((p) => p.session_id);
}

/**
 * Orden: lo que fijó un moderador; si no, los ponentes (con cámara primero);
 * si no hay ninguno, un moderador; si tampoco, la primera persona.
 */
export function principalesDe(personas: Persona[], fijados: string[], ponentes: string[]): string[] {
  const presentes = new Set(personas.map((p) => p.session_id));
  const elegidos = fijados.filter((id) => presentes.has(id));
  if (elegidos.length) return elegidos.slice(0, MAX_PRINCIPALES);

  const lista = personas.filter((p) => ponentes.includes(p.session_id));
  if (lista.length) {
    const encendidos = lista.filter(conCamara);
    return (encendidos.length ? encendidos : lista).slice(0, MAX_PRINCIPALES).map((p) => p.session_id);
  }

  const respaldo =
    personas.find((p) => esModerador(p) && conCamara(p)) ?? personas.find(esModerador) ?? personas[0];
  return respaldo ? [respaldo.session_id] : [];
}
