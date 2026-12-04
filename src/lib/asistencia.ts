// Control de Asistencia — capa de acceso a datos y utilidades.
// Tipos y helpers viven aquí (no en las páginas) para respetar
// react-refresh/only-export-components.
import { supabase } from '@/lib/supabase';

export type Modalidad = 'fijo' | 'remoto' | 'hibrido';

export interface AsistRazonSocial {
  id: string; nombre: string; rfc: string | null; oficina_id: string | null; activa: boolean;
}
export interface AsistOficina {
  id: string; nombre: string; activa: boolean;
  ubicacion_lat: number | null; ubicacion_lng: number | null;
}
export interface AsistJornadaConfig {
  hora_inicio: string; hora_fin: string; horas_productivas_dia: number;
}
export interface AsistPerfil {
  usuario_id: string; activo: boolean; razon_social_id: string | null; modalidad: Modalidad;
  sede_id: string | null; whatsapp_numero: string | null;
  requiere_ubicacion: boolean; radio_m: number; notas: string | null; updated_at?: string;
}
export interface AsistJornada {
  id: string; usuario_id: string; fecha: string; folio: string;
  razon_social_nombre: string | null; modalidad: string | null; sede_nombre: string | null;
  entrada_at: string | null; salida_at: string | null; estado: 'abierta' | 'cerrada';
}
export interface AsistEvento {
  id: string; tipo: string; origen: string; ocurrido_at: string;
  lat: number | null; lng: number | null; dentro_sede: boolean | null;
}
export interface AsistIncidencia {
  id: string; usuario_id: string; jornada_id: string | null; tipo: string;
  severidad: 'baja' | 'media' | 'alta'; estado: 'abierta' | 'en_revision' | 'resuelta' | 'descartada';
  descripcion: string | null; created_at: string;
  usuarios?: { nombre: string; apellidos: string } | null;
}
export interface MarcajeResult {
  ok: boolean; error?: string; mensaje?: string; accion?: string; folio?: string;
  dentro_sede?: boolean | null;
}

// ── Geolocalización puntual ────────────────────────────────────────────────
export interface Coordenada { lat: number; lng: number; precision: number }

export function obtenerUbicacion(timeoutMs = 8000): Promise<Coordenada | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { resolve(null); return; }
    let listo = false;
    const timer = setTimeout(() => { if (!listo) { listo = true; resolve(null); } }, timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (listo) return; listo = true; clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, precision: Math.round(pos.coords.accuracy || 0) });
      },
      () => { if (listo) return; listo = true; clearTimeout(timer); resolve(null); },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

// ── Empleado ───────────────────────────────────────────────────────────────

/**
 * Diferencia (ms) entre la hora del SERVIDOR y el reloj del dispositivo.
 * Toda la app de asistencia calcula y muestra horas con la hora del servidor
 * (autoritativa): así un reloj adelantado/atrasado no altera ni las marcas ni
 * el tiempo transcurrido.
 */
export async function getDesfaseServidor(): Promise<number> {
  const t0 = Date.now();
  const { data, error } = await supabase.rpc('asist_hora_servidor');
  const t1 = Date.now();
  if (error || !data) return 0;
  return new Date(data as string).getTime() - Math.round((t0 + t1) / 2);
}

/** Formatea (zona México) una marca de tiempo del servidor (ms). */
export function horaServidorTexto(ahoraMs: number, conSegundos = false): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit',
    ...(conSegundos ? { second: '2-digit' } : {}), hour12: false,
  }).format(new Date(ahoraMs));
}

export async function getMiPerfil(): Promise<AsistPerfil | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from('asist_perfiles').select('*').eq('usuario_id', user.id).maybeSingle();
  return (data as AsistPerfil) ?? null;
}

