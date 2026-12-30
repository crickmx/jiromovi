import { supabase } from './supabase';
import type { PermisosSeleccionados } from '../components/eventos/SelectorPermisos';

export const PUBLICO_TODOS: PermisosSeleccionados = {
  visible_para_todos: true,
  roles: [],
  oficinas: [],
  usuarios: [],
};

export const publicoVacio = (p: PermisosSeleccionados) =>
  !p.visible_para_todos && !p.roles.length && !p.oficinas.length && !p.usuarios.length;

export async function leerPublico(eventoId: string, abierta: boolean): Promise<PermisosSeleccionados> {
  if (abierta) return PUBLICO_TODOS;
  const { data, error } = await supabase
    .from('aula_eventos_permisos')
    .select('rol, oficina_id, usuario_id')
    .eq('evento_id', eventoId);
  if (error) throw error;
  const unicos = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))];
  return {
    visible_para_todos: false,
    roles: unicos((data ?? []).map((f) => f.rol)),
    oficinas: unicos((data ?? []).map((f) => f.oficina_id)),
    usuarios: unicos((data ?? []).map((f) => f.usuario_id)),
  };
}

/** Reemplaza el público de la clase. `visible_para_todos` se guarda en el evento. */
export async function guardarPublico(eventoId: string, p: PermisosSeleccionados) {
  const borrado = await supabase.from('aula_eventos_permisos').delete().eq('evento_id', eventoId);
  if (borrado.error) throw borrado.error;
  if (p.visible_para_todos) return;
  const filas = [
    ...p.roles.map((rol) => ({ evento_id: eventoId, rol })),
    ...p.oficinas.map((oficina_id) => ({ evento_id: eventoId, oficina_id })),
    ...p.usuarios.map((usuario_id) => ({ evento_id: eventoId, usuario_id })),
  ];
  const { error } = await supabase.from('aula_eventos_permisos').insert(filas);
  if (error) throw error;
}
