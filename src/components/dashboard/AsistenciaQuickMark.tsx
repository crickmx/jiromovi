import { useEffect, useState } from 'react';
import { LogIn, LogOut, Loader as Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  getMiPerfil, getEstadoHoy, marcar, obtenerUbicacion, getDesfaseServidor, horaMexico, tiempoTranscurrido,
  type AsistPerfil, type AsistJornada, type Coordenada,
} from '@/lib/asistencia';

/**
 * Atajo de marcaje para el dashboard: si el usuario tiene el Control de Asistencia
 * activo, muestra un botón «Registrar entrada / salida» junto a su nombre. Sin
 * perfil activo no renderiza nada.
 */
export default function AsistenciaQuickMark({ usuarioId }: { usuarioId: string }) {
  const [loading, setLoading] = useState(true);
  const [perfil, setPerfil] = useState<AsistPerfil | null>(null);
  const [abierta, setAbierta] = useState<AsistJornada | null>(null);
  const [marcando, setMarcando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [desfase, setDesfase] = useState(0);
  const [ahoraMs, setAhoraMs] = useState<number>(() => Date.now()); // reloj (hora del servidor) para "tiempo transcurrido"

  const cargar = async () => {
    const [p, estado] = await Promise.all([getMiPerfil(), getEstadoHoy(usuarioId)]);
    setPerfil(p);
    setAbierta(estado.abierta);
    setLoading(false);
  };

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [p, estado, df] = await Promise.all([getMiPerfil(), getEstadoHoy(usuarioId), getDesfaseServidor()]);
      if (!vivo) return;
      setPerfil(p);
      setAbierta(estado.abierta);
      setDesfase(df);
      setLoading(false);
    })();
    return () => { vivo = false; };
  }, [usuarioId]);

  useEffect(() => {
    const id = setInterval(() => setAhoraMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  if (loading || !perfil || !perfil.activo) return null;

  const registrar = async (tipo: 'entrada' | 'salida') => {
    setMarcando(true);
    setAviso(null);
    // La geolocalización se registra SIEMPRE al marcar (la valida el servidor).
    const coords: Coordenada | null = await obtenerUbicacion();
    if (!coords && perfil.requiere_ubicacion && perfil.modalidad !== 'remoto') {
      setMarcando(false);
      setAviso({ ok: false, texto: 'Permite tu ubicación para registrar la marca.' });
      setTimeout(() => setAviso(null), 7000);
      return;
    }
    const res = await marcar(tipo, coords);
    setMarcando(false);
    setAviso({ ok: !!res.ok, texto: res.mensaje ?? res.error ?? '' });
    await cargar();
    setTimeout(() => setAviso(null), 7000);
  };

  const hayJornada = !!abierta;
  const Icon = marcando ? Loader2 : hayJornada ? LogOut : LogIn;

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => registrar(hayJornada ? 'salida' : 'entrada')}
        disabled={marcando}
        title="Control de Asistencia"
        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-colors disabled:opacity-60 ${
          hayJornada
            ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/20'
            : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20'
        }`}
      >
        <Icon className={`w-4 h-4 ${marcando ? 'animate-spin' : ''}`} />
        {marcando ? 'Registrando…' : hayJornada ? 'Registrar salida' : 'Registrar entrada'}
      </button>

      {hayJornada && abierta?.entrada_at && (
        <span className="text-[11px] font-medium text-neutral-500 dark:text-white/55 pl-1">
          Entrada {horaMexico(abierta.entrada_at)} · {tiempoTranscurrido(abierta.entrada_at, ahoraMs + desfase)}
        </span>
      )}
      {aviso && (
        <span className={`text-[11px] font-medium pl-1 inline-flex items-center gap-1 ${aviso.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
          {aviso.ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
          {aviso.texto}
        </span>
      )}
    </div>
  );
}