export async function getEstadoHoy(usuarioId: string): Promise<{ abierta: AsistJornada | null; ultima: AsistJornada | null }> {
  const hoy = fechaMexicoISO();
  const { data: abierta } = await supabase.from('asist_jornadas')
    .select('*').eq('usuario_id', usuarioId).eq('estado', 'abierta').order('entrada_at', { ascending: false }).limit(1).maybeSingle();
  const { data: ultima } = await supabase.from('asist_jornadas')
    .select('*').eq('usuario_id', usuarioId).eq('fecha', hoy).order('entrada_at', { ascending: false }).limit(1).maybeSingle();
  return { abierta: (abierta as AsistJornada) ?? null, ultima: (ultima as AsistJornada) ?? null };
}

export async function marcar(tipo: 'entrada' | 'salida', coords: Coordenada | null): Promise<MarcajeResult> {
  const { data, error } = await supabase.rpc('asist_marcar', {
    p_tipo: tipo,
    p_lat: coords?.lat ?? null,
    p_lng: coords?.lng ?? null,
    p_precision: coords?.precision ?? null,
    p_origen: 'web',
  });
  if (error) return { ok: false, error: 'RPC', mensaje: error.message };
  return (data as MarcajeResult) ?? { ok: false, error: 'VACIO' };
}

export async function getMiHistorial(usuarioId: string, limit = 30): Promise<AsistJornada[]> {
  const { data } = await supabase.from('asist_jornadas')
    .select('*').eq('usuario_id', usuarioId).order('fecha', { ascending: false }).limit(limit);
  return (data ?? []) as AsistJornada[];
}

export async function getEventosJornada(jornadaId: string): Promise<AsistEvento[]> {
  const { data } = await supabase.from('asist_eventos')
    .select('id,tipo,origen,ocurrido_at,lat,lng,dentro_sede').eq('jornada_id', jornadaId).order('ocurrido_at');
  return (data ?? []) as AsistEvento[];
}

// ── Catálogos (lectura para todos los autenticados) ─────────────────────────
// Las sedes son las OFICINAS existentes; el horario es la JORNADA LABORAL global.
export async function getCatalogos(): Promise<{ razones: AsistRazonSocial[]; oficinas: AsistOficina[]; jornada: AsistJornadaConfig | null }> {
  const [rs, of, jo] = await Promise.all([
    supabase.from('asist_razones_sociales').select('*').order('nombre'),
    supabase.from('oficinas').select('id,nombre,activa,ubicacion_lat,ubicacion_lng').eq('activa', true).order('nombre'),
    supabase.from('configuracion_jornada').select('hora_inicio,hora_fin,horas_productivas_dia').limit(1).maybeSingle(),
  ]);
  return {
    razones: (rs.data ?? []) as AsistRazonSocial[],
    oficinas: (of.data ?? []) as AsistOficina[],
    jornada: (jo.data as AsistJornadaConfig) ?? null,
  };
}

// ── RRHH ───────────────────────────────────────────────────────────────────
export async function getPerfilDe(usuarioId: string): Promise<AsistPerfil | null> {
  const { data } = await supabase.from('asist_perfiles').select('*').eq('usuario_id', usuarioId).maybeSingle();
  return (data as AsistPerfil) ?? null;
}

