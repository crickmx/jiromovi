import { useEffect, useState } from 'react';
import { Loader as Loader2, Save, Fingerprint, Clock, TreePalm as Palmtree, Phone } from 'lucide-react';
import {
  getCatalogos, getPerfilDe, guardarPerfil, getSaldoVacacionesDe, guardarSaldoVacaciones, getOficinaIdDe, getCelularLaboralDe,
  type AsistRazonSocial, type AsistOficina, type AsistJornadaConfig, type Modalidad,
} from '@/lib/asistencia';

interface Props {
  usuarioId: string;
  /** Se llama tras guardar con éxito (p. ej. para refrescar el estado del padre). */
  onSaved?: () => void;
}

/**
 * Pestaña "Asistencia" del expediente de un usuario (RH/Admin).
 * Configura su perfil de asistencias y activa/desactiva el módulo para él.
 */
export default function PerfilAsistenciaTab({ usuarioId, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [razones, setRazones] = useState<AsistRazonSocial[]>([]);
  const [oficinas, setOficinas] = useState<AsistOficina[]>([]);
  const [jornada, setJornada] = useState<AsistJornadaConfig | null>(null);

  const [activo, setActivo] = useState(false);
  const [razonSocialId, setRazonSocialId] = useState<string>('');
  const [modalidad, setModalidad] = useState<Modalidad>('fijo');
  const [sedeId, setSedeId] = useState<string>('');
  const [celularLaboral, setCelularLaboral] = useState('');
  const [requiereUbicacion, setRequiereUbicacion] = useState(true);
  const [radio, setRadio] = useState('150');
  const [notas, setNotas] = useState('');

  const [saldoVac, setSaldoVac] = useState('0');
  const [guardandoSaldo, setGuardandoSaldo] = useState(false);
  const [msgSaldo, setMsgSaldo] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [cat, perfil, saldo, oficinaId, celular] = await Promise.all([
        getCatalogos(), getPerfilDe(usuarioId), getSaldoVacacionesDe(usuarioId), getOficinaIdDe(usuarioId), getCelularLaboralDe(usuarioId),
      ]);
      if (!vivo) return;
      setRazones(cat.razones); setOficinas(cat.oficinas); setJornada(cat.jornada);
      setSaldoVac(String(saldo));
      setCelularLaboral(celular ?? '');
      if (perfil) {
        setActivo(perfil.activo);
        setRazonSocialId(perfil.razon_social_id ?? '');
        setModalidad(perfil.modalidad);
        setRequiereUbicacion(perfil.requiere_ubicacion);
        setRadio(String(perfil.radio_m ?? 150));
        setNotas(perfil.notas ?? '');
      }
      // La sede por defecto es la oficina del perfil del usuario (usuarios.oficina_id).
      setSedeId(perfil?.sede_id ?? oficinaId ?? '');
      setLoading(false);
    })();
    return () => { vivo = false; };
  }, [usuarioId]);

  const guardar = async () => {
    if (activo && !razonSocialId) { setMsg({ tipo: 'error', texto: 'Elige una razón social empleadora' }); return; }
    setSaving(true);
    const res = await guardarPerfil({
      usuario_id: usuarioId, activo,
      razon_social_id: razonSocialId || null, modalidad,
      sede_id: modalidad === 'remoto' ? null : (sedeId || null),
      // El WhatsApp de asistencia se deriva del celular laboral del usuario;
      // no se guarda un número aparte (el RPC resuelve por celular_laboral).
      whatsapp_numero: null,
      requiere_ubicacion: modalidad === 'remoto' ? false : requiereUbicacion,
      radio_m: Number(radio) || 150,
      notas: notas || null,
    });
    setSaving(false);
    if (!res.ok) { setMsg({ tipo: 'error', texto: 'No se pudo guardar: ' + (res.error ?? 'error') }); return; }
    setMsg({ tipo: 'ok', texto: activo ? 'Perfil guardado y módulo activado para este usuario.' : 'Perfil guardado (módulo desactivado).' });
    onSaved?.();
  };

  const guardarVacaciones = async () => {
    setGuardandoSaldo(true); setMsgSaldo(null);
    const res = await guardarSaldoVacaciones(usuarioId, Number(saldoVac) || 0);
    setGuardandoSaldo(false);
    if (!res.ok) { setMsgSaldo({ tipo: 'error', texto: 'No se pudo guardar: ' + (res.error ?? 'error') }); return; }
    setMsgSaldo({ tipo: 'ok', texto: 'Días de vacaciones actualizados.' });
    onSaved?.();
  };

  const inputCls = 'w-full px-3 py-2 border border-neutral-300 dark:border-white/15 rounded-xl text-sm bg-surface-card dark:bg-white/5 text-neutral-900 dark:text-white focus:ring-2 focus:ring-accent/40 focus:outline-none';
  const labelCls = 'block text-sm font-medium text-neutral-700 dark:text-white/70 mb-1.5';

  if (loading) {
    return <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60 py-10"><Loader2 className="w-4 h-4 animate-spin" /> Cargando perfil de asistencias…</div>;
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-soft dark:border-white/10 bg-neutral-50 dark:bg-white/5">
        <div className="flex items-start gap-3">
          <Fingerprint className="w-5 h-5 text-accent mt-0.5" />
          <div>
            <p className="font-medium text-neutral-900 dark:text-white">Control de Asistencia</p>
            <p className="text-sm text-neutral-500 dark:text-white/60">
              Al activarlo, este usuario verá el módulo <strong>Control de Asistencia</strong> para marcar su entrada y salida.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActivo(v => !v)}
          className={`shrink-0 relative w-11 h-6 rounded-full transition ${activo ? 'bg-accent' : 'bg-neutral-300 dark:bg-white/20'}`}
          aria-pressed={activo}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${activo ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>

      <div className={activo ? 'space-y-5' : 'space-y-5 opacity-50 pointer-events-none'}>
        <div>
          <label className={labelCls}>Razón social empleadora</label>
          <select className={inputCls} value={razonSocialId} onChange={e => setRazonSocialId(e.target.value)}>
            <option value="">— Selecciona —</option>
            {razones.filter(r => r.activa).map(r => <option key={r.id} value={r.id}>{r.nombre}{r.rfc ? ` · ${r.rfc}` : ''}</option>)}
          </select>
          {razones.length === 0 && <p className="mt-1 text-xs text-amber-600">No hay razones sociales. Créalas en el panel de RRHH → Catálogos.</p>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Modalidad</label>
            <select className={inputCls} value={modalidad} onChange={e => setModalidad(e.target.value as Modalidad)}>
              <option value="fijo">Fijo (en sede)</option>
              <option value="remoto">Remoto</option>
              <option value="hibrido">Híbrido</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Jornada laboral</label>
            <div className={`${inputCls} flex items-center gap-2 text-neutral-600 dark:text-white/70`}>
              <Clock className="w-4 h-4 text-accent" />
              {jornada
                ? `${jornada.hora_inicio.slice(0, 5)}–${jornada.hora_fin.slice(0, 5)} · ${jornada.horas_productivas_dia} h`
                : 'Sin configurar'}
            </div>
            <p className="mt-1 text-xs text-neutral-500 dark:text-white/55">
              Se toma de <a href="/admin/config-jornada" target="_blank" rel="noopener noreferrer" className="text-accent underline">Jornada Laboral</a> y los días no hábiles de <a href="/admin/dias-no-habiles" target="_blank" rel="noopener noreferrer" className="text-accent underline">Días No Hábiles</a>.
            </p>
          </div>
        </div>

        {modalidad !== 'remoto' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className={labelCls}>Sede (oficina)</label>
              <select className={inputCls} value={sedeId} onChange={e => setSedeId(e.target.value)}>
                <option value="">— Sin sede —</option>
                {oficinas.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.nombre}{o.ubicacion_lat == null ? ' · sin ubicación' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Radio (m)</label>
              <input className={inputCls} type="number" min={20} value={radio} onChange={e => setRadio(e.target.value)} />
            </div>
          </div>
        )}

        <div>
          <label className={labelCls}>WhatsApp para marcar asistencia</label>
          <div className={`${inputCls} flex items-center gap-2 text-neutral-600 dark:text-white/70`}>
            <Phone className="w-4 h-4 text-accent" />
            {celularLaboral || 'Sin celular laboral en el perfil del usuario'}
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-white/55">
            Se toma del <strong>celular laboral</strong> del usuario; no se captura aquí. Para cambiarlo, edítalo en su perfil.
          </p>
        </div>

        {modalidad !== 'remoto' && (
          <label className="flex items-center gap-3 text-sm text-neutral-700 dark:text-white/70">
            <input type="checkbox" checked={requiereUbicacion} onChange={e => setRequiereUbicacion(e.target.checked)} className="rounded" />
            Pedir ubicación al marcar (compara contra la sede)
          </label>
        )}

        <div>
          <label className={labelCls}>Notas internas</label>
          <textarea className={inputCls} rows={2} value={notas} onChange={e => setNotas(e.target.value)} />
        </div>
      </div>

      {/* Vacaciones — saldo dentro del mismo expediente laboral del módulo */}
      <div className="rounded-xl border border-soft dark:border-white/10 bg-neutral-50 dark:bg-white/5 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Palmtree className="w-4 h-4 text-accent" />
          <p className="font-medium text-neutral-900 dark:text-white">Vacaciones</p>
        </div>
        <p className="text-sm text-neutral-500 dark:text-white/60">
          Días disponibles del empleado. Las solicitudes y aprobaciones se gestionan en
          <span className="font-medium"> Asistencia · RRHH → Vacaciones</span>.
        </p>
        <div className="flex items-end gap-3">
          <div>
            <label className={labelCls}>Días disponibles</label>
            <input className={inputCls} type="number" min={0} max={365} value={saldoVac} onChange={e => setSaldoVac(e.target.value)} />
          </div>
          <button
            type="button"
            onClick={guardarVacaciones}
            disabled={guardandoSaldo}
            className="flex items-center gap-2 px-4 py-2 border border-accent text-accent-ink rounded-xl text-sm font-medium hover:bg-accent/5 disabled:opacity-60 transition-colors"
          >
            {guardandoSaldo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {guardandoSaldo ? 'Guardando…' : 'Guardar días'}
          </button>
        </div>
        {msgSaldo && (
          <div className={`px-4 py-2 rounded-lg text-sm font-medium ${msgSaldo.tipo === 'ok' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            {msgSaldo.texto}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={guardar}
        disabled={saving}
        className="flex items-center gap-2 px-5 py-2.5 bg-accent text-accent-foreground rounded-xl text-sm font-medium hover:bg-accent-hover disabled:opacity-60 transition-colors"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        {saving ? 'Guardando…' : 'Guardar perfil de asistencias'}
      </button>

      {msg && (
        <div className={`px-4 py-3 rounded-xl text-sm font-medium ${msg.tipo === 'ok' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.texto}
        </div>
      )}
    </div>
  );
}
