import { useEffect, useState } from 'react';
import { X, ArrowRightLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { colorDeClasificacion } from '../../lib/estatusClasificacion';

interface Opcion { slug: string; label: string; clasificacion?: string | null }
export interface EstatusElegido { campoId: string; slug: string; label: string; color: string }

interface Props {
  destino: 'atencion' | 'proceso';
  folio: string;
  tipoTramite: string;
  onConfirm: (comentario: string, estatus: EstatusElegido | null) => Promise<void>;
  onClose: () => void;
}

// Comentario obligatorio al mover un trámite a mano entre "En Proceso" y "Requiere
// Atención" — queda en los comentarios del trámite (y por el trigger existente en
// ticket_comentarios, también actualiza ultima_accion_por automáticamente).
export function ConfirmarMovimientoKanbanModal({ destino, folio, tipoTramite, onConfirm, onClose }: Props) {
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  // Pasar a "En proceso" exige elegir el estatus a mano (sin valor por omisión).
  const pideEstatus = destino === 'proceso';
  const [cargando, setCargando] = useState(pideEstatus);
  const [campoId, setCampoId] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<Opcion[]>([]);
  const [slug, setSlug] = useState('');

  useEffect(() => {
    if (!pideEstatus) return;
    let vivo = true;
    (async () => {
      const { data: tipo, error: e1 } = await supabase
        .from('ticket_tipos').select('id').eq('value', tipoTramite).maybeSingle();
      const { data: campo, error: e2 } = tipo
        ? await supabase.from('tramite_tipo_campos').select('id, config')
            .eq('tramite_tipo_id', tipo.id).eq('tipo', 'estatus').eq('activo', true).maybeSingle()
        : { data: null, error: null };
      if (!vivo) return;
      if (e1 || e2) { setError('No se pudieron cargar los estatus. Cierra e inténtalo de nuevo.'); return; }
      // Los de cierre no van aquí: para eso está la columna "Terminados".
      setOpciones(((campo?.config?.opciones ?? []) as Opcion[]).filter(o => o.clasificacion !== 'terminacion'));
      setCampoId(campo?.id ?? null);
      setCargando(false);
    })();
    return () => { vivo = false; };
  }, [pideEstatus, tipoTramite]);

  // Un tipo sin campo de estatus no tiene qué elegir: basta el comentario.
  const listo = !cargando && !!comentario.trim() && (opciones.length === 0 || !!slug);

  const handleConfirmar = async () => {
    if (!listo) return;
    setEnviando(true);
    setError('');
    const opcion = opciones.find(o => o.slug === slug);
    try {
      await onConfirm(comentario.trim(), opcion && campoId
        ? { campoId, slug: opcion.slug, label: opcion.label, color: colorDeClasificacion(opcion.clasificacion) }
        : null);
    } catch {
      setError('No se pudo mover el trámite. Inténtalo de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
      <div className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-neutral-100 dark:border-white/10">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5 text-accent" />
            <p className="text-base font-semibold text-neutral-900 dark:text-white">
              Mover {folio} a "{destino === 'atencion' ? 'Requiere atención' : 'En proceso'}"
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          {pideEstatus && opciones.length > 0 && (
            <label className="block text-sm font-medium text-neutral-700 dark:text-white/70">
              Nuevo estatus (obligatorio)
              <select
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-neutral-300 dark:border-white/10 rounded-xl text-sm focus:ring-2 focus:ring-accent focus:outline-none bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white"
              >
                <option value="" disabled>Elige un estatus…</option>
                {opciones.map(o => <option key={o.slug} value={o.slug}>{o.label}</option>)}
              </select>
            </label>
          )}
          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-white/70 mb-1">
              Comentario (obligatorio)
            </label>
            <textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value.slice(0, 500))}
              rows={3}
              maxLength={500}
              autoFocus
              placeholder="¿Por qué se mueve este trámite?"
              className="w-full px-3 py-2 border border-neutral-300 dark:border-white/10 rounded-xl text-sm focus:ring-2 focus:ring-accent focus:outline-none resize-none bg-white dark:bg-white/5 text-neutral-900 dark:text-white"
            />
          </div>
          <button
            onClick={handleConfirmar}
            disabled={enviando || !listo}
            className="w-full px-4 py-2 bg-accent text-white rounded-xl text-sm font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
          >
            {enviando ? 'Moviendo...' : 'Confirmar'}
          </button>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
      </div>
    </div>
  );
}