export async function guardarPerfil(payload: {
  usuario_id: string; activo: boolean; razon_social_id: string | null; modalidad: Modalidad;
  sede_id: string | null; whatsapp_numero: string | null;
  requiere_ubicacion: boolean; radio_m: number; notas: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('asist_guardar_perfil', {
    p_usuario_id: payload.usuario_id,
    p_activo: payload.activo,
    p_razon_social_id: payload.razon_social_id,
    p_modalidad: payload.modalidad,
    p_sede_id: payload.sede_id,
    p_whatsapp_numero: payload.whatsapp_numero,
    p_requiere_ubicacion: payload.requiere_ubicacion,
    p_notas: payload.notas,
    p_radio_m: payload.radio_m,
  });
  if (error) return { ok: false, error: error.message };
  return (data as { ok: boolean; error?: string }) ?? { ok: false, error: 'VACIO' };
}

export interface EmpleadoAsist {
  id: string; nombre: string; apellidos: string; rol: string; puesto: string | null;
  oficina_id: string | null; activo: boolean;
  perfil: { activo: boolean; modalidad: Modalidad; dias_vacaciones_disponibles?: number } | null;
}

export async function listEmpleadosAsist(filtro = ''): Promise<EmpleadoAsist[]> {
  let q = supabase.from('usuarios')
    .select('id,nombre,apellidos,rol,puesto,oficina_id,activo, asist_perfiles(activo,modalidad,dias_vacaciones_disponibles)')
    .in('rol', ['Empleado', 'Gerente']).eq('activo', true).order('nombre').limit(500);
  if (filtro.trim()) q = q.or(`nombre.ilike.%${filtro}%,apellidos.ilike.%${filtro}%`);
  const { data } = await q;
  return (data ?? []).map((u: Record<string, unknown>) => {
    const p = Array.isArray(u.asist_perfiles) ? (u.asist_perfiles[0] as EmpleadoAsist['perfil']) : (u.asist_perfiles as EmpleadoAsist['perfil']);
    return {
      id: u.id as string, nombre: u.nombre as string, apellidos: u.apellidos as string,
      rol: u.rol as string, puesto: (u.puesto as string) ?? null, oficina_id: (u.oficina_id as string) ?? null,
      activo: u.activo as boolean, perfil: p ?? null,
    };
  });
}

export async function listIncidencias(estado?: string, limit = 100): Promise<AsistIncidencia[]> {
  let q = supabase.from('asist_incidencias')
    .select('*, usuarios!asist_incidencias_usuario_id_fkey(nombre,apellidos)')
    .order('created_at', { ascending: false }).limit(limit);
  if (estado) q = q.eq('estado', estado);
  const { data, error } = await q;
  if (error) {
    // Si el embed falla, vuelve sin join.
    const { data: d2 } = await supabase.from('asist_incidencias').select('*').order('created_at', { ascending: false }).limit(limit);
    return (d2 ?? []) as AsistIncidencia[];
  }
  return (data ?? []) as AsistIncidencia[];
}

export async function resolverIncidencia(id: string, estado: string, resolucion: string): Promise<boolean> {
  // resuelto_at lo fija el SERVIDOR vía trigger (hora autoritativa); no se envía desde el cliente.
  const { error } = await supabase.from('asist_incidencias')
    .update({ estado, resolucion }).eq('id', id);
  return !error;
}

export async function listJornadasRecientes(limit = 200): Promise<AsistJornada[]> {
  const { data } = await supabase.from('asist_jornadas')
    .select('*').order('entrada_at', { ascending: false }).limit(limit);
  return (data ?? []) as AsistJornada[];
}

// ── Utilidades de fecha/hora (zona México) ─────────────────────────────────
export function fechaMexicoISO(d = new Date()): string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(d); // YYYY-MM-DD
}

