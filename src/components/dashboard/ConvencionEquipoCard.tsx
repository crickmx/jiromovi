import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useImpersonation } from '../../contexts/ImpersonationContext';

// Convención del Equipo: los mismos datos y el mismo Excel que la tarjeta del
// Inicio de Central de Producción (bonos: apps/metas/convencion_equipo.py).
// Gerencia ve sus agentes; despacho, con su gerencia; dirección regional,
// con despacho y gerencia; admin/corporativo, todo con su dirección.

const BONOS_URL = import.meta.env.VITE_BONOS_URL || 'http://localhost:8003';

interface Fila {
  vendedor: string;
  gerencia: string;
  despacho: string;
  direccion_regional: string;
  prima_pond: number;
  nivel: string;
  siguiente: string;
  falta: number;
  pct: number;
}

interface Datos {
  aplica: boolean;
  periodo: string;
  total: number;
  en_convencion: number;
  columnas: { key: 'gerencia' | 'despacho' | 'direccion_regional'; label: string }[];
  filas: Fila[];
}

function money(n: number): string {
  return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

function nivelChip(nivel: string) {
  if (nivel.includes('ORO'))
    return <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400">{nivel}</span>;
  if (nivel.includes('PLATA'))
    return <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-white/70">{nivel}</span>;
  return <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-neutral-100 text-neutral-500 dark:bg-white/8 dark:text-white/50">Aún no llega</span>;
}

async function pedir(verComo: string | null, xlsx = false): Promise<Response | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  const url = new URL('/accounts/api/convencion-equipo/', BONOS_URL);
  if (verComo) url.searchParams.set('as', verComo);
  if (xlsx) url.searchParams.set('formato', 'xlsx');
  return fetch(url.toString(), { headers: { Authorization: `Bearer ${session.access_token}` } });
}

export function ConvencionEquipoCard({ className }: { className?: string }) {
  const { isImpersonating, impersonatedUser } = useImpersonation();
  const verComo = isImpersonating ? impersonatedUser?.id ?? null : null;
  const [datos, setDatos] = useState<Datos | 'loading' | 'error'>('loading');
  const [bajando, setBajando] = useState(false);

  useEffect(() => {
    let activo = true;
    pedir(verComo)
      .then(r => (r && r.ok ? r.json() : null))
      .then(j => { if (activo) setDatos(j ?? 'error'); })
      .catch(() => { if (activo) setDatos('error'); });
    return () => { activo = false; };
  }, [verComo]);

  async function excel() {
    if (datos === 'loading' || datos === 'error') return;
    setBajando(true);
    try {
      const r = await pedir(verComo, true);
      if (!r || !r.ok) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = `convencion_equipo_${datos.periodo}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setBajando(false);
    }
  }

  if (datos === 'error') return null;
  if (datos !== 'loading' && !datos.aplica) return null;

  return (
    <div className={cn('rounded-2xl border border-soft dark:border-white/10 bg-surface-card dark:bg-neutral-900 p-4', className)}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Convención del Equipo</p>
          {datos === 'loading' ? (
            <div className="animate-pulse h-5 w-40 rounded bg-neutral-200 dark:bg-white/10 mt-1" />
          ) : (
            <p className="text-base font-bold text-[#1B3A6B] dark:text-white mt-0.5">
              {datos.en_convencion}{' '}
              <span className="font-normal text-sm text-neutral-500">de {datos.total} agentes ya en convención ({datos.periodo})</span>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={excel}
          disabled={datos === 'loading' || bajando}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-white/15 text-[12px] font-semibold text-neutral-700 dark:text-white/80 hover:bg-neutral-50 dark:hover:bg-white/5 disabled:opacity-50"
          title="Todos los agentes en Excel"
        >
          <Download className="w-3.5 h-3.5" /> {bajando ? 'Bajando…' : 'Excel'}
        </button>
      </div>
      <p className="text-[11px] text-neutral-500 mb-2">Prima de convenio ponderada, de mayor a menor</p>

      {datos === 'loading' ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map(i => <div key={i} className="animate-pulse h-12 rounded-lg bg-neutral-200 dark:bg-white/10" />)}
        </div>
      ) : datos.filas.length === 0 ? (
        <p className="text-sm text-neutral-500 text-center py-4">Sin producción de agentes este año</p>
      ) : (
        // ~5 agentes visibles; el resto con scroll
        <div className="max-h-[350px] overflow-y-auto divide-y divide-neutral-100 dark:divide-white/5 pr-1">
          {datos.filas.map(f => {
            const ubic = datos.columnas
              .map(c => (f[c.key] ? `${c.label}: ${f[c.key]}` : c.key === 'gerencia' ? 'Sin gerencia' : ''))
              .filter(Boolean)
              .join(' · ');
            return (
              <div key={f.vendedor} className="flex items-center gap-2 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-neutral-900 dark:text-white truncate" title={f.vendedor}>{f.vendedor}</p>
                  {ubic && <p className="text-[11px] text-neutral-500 truncate" title={ubic}>{ubic}</p>}
                  <p className="text-[11px] text-neutral-500">
                    {money(f.prima_pond)} ·{' '}
                    {f.siguiente ? (
                      <>Le falta <strong className="text-[#1B3A6B] dark:text-sky-300">{money(f.falta)}</strong> para {f.siguiente}</>
                    ) : (
                      <span className="font-semibold text-emerald-600">🏆 Nivel máximo</span>
                    )}
                  </p>
                </div>
                <div className="w-24 shrink-0 text-right">
                  {nivelChip(f.nivel)}
                  <div className="h-1 rounded-full bg-indigo-100 dark:bg-indigo-950/30 overflow-hidden mt-1.5">
                    <div className="h-full rounded-full bg-[#1B3A6B] dark:bg-sky-400" style={{ width: `${Math.min(100, f.pct)}%` }} />
                  </div>
                  <p className="text-[10.5px] text-[#1B3A6B] dark:text-sky-300 mt-0.5">{Math.round(f.pct)}%</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
