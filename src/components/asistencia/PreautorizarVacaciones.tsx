import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  listVacacionesSolicitudes, resolverVacacion, fechaLargaMexico, type AsistVacSolicitud,
} from '@/lib/asistencia';

// Solicitudes pendientes de la oficina del gerente (la base solo le deja ver las suyas).
export function PreautorizarVacaciones({ usuarioId, className }: { usuarioId: string; className: string }) {
  const [rows, setRows] = useState<AsistVacSolicitud[]>([]);
  const [coment, setComent] = useState<Record<string, string>>({});
  const [proc, setProc] = useState<string | null>(null);
  const [error, setError] = useState('');

  const traer = useCallback(async () =>
    (await listVacacionesSolicitudes('pendiente')).filter(s => s.usuario_id !== usuarioId), [usuarioId]);

  useEffect(() => {
    let vivo = true;
    traer().then(r => { if (vivo) setRows(r); });
    return () => { vivo = false; };
  }, [traer]);

  const resolver = async (id: string, accion: 'preaprobar' | 'rechazar') => {
    setProc(id); setError('');
    const res = await resolverVacacion(id, accion, coment[id]);
    if (!res.ok) setError(res.mensaje ?? res.error ?? 'No se pudo procesar');
    setRows(await traer());
    setProc(null);
  };

  return (
    <div className={className}>
      <h3 className="text-lg font-semibold text-neutral-900 dark:text-white mb-4">Solicitudes de mi equipo por preautorizar</h3>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {rows.length === 0 && <p className="text-sm text-neutral-500 dark:text-white/55">No hay solicitudes pendientes.</p>}
      <div className="space-y-3">
        {rows.map(s => (
          <div key={s.id} className="rounded-xl border border-soft dark:border-white/10 p-4">
            <p className="font-medium text-neutral-900 dark:text-white">
              {s.usuarios ? `${s.usuarios.nombre} ${s.usuarios.apellidos}` : '—'}
            </p>
            <p className="text-xs text-neutral-500 dark:text-white/55 mt-0.5">
              {fechaLargaMexico(s.fecha_inicio + 'T12:00:00')} → {fechaLargaMexico(s.fecha_fin + 'T12:00:00')} · {s.dias_solicitados} día(s){s.motivo ? ` · ${s.motivo}` : ''}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={coment[s.id] ?? ''} onChange={e => setComent(c => ({ ...c, [s.id]: e.target.value }))}
                placeholder="Comentario (opcional)"
                className="flex-1 min-w-[180px] px-3 py-2 border border-neutral-300 dark:border-white/15 rounded-xl text-sm bg-surface-card dark:bg-white/5 text-neutral-900 dark:text-white"
              />
              <button onClick={() => resolver(s.id, 'preaprobar')} disabled={proc === s.id}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                <Check className="w-4 h-4" /> Preautorizar
              </button>
              <button onClick={() => resolver(s.id, 'rechazar')} disabled={proc === s.id}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                <X className="w-4 h-4" /> Rechazar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