export function horaMexico(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

export function fechaLargaMexico(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export function modalidadLabel(m: Modalidad | string | null): string {
  const map: Record<string, string> = { fijo: 'Fijo', remoto: 'Remoto', hibrido: 'Híbrido' };
  return m ? (map[m] ?? m) : '—';
}

export function tiempoTranscurrido(desdeISO: string, ahoraMs: number = Date.now()): string {
  const min = Math.max(0, Math.floor((ahoraMs - new Date(desdeISO).getTime()) / 60000));
  const h = Math.floor(min / 60); const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

// ── Vacaciones (viven DENTRO del módulo de asistencia) ─────────────────────
// Saldo: asist_perfiles.dias_vacaciones_disponibles
// Solicitudes: asist_vacaciones_solicitudes (flujo Empleado → Gerente → RRHH)
export type VacEstado = 'pendiente' | 'preaprobado' | 'aprobado' | 'rechazado' | 'cancelado';

export interface AsistVacSolicitud {
  id: string; usuario_id: string; fecha_inicio: string; fecha_fin: string;
  dias_solicitados: number; motivo: string | null; estado: VacEstado;
  gerente_id: string | null; administrador_id: string | null;
  comentarios_gerente: string | null; comentarios_administrador: string | null;
  created_at: string; updated_at: string;
  usuarios?: { nombre: string; apellidos: string } | null;
}

export async function getSaldoVacacionesDe(usuarioId: string): Promise<number> {
  const { data } = await supabase.from('asist_perfiles')
    .select('dias_vacaciones_disponibles').eq('usuario_id', usuarioId).maybeSingle();
  return (data as { dias_vacaciones_disponibles: number } | null)?.dias_vacaciones_disponibles ?? 0;
}

/** Oficina del perfil del usuario (es la sede del marcaje). */
export async function getOficinaIdDe(usuarioId: string): Promise<string | null> {
  const { data } = await supabase.from('usuarios').select('oficina_id').eq('id', usuarioId).maybeSingle();
  return (data as { oficina_id: string | null } | null)?.oficina_id ?? null;
}

export async function getMisVacaciones(usuarioId: string, limit = 60): Promise<AsistVacSolicitud[]> {
  const { data } = await supabase.from('asist_vacaciones_solicitudes')
    .select('*').eq('usuario_id', usuarioId).order('created_at', { ascending: false }).limit(limit);
  return (data ?? []) as AsistVacSolicitud[];
}

export async function listVacacionesSolicitudes(estado?: VacEstado | ''): Promise<AsistVacSolicitud[]> {
  let q = supabase.from('asist_vacaciones_solicitudes')
    .select('*, usuarios!asist_vacaciones_solicitudes_usuario_id_fkey(nombre,apellidos)')
    .order('created_at', { ascending: false }).limit(300);
  if (estado) q = q.eq('estado', estado);
  const { data, error } = await q;
  if (error) {
    const { data: d2 } = await supabase.from('asist_vacaciones_solicitudes')
      .select('*').order('created_at', { ascending: false }).limit(300);
    return (d2 ?? []) as AsistVacSolicitud[];
  }
  return (data ?? []) as AsistVacSolicitud[];
}

export async function solicitarVacaciones(
  fechaInicio: string, fechaFin: string, motivo?: string,
): Promise<{ ok: boolean; error?: string; mensaje?: string; dias?: number }> {
  const { data, error } = await supabase.rpc('asist_vac_solicitar', {
    p_fecha_inicio: fechaInicio, p_fecha_fin: fechaFin, p_motivo: motivo || null,
  });
  if (error) return { ok: false, error: 'RPC', mensaje: error.message };
  return (data as { ok: boolean; error?: string; mensaje?: string; dias?: number }) ?? { ok: false, error: 'VACIO' };
}

export async function resolverVacacion(
  id: string, accion: 'preaprobar' | 'aprobar' | 'rechazar' | 'cancelar', comentario?: string,
): Promise<{ ok: boolean; error?: string; mensaje?: string }> {
  const { data, error } = await supabase.rpc('asist_vac_resolver', {
    p_id: id, p_accion: accion, p_comentario: comentario || null,
  });
  if (error) return { ok: false, error: 'RPC', mensaje: error.message };
  return (data as { ok: boolean; error?: string; mensaje?: string }) ?? { ok: false, error: 'VACIO' };
}

export async function guardarSaldoVacaciones(usuarioId: string, dias: number): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('asist_vac_guardar_saldo', { p_usuario_id: usuarioId, p_dias: dias });
  if (error) return { ok: false, error: error.message };
  return (data as { ok: boolean; error?: string }) ?? { ok: false, error: 'VACIO' };
}

export function vacEstadoLabel(e: VacEstado | string): string {
  const map: Record<string, string> = {
    pendiente: 'Pendiente', preaprobado: 'Preaprobado', aprobado: 'Aprobado',
    rechazado: 'Rechazado', cancelado: 'Cancelado',
  };
  return map[e] ?? e;
}

export function vacEstadoBadge(e: VacEstado | string): string {
  const map: Record<string, string> = {
    pendiente: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400',
    preaprobado: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
    aprobado: 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400',
    rechazado: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400',
    cancelado: 'bg-neutral-100 text-neutral-600 dark:bg-white/10 dark:text-white/50',
  };
  return map[e] ?? 'bg-neutral-100 text-neutral-600 dark:bg-white/10 dark:text-white/50';
}
