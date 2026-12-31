import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/ui/page-header';
import { useMoviAuth } from '@/contexts/MoviAuthContext';
import { Fingerprint, LogIn, LogOut, Loader as Loader2, MapPin, Clock, AlertTriangle, Settings2, Calendar, TreePalm as Palmtree } from 'lucide-react';
import {
  getMiPerfil, getEstadoHoy, marcar, getMiHistorial, obtenerUbicacion, getDesfaseServidor, horaServidorTexto,
  getCatalogos, horaMexico, fechaLargaMexico, modalidadLabel, tiempoTranscurrido, getOficinaIdDe,
  getSaldoVacacionesDe, getMisVacaciones, solicitarVacaciones, vacEstadoLabel, vacEstadoBadge,
  type AsistPerfil, type AsistJornada, type MarcajeResult, type Coordenada, type AsistVacSolicitud,
} from '@/lib/asistencia';
import { esDiaHabil } from '@/lib/diasHabiles';
import { PreautorizarVacaciones } from '@/components/asistencia/PreautorizarVacaciones';

export default function Asistencia() {
  const { usuario } = useMoviAuth();
  const navigate = useNavigate();
  const usuarioId = usuario?.id ?? null;

  const [loading, setLoading] = useState(true);
  const [perfil, setPerfil] = useState<AsistPerfil | null>(null);
  const [resumen, setResumen] = useState<{ razon: string | null; sede: string | null; horario: string | null }>({ razon: null, sede: null, horario: null });
  const [abierta, setAbierta] = useState<AsistJornada | null>(null);
  const [historial, setHistorial] = useState<AsistJornada[]>([]);
  const [marcando, setMarcando] = useState(false);
  const [aviso, setAviso] = useState<MarcajeResult | null>(null);
  const [hoyLaboral, setHoyLaboral] = useState<boolean | null>(null);
  const [oficinaId, setOficinaId] = useState<string | null>(null);
  const [desfase, setDesfase] = useState(0);
  const [ahoraMs, setAhoraMs] = useState<number>(() => Date.now());

  const [vistaElegida, setVista] = useState<'jornada' | 'vacaciones' | null>(
    () => (new URLSearchParams(window.location.search).get('vista') === 'vacaciones' ? 'vacaciones' : null));
  const [saldo, setSaldo] = useState(0);
  const [misVac, setMisVac] = useState<AsistVacSolicitud[]>([]);
  const [vacForm, setVacForm] = useState({ fecha_inicio: '', fecha_fin: '', motivo: '' });
  const [enviandoVac, setEnviandoVac] = useState(false);
  const [vacMsg, setVacMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const recargarVacaciones = async () => {
    if (!usuarioId) return;
    const [s, mv] = await Promise.all([getSaldoVacacionesDe(usuarioId), getMisVacaciones(usuarioId)]);
    setSaldo(s); setMisVac(mv);
  };

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!usuarioId) return;
      const [s, mv] = await Promise.all([getSaldoVacacionesDe(usuarioId), getMisVacaciones(usuarioId)]);
      if (!vivo) return;
      setSaldo(s); setMisVac(mv);
    })();
    return () => { vivo = false; };
  }, [usuarioId]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!usuarioId) { if (vivo) setLoading(false); return; }
      const [p, estado, hist, ofi, df] = await Promise.all([
        getMiPerfil(), getEstadoHoy(usuarioId), getMiHistorial(usuarioId, 30), getOficinaIdDe(usuarioId), getDesfaseServidor(),
      ]);
      if (!vivo) return;
      setPerfil(p);
      setAbierta(estado.abierta);
      setHistorial(hist);
      setOficinaId(ofi);
      setDesfase(df);
      if (p) {
        const cat = await getCatalogos();
        if (!vivo) return;
        setResumen({
          razon: cat.razones.find(r => r.id === p.razon_social_id)?.nombre ?? null,
          sede: cat.oficinas.find(s => s.id === ofi)?.nombre ?? null,
          horario: cat.jornada ? `${cat.jornada.hora_inicio.slice(0, 5)}–${cat.jornada.hora_fin.slice(0, 5)}` : null,
        });
      }
      if (vivo) setHoyLaboral(await esDiaHabil(new Date()));
      if (vivo) setLoading(false);
    })();
    return () => { vivo = false; };
  }, [usuarioId]);

  // Reloj de la hora del SERVIDOR (para el reloj visible y "tiempo transcurrido").
  useEffect(() => {
    const id = setInterval(() => setAhoraMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const recargar = async () => {
    if (!usuarioId) return;
    const [p, estado, hist] = await Promise.all([
      getMiPerfil(), getEstadoHoy(usuarioId), getMiHistorial(usuarioId, 30),
    ]);
    setPerfil(p);
    setAbierta(estado.abierta);
    setHistorial(hist);
    if (p) {
      const cat = await getCatalogos();
      setResumen({
        razon: cat.razones.find(r => r.id === p.razon_social_id)?.nombre ?? null,
        sede: cat.oficinas.find(s => s.id === oficinaId)?.nombre ?? null,
        horario: cat.jornada ? `${cat.jornada.hora_inicio.slice(0, 5)}–${cat.jornada.hora_fin.slice(0, 5)}` : null,
      });
    }
  };

  const registrar = async (tipo: 'entrada' | 'salida') => {
    setMarcando(true);
    setAviso(null);
    // La geolocalización se registra SIEMPRE al marcar (la hora y la ubicación las valida el servidor).
    const coords: Coordenada | null = await obtenerUbicacion();
    // Si el perfil exige ubicación, el servidor rechaza la marca sin coordenadas: avisamos antes de llamar.
    if (!coords && perfil?.requiere_ubicacion && perfil.modalidad !== 'remoto') {
      setAviso({ ok: false, error: 'UBICACION_REQUERIDA', mensaje: 'Debes permitir el acceso a tu ubicación para registrar la marca.' });
      setMarcando(false);
      return;
    }
    const res = await marcar(tipo, coords);
    setAviso(res);
    setMarcando(false);
    await recargar();
  };

  const solicitar = async () => {
    setEnviandoVac(true); setVacMsg(null);
    const res = await solicitarVacaciones(vacForm.fecha_inicio, vacForm.fecha_fin, vacForm.motivo);
    setEnviandoVac(false);
    if (!res.ok) { setVacMsg({ tipo: 'error', texto: res.mensaje ?? res.error ?? 'No se pudo enviar la solicitud' }); return; }
    setVacMsg({ tipo: 'ok', texto: `Solicitud enviada (${res.dias} día(s) laborables). Queda pendiente de aprobación.` });
    setVacForm({ fecha_inicio: '', fecha_fin: '', motivo: '' });
    await recargarVacaciones();
  };

  const inputShell = 'bg-surface-card dark:bg-white/5 rounded-2xl shadow-card border border-soft dark:border-white/10 p-6';
  const inputCls = 'w-full px-3 py-2 border border-neutral-300 dark:border-white/15 rounded-xl text-sm bg-surface-card dark:bg-white/5 text-neutral-900 dark:text-white focus:ring-2 focus:ring-accent/40 focus:outline-none';

  if (loading) {
    return (
      <div className="flex flex-col gap-6 h-full">
        <PageHeader title="Control de Asistencia" description="Marca tu entrada y salida" icon={Fingerprint} />
        <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
      </div>
    );
  }

  // Vacaciones no depende del control de asistencia: quien no marca jornada
  // igual tiene que poder ver su saldo y pedir días.
  const activo = !!perfil?.activo;
  const vista = vistaElegida ?? (activo ? 'jornada' : 'vacaciones');

  return (
    <div className="flex flex-col gap-6 h-full">
      <PageHeader
        title="Control de Asistencia"
        description="Marca tu entrada y salida"
        icon={Fingerprint}
      >
        <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-neutral-500 dark:text-white/55 border border-soft dark:border-white/15" title="Hora del servidor (autoritativa)">
          <Clock className="w-3.5 h-3.5" /> Hora del servidor {horaServidorTexto(ahoraMs + desfase, true)}
        </span>
        {usuario?.rol === 'Administrador' && (
          <button
            onClick={() => navigate('/asistencia/rrhh')}
            className="flex items-center gap-2 px-4 py-2 border border-soft dark:border-white/15 rounded-xl text-sm text-neutral-700 dark:text-white/70 hover:bg-neutral-50 dark:hover:bg-white/5"
          >
            <Settings2 className="w-4 h-4" /> Panel de RRHH
          </button>
        )}
      </PageHeader>

      <div className="flex gap-2">
        {(['jornada', 'vacaciones'] as const).map(v => (
          <button key={v} onClick={() => setVista(v)}
            className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${vista === v ? 'bg-accent text-accent-foreground border-accent' : 'border-soft dark:border-white/15 text-neutral-600 dark:text-white/60 hover:bg-neutral-50 dark:hover:bg-white/5'}`}>
            {v === 'jornada' ? 'Mi jornada' : 'Vacaciones'}
          </button>
        ))}
      </div>

      {vista === 'jornada' && !perfil?.activo && (
        <div className={`${inputShell} max-w-xl`}>
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 mt-0.5" />
            <div>
              <p className="font-medium text-neutral-900 dark:text-white">El control de asistencia no está activo para tu cuenta.</p>
              <p className="text-sm text-neutral-500 dark:text-white/60 mt-1">Contacta a Recursos Humanos para que activen tu perfil de asistencias.</p>
            </div>
          </div>
        </div>
      )}

      {vista === 'jornada' && perfil?.activo && (
      <>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Estado / marcaje */}
        <div className={`${inputShell} lg:col-span-2`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">Jornada de hoy</h3>
            {abierta ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-green-50 text-green-700 border border-green-200">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Abierta
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-neutral-100 text-neutral-600 border border-neutral-200">Sin jornada abierta</span>
            )}
          </div>

          {hoyLaboral === false && (
            <div className="mb-4 px-4 py-2.5 rounded-xl text-sm bg-violet-50 text-violet-700 border border-violet-200 flex items-center gap-2">
              <Calendar className="w-4 h-4" /> Hoy es un día no laborable (fin de semana o festivo registrado en Días No Hábiles).
            </div>
          )}

          {abierta ? (
            <div className="space-y-4">
              <div className="flex items-baseline gap-3">
                <Clock className="w-5 h-5 text-accent" />
                <div>
                  <p className="text-sm text-neutral-500 dark:text-white/60">Entrada registrada</p>
                  <p className="text-2xl font-semibold text-neutral-900 dark:text-white">{horaMexico(abierta.entrada_at)}
                    <span className="text-base font-normal text-neutral-500 dark:text-white/60 ml-2">· {tiempoTranscurrido(abierta.entrada_at!, ahoraMs + desfase)}</span></p>
                </div>
              </div>
              <button
                onClick={() => registrar('salida')}
                disabled={marcando}
                className="flex items-center gap-2 px-6 py-3 bg-accent text-accent-foreground rounded-xl font-medium hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                {marcando ? <Loader2 className="w-5 h-5 animate-spin" /> : <LogOut className="w-5 h-5" />}
                Registrar salida
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-neutral-500 dark:text-white/60">Aún no has registrado tu entrada de hoy.</p>
              <button
                onClick={() => registrar('entrada')}
                disabled={marcando}
                className="flex items-center gap-2 px-6 py-3 bg-accent text-accent-foreground rounded-xl font-medium hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                {marcando ? <Loader2 className="w-5 h-5 animate-spin" /> : <LogIn className="w-5 h-5" />}
                Registrar entrada
              </button>
            </div>
          )}

          {aviso && (
            <div className={`mt-4 px-4 py-3 rounded-xl text-sm font-medium flex items-start gap-2 ${aviso.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
              {aviso.ok ? <MapPin className="w-4 h-4 mt-0.5" /> : <AlertTriangle className="w-4 h-4 mt-0.5" />}
              <div>
                {aviso.mensaje ?? aviso.error}
                {aviso.dentro_sede === false && <p className="text-xs font-normal mt-1">Registrado fuera del radio de la sede; RRHH lo revisará.</p>}
              </div>
            </div>
          )}
        </div>

        {/* Mi perfil de asistencias */}
        <div className={inputShell}>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white uppercase tracking-wide mb-4">Mi perfil de asistencias</h3>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-neutral-500 dark:text-white/55">Razón social</dt><dd className="font-medium text-neutral-900 dark:text-white">{resumen.razon ?? '—'}</dd></div>
            <div><dt className="text-neutral-500 dark:text-white/55">Modalidad</dt><dd className="font-medium text-neutral-900 dark:text-white">{modalidadLabel(perfil.modalidad)}</dd></div>
            <div><dt className="text-neutral-500 dark:text-white/55">Sede</dt><dd className="font-medium text-neutral-900 dark:text-white">{resumen.sede ?? '—'}</dd></div>
            <div><dt className="text-neutral-500 dark:text-white/55">Horario</dt><dd className="font-medium text-neutral-900 dark:text-white">{resumen.horario ?? '—'}</dd></div>
          </dl>
        </div>
      </div>

      {/* Historial */}
      <div className={inputShell}>
        <h3 className="text-lg font-semibold text-neutral-900 dark:text-white mb-4">Historial reciente</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-neutral-500 dark:text-white/55 border-b border-soft dark:border-white/10">
                <th className="py-2 pr-4 font-medium">Fecha</th>
                <th className="py-2 pr-4 font-medium">Entrada</th>
                <th className="py-2 pr-4 font-medium">Salida</th>
                <th className="py-2 pr-4 font-medium">Razón social</th>
                <th className="py-2 pr-4 font-medium">Modalidad</th>
                <th className="py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {historial.length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-neutral-500 dark:text-white/55">Sin registros aún.</td></tr>
              )}
              {historial.map(j => (
                <tr key={j.id} className="border-b border-soft/60 dark:border-white/5">
                  <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{fechaLargaMexico(j.fecha + 'T12:00:00')}</td>
                  <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{horaMexico(j.entrada_at)}</td>
                  <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{horaMexico(j.salida_at)}</td>
                  <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{j.razon_social_nombre ?? '—'}</td>
                  <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{modalidadLabel(j.modalidad)}</td>
                  <td className="py-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${j.estado === 'abierta' ? 'bg-green-50 text-green-700' : 'bg-neutral-100 text-neutral-600'}`}>
                      {j.estado === 'abierta' ? 'Abierta' : 'Cerrada'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {vista === 'vacaciones' && (
        <div className="space-y-6">
          <div className={`${inputShell} max-w-2xl`}>
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h3 className="text-lg font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
                  <Palmtree className="w-5 h-5 text-accent" /> Mis días disponibles
                </h3>
                <p className="text-sm text-neutral-500 dark:text-white/60 mt-0.5">{perfil ? 'Días de vacaciones que puedes solicitar.' : 'Recursos Humanos todavía no ha capturado tu saldo de vacaciones.'}</p>
              </div>
              <div className="bg-accent/10 text-accent-ink px-5 py-3 rounded-xl text-center shrink-0">
                <div className="text-3xl font-bold">{perfil ? saldo : '—'}</div>
                <div className="text-xs font-medium opacity-70">días</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-white/70 mb-1">Inicio</label>
                <input type="date" value={vacForm.fecha_inicio}
                  onChange={e => setVacForm(f => ({ ...f, fecha_inicio: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-white/70 mb-1">Fin</label>
                <input type="date" min={vacForm.fecha_inicio} value={vacForm.fecha_fin}
                  onChange={e => setVacForm(f => ({ ...f, fecha_fin: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-white/70 mb-1">Motivo (opcional)</label>
                <input value={vacForm.motivo}
                  onChange={e => setVacForm(f => ({ ...f, motivo: e.target.value }))} className={inputCls} placeholder="Ej. viaje familiar" />
              </div>
            </div>

            <button onClick={solicitar} disabled={enviandoVac || !vacForm.fecha_inicio || !vacForm.fecha_fin}
              className="mt-4 flex items-center gap-2 px-5 py-2.5 bg-accent text-accent-foreground rounded-xl text-sm font-medium hover:bg-accent-hover disabled:opacity-60 transition-colors">
              {enviandoVac ? <Loader2 className="w-4 h-4 animate-spin" /> : <Palmtree className="w-4 h-4" />}
              {enviandoVac ? 'Enviando…' : 'Solicitar vacaciones'}
            </button>

            {vacMsg && (
              <div className={`mt-4 px-4 py-3 rounded-xl text-sm font-medium ${vacMsg.tipo === 'ok' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                {vacMsg.texto}
              </div>
            )}
          </div>

          {usuario?.rol === 'Gerente' && usuarioId && <PreautorizarVacaciones usuarioId={usuarioId} className={inputShell} />}

          <div className={inputShell}>
            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white mb-4">Mis solicitudes</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-neutral-500 dark:text-white/55 border-b border-soft dark:border-white/10">
                    <th className="py-2 pr-4 font-medium">Periodo</th>
                    <th className="py-2 pr-4 font-medium">Días</th>
                    <th className="py-2 pr-4 font-medium">Estado</th>
                    <th className="py-2 font-medium">Comentarios</th>
                  </tr>
                </thead>
                <tbody>
                  {misVac.length === 0 && (
                    <tr><td colSpan={4} className="py-6 text-center text-neutral-500 dark:text-white/55">Aún no has solicitado vacaciones.</td></tr>
                  )}
                  {misVac.map(s => (
                    <tr key={s.id} className="border-b border-soft/60 dark:border-white/5">
                      <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{fechaLargaMexico(s.fecha_inicio + 'T12:00:00')} → {fechaLargaMexico(s.fecha_fin + 'T12:00:00')}</td>
                      <td className="py-2 pr-4 text-neutral-800 dark:text-white/80">{s.dias_solicitados}</td>
                      <td className="py-2 pr-4">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${vacEstadoBadge(s.estado)}`}>{vacEstadoLabel(s.estado)}</span>
                      </td>
                      <td className="py-2 text-neutral-600 dark:text-white/60 text-xs">
                        {s.comentarios_gerente && <div><strong>Gerente:</strong> {s.comentarios_gerente}</div>}
                        {s.comentarios_administrador && <div><strong>Admin:</strong> {s.comentarios_administrador}</div>}
                        {!s.comentarios_gerente && !s.comentarios_administrador && '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
