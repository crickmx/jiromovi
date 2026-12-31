import { Flag, Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMiResumen, type ConvencionStep } from '@/lib/useMiResumen';
import { useMoviAuth } from '../../contexts/MoviAuthContext';
import { ConvencionEquipoCard } from './ConvencionEquipoCard';

function money(n: number): string {
  return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
}

function Sk({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-neutral-200 dark:bg-white/10', className)} />;
}

function nivelBadge(nivel: string): { emoji: string; cls: string } {
  if (nivel.includes('ORO')) return { emoji: '🥇', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-400' };
  if (nivel.includes('PLATA')) return { emoji: '🥈', cls: 'bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-300' };
  return { emoji: '⭐', cls: 'bg-sky-100 text-sky-900 dark:bg-sky-950/40 dark:text-sky-400' };
}

// ── Mi Convención (vendedor) ──────────────────────────────────────────────

function StepperStep({ step }: { step: ConvencionStep }) {
  const barColor = step.status === 'done' ? 'bg-emerald-500' : step.status === 'active' ? 'bg-sky-600' : 'bg-neutral-200 dark:bg-white/10';
  const textColor = step.status === 'done' ? 'text-emerald-600' : step.status === 'active' ? 'text-sky-600 font-bold' : 'text-neutral-500';
  const icon = step.status === 'done' ? '✓' : step.status === 'active' ? '●' : '○';
  return (
    <div className="flex-1 min-w-[60px] text-center">
      <div className={cn('h-1.5 rounded-full mb-1', barColor)} />
      <p className={cn('text-[11px] truncate', textColor)}>{icon} {step.name}</p>
    </div>
  );
}

function MiConvencionCard() {
  const data = useMiResumen();
  if (data === 'loading' || data === 'error' || !data.vinculado || data.aplica === false) return null;
  const c = data.convencion;
  if (!c) return null;

  const titulo = c.nivel === 'NO CONVENCIONISTA' ? 'META PARA CONVENCIÓN' : c.maximo ? '¡CONVENCIÓN GANADA!' : c.nivel;
  const tituloColor = c.nivel === 'NO CONVENCIONISTA' ? 'text-sky-700' : c.maximo ? 'text-amber-600' : c.nivel.includes('ORO') ? 'text-amber-700' : c.nivel.includes('PLATA') ? 'text-neutral-600' : 'text-[#1B3A6B]';

  const badge = c.nivel === 'NO CONVENCIONISTA'
    ? { txt: '🌴 En camino', cls: 'bg-sky-100 text-sky-700' }
    : c.maximo
    ? { txt: '✈️ Ganada', cls: 'bg-amber-100 text-amber-900' }
    : { txt: `${nivelBadge(c.nivel).emoji} ${c.nivel}`, cls: nivelBadge(c.nivel).cls };

  return (
    <div className="rounded-2xl border border-soft dark:border-white/10 bg-surface-card dark:bg-neutral-900 overflow-hidden">
      <div className="p-4 pb-2">
        <div className="flex items-start justify-between mb-3 gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Mi Convención</p>
            <p className={cn('text-lg font-extrabold mt-0.5', tituloColor)}>{titulo}</p>
            {c.prima_acum > 0 && (
              <p className="text-[11px] text-neutral-500 mt-1">
                Prima convenio acumulada: <strong>{money(c.prima_acum)}</strong>
              </p>
            )}
          </div>
          <span className={cn('shrink-0 px-2.5 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap', badge.cls)}>{badge.txt}</span>
        </div>

        {c.steps.length > 0 && (
          <div className="flex gap-1 mb-3 overflow-x-auto pb-0.5">
            {c.steps.map(s => <StepperStep key={s.name} step={s} />)}
          </div>
        )}

        {c.maximo ? (
          <div className="flex items-center gap-2 rounded-xl p-2.5 bg-amber-50 dark:bg-amber-950/20 border-l-[3px] border-amber-500">
            <Star className="w-4 h-4 text-amber-500 shrink-0" />
            <p className="text-[13px] font-bold text-amber-800 dark:text-amber-400">¡Nivel de convención máximo!</p>
          </div>
        ) : c.siguiente && (
          <>
            <div className="flex items-center gap-2 rounded-xl p-2.5 bg-sky-50 dark:bg-sky-950/20 border-l-[3px] border-sky-500">
              <Flag className="w-4 h-4 text-sky-500 shrink-0" />
              <div>
                <p className="text-[11px] text-neutral-500">Falta para {c.siguiente}</p>
                <p className="text-base font-extrabold text-sky-700 dark:text-sky-400">{money(c.falta)}</p>
              </div>
            </div>
            <div className="mt-2">
              <div className="h-1.5 rounded-full bg-sky-100 dark:bg-sky-950/30 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-sky-600 to-sky-400" style={{ width: `${c.pct}%` }} />
              </div>
              <p className="text-right text-[11px] font-semibold text-sky-700 mt-1">{Math.round(c.pct)}% hacia {c.siguiente}</p>
            </div>
            <p className="mt-2 text-[12px] text-neutral-500 italic">{c.msg}</p>
          </>
        )}
      </div>

      <div
        className="relative h-[72px] overflow-hidden"
        style={{ background: 'linear-gradient(160deg,#0c4a6e 0%,#0369a1 30%,#38bdf8 65%,#fde68a 100%)' }}
      >
        <div className="absolute bottom-0 left-0 right-0 h-[50px] flex items-center justify-between px-4 pb-1.5">
          <span className="text-2xl leading-none">🌴</span>
          <div className="text-center leading-tight">
            <p className="text-[10.5px] font-semibold uppercase tracking-widest text-white/75">¡tu próximo destino!</p>
            <p className="text-[13px] font-extrabold uppercase tracking-wide text-white">
              Convención {new Date().getFullYear()}
            </p>
          </div>
          <span className="text-2xl leading-none">✈️</span>
        </div>
      </div>
    </div>
  );
}

// ── Wrapper: elige la vista según el rol ──────────────────────────────────

export function ConvencionCard() {
  const data = useMiResumen();
  const { usuario } = useMoviAuth();

  if (data === 'loading') {
    return (
      <div className="rounded-2xl border border-soft dark:border-white/10 bg-surface-card dark:bg-neutral-900 p-4">
        <Sk className="h-5 w-32 mb-4" />
        <Sk className="h-16" />
      </div>
    );
  }

  if (data === 'error' || !data.vinculado || data.aplica === false) return null;

  if (data.role === 'vendedor') return <MiConvencionCard />;
  // Gerente y Administrador ya la ven en sus secciones del Dashboard
  if (usuario?.rol === 'Gerente' || usuario?.rol === 'Administrador') return null;
  return <ConvencionEquipoCard />;
}
