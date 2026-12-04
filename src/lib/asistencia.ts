// Control de Asistencia — capa de acceso a datos y utilidades.
// Tipos y helpers viven aquí (no en las páginas) para respetar
// react-refresh/only-export-components.
import { supabase } from '@/lib/supabase';

export type Modalidad = 'fijo' | 'remoto' | 'hibrido';

export interface AsistRazonSocial {
  id: string; nombre: string; rfc: string | null; oficina_id: string | null; activa: boolean;
}
export interface AsistSede {
  id: string; nombre: string; direccion: string | null; lat: number | null; lng: number | null;
  radio_m: number; razon_social_id: string | null; activa: boolean;
}
export interface AsistHorario {
  id: string; nombre: string; tipo_jornada: string;
  hora_entrada: string; hora_salida: string; tolerancia_min: number; descanso_min: number;
  dias_semana: number[]; vigencia_desde: string; vigencia_hasta: string | null; activo: boolean;
}
export interface AsistPerfil {
  usuario_id: string; activo: boolean; razon_social_id: string | null; modalidad: Modalidad;
  sede_id: string | null; horario_id: string | null; whatsapp_numero: string | null;
  requiere_ubicacion: boolean; notas: string | null; updated_at?: string;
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
export async function getCatalogos(): Promise<{ razones: AsistRazonSocial[]; sedes: AsistSede[]; horarios: AsistHorario[] }> {
  const [rs, se, ho] = await Promise.all([
    supabase.from('asist_razones_sociales').select('*').order('nombre'),
    supabase.from('asist_sedes').select('*').order('nombre'),
    supabase.from('asist_horarios').select('*').order('nombre'),
  ]);
  return {
    razones: (rs.data ?? []) as AsistRazonSocial[],
    sedes: (se.data ?? []) as AsistSede[],
    horarios: (ho.data ?? []) as AsistHorario[],
  };
}

// ── RRHH ───────────────────────────────────────────────────────────────────
export async function getPerfilDe(usuarioId: string): Promise<AsistPerfil | null> {
  const { data } = await supabase.from('asist_perfiles').select('*').eq('usuario_id', usuarioId).maybeSingle();
  return (data as AsistPerfil) ?? null;
}

export async function guardarPerfil(payload: {
  usuario_id: string; activo: boolean; razon_social_id: string | null; modalidad: Modalidad;
  sede_id: string | null; horario_id: string | null; whatsapp_numero: string | null;
  requiere_ubicacion: boolean; notas: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('asist_guardar_perfil', {
    p_usuario_id: payload.usuario_id,
    p_activo: payload.activo,
    p_razon_social_id: payload.razon_social_id,
    p_modalidad: payload.modalidad,
    p_sede_id: payload.sede_id,
    p_horario_id: payload.horario_id,
    p_whatsapp_numero: payload.whatsapp_numero,
    p_requiere_ubicacion: payload.requiere_ubicacion,
    p_notas: payload.notas,
  });
  if (error) return { ok: false, error: error.message };
  return (data as { ok: boolean; error?: string }) ?? { ok: false, error: 'VACIO' };
}

export interface EmpleadoAsist {
  id: string; nombre: string; apellidos: string; rol: string; puesto: string | null;
  oficina_id: string | null; activo: boolean;
  perfil: { activo: boolean; modalidad: Modalidad } | null;
}

export async function listEmpleadosAsist(filtro = ''): Promise<EmpleadoAsist[]> {
  let q = supabase.from('usuarios')
    .select('id,nombre,apellidos,rol,puesto,oficina_id,activo, asist_perfiles(activo,modalidad)')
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
  const { error } = await supabase.from('asist_incidencias')
    .update({ estado, resolucion, resuelto_at: new Date().toISOString() }).eq('id', id);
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

export function tiempoTranscurrido(desdeISO: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(desdeISO).getTime()) / 60000));
  const h = Math.floor(min / 60); const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
