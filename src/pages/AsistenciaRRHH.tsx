import { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import {
  Users, Building2, MapPin, CalendarClock, AlertTriangle, Loader as Loader2,
  ChevronDown, ChevronUp, Plus, Download, CheckCircle2, Search, Fingerprint,
} from 'lucide-react';
import {
  listEmpleadosAsist, listIncidencias, resolverIncidencia, listJornadasRecientes,
  getCatalogos, horaMexico, fechaLargaMexico, modalidadLabel,
  type EmpleadoAsist, type AsistIncidencia, type AsistJornada, type AsistRazonSocial,
  type AsistOficina, type AsistJornadaConfig,
} from '@/lib/asistencia';
import { supabase } from '@/lib/supabase';
import { Link } from 'react-router-dom';
import PerfilAsistenciaTab from '@/components/asistencia/PerfilAsistenciaTab';

type Tab = 'empleados' | 'catalogos' | 'incidencias' | 'jornadas';

export default function AsistenciaRRHH() {
  const [tab, setTab] = useState<Tab>('empleados');

  const tabs: { id: Tab; label: string; icon: typeof Users }[] = [
    { id: 'empleados', label: 'Empleados', icon: Users },
    { id: 'catalogos', label: 'Catálogos', icon: Building2 },
    { id: 'incidencias', label: 'Incidencias', icon: AlertTriangle },
    { id: 'jornadas', label: 'Jornadas y reportes', icon: CalendarClock },
  ];

  return (
    <div className="flex flex-col gap-6 h-full">
      <PageHeader
        title="Control de Asistencia · RRHH"
        description="Perfiles de asistencia, catálogos, incidencias y reportes"
        icon={Fingerprint}
      />
      <div className="border-b border-soft dark:border-white/10">
        <nav className="flex gap-1">
          {tabs.map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-4 py-3 border-b-2 text-sm font-medium transition ${
                  tab === t.id ? 'border-accent text-accent-ink' : 'border-transparent text-neutral-500 dark:text-white/55 hover:text-neutral-700 dark:hover:text-white/70'
                }`}
              >
                <Icon className="w-4 h-4" /> {t.label}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex-1 min-h-0">
        {tab === 'empleados' && <TabEmpleados />}
        {tab === 'catalogos' && <TabCatalogos />}
        {tab === 'incidencias' && <TabIncidencias />}
        {tab === 'jornadas' && <TabJornadas />}
      </div>
    </div>
  );
}

// ── Empleados ──────────────────────────────────────────────────────────────
function TabEmpleados() {
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState('');
  const [rows, setRows] = useState<EmpleadoAsist[]>([]);
  const [abierto, setAbierto] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const data = await listEmpleadosAsist(filtro);
    setRows(data); setLoading(false);
  }, [filtro]);

  useEffect(() => {
    const id = setTimeout(() => {
      (async () => {
        const data = await listEmpleadosAsist(filtro);
        setRows(data);
        setLoading(false);
      })();
    }, 250);
    return () => clearTimeout(id);
  }, [filtro]);

  const activos = rows.filter(r => r.perfil?.activo).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            value={filtro} onChange={e => setFiltro(e.target.value)}
            placeholder="Buscar por nombre o apellido…"
            className="w-full pl-9 pr-3 py-2 border border-neutral-300 dark:border-white/15 rounded-xl text-sm bg-surface-card dark:bg-white/5 text-neutral-900 dark:text-white focus:ring-2 focus:ring-accent/40 focus:outline-none"
          />
        </div>
        <p className="text-sm text-neutral-500 dark:text-white/60">{activos} con asistencia activa de {rows.length} empleados</p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
      ) : (
        <div className="space-y-2">
          {rows.map(e => {
            const on = !!e.perfil?.activo;
            const expandido = abierto === e.id;
            return (
              <div key={e.id} className="bg-surface-card dark:bg-white/5 rounded-xl border border-soft dark:border-white/10 overflow-hidden">
                <button
                  onClick={() => setAbierto(expandido ? null : e.id)}
                  className="w-full flex items-center gap-4 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-white/5 transition"
                >
                  <span className={`w-2 h-2 rounded-full ${on ? 'bg-green-500' : 'bg-neutral-300 dark:bg-white/20'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-neutral-900 dark:text-white truncate">{e.nombre} {e.apellidos}</p>
                    <p className="text-xs text-neutral-500 dark:text-white/55">{e.puesto ?? e.rol}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-xs ${on ? 'bg-green-50 text-green-700' : 'bg-neutral-100 text-neutral-500 dark:bg-white/10 dark:text-white/50'}`}>
                    {on ? `Activo · ${modalidadLabel(e.perfil?.modalidad ?? null)}` : 'Sin asistencia'}
                  </span>
                  {expandido ? <ChevronUp className="w-4 h-4 text-neutral-400" /> : <ChevronDown className="w-4 h-4 text-neutral-400" />}
                </button>
                {expandido && (
                  <div className="px-6 py-5 border-t border-soft dark:border-white/10 bg-neutral-50/60 dark:bg-white/[0.02]">
                    <PerfilAsistenciaTab usuarioId={e.id} onSaved={cargar} />
                  </div>
                )}
              </div>
            );
          })}
          {rows.length === 0 && <p className="text-neutral-500 dark:text-white/60 py-6 text-center">Sin empleados que coincidan.</p>}
        </div>
      )}
    </div>
  );
}

// ── Catálogos ──────────────────────────────────────────────────────────────
function TabCatalogos() {
  const [loading, setLoading] = useState(true);
  const [razones, setRazones] = useState<AsistRazonSocial[]>([]);
  const [oficinas, setOficinas] = useState<AsistOficina[]>([]);
  const [jornada, setJornada] = useState<AsistJornadaConfig | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // forms
  const [rsNombre, setRsNombre] = useState(''); const [rsRfc, setRsRfc] = useState('');

  const cargar = useCallback(async () => {
    const cat = await getCatalogos();
    setRazones(cat.razones); setOficinas(cat.oficinas); setJornada(cat.jornada);
    setLoading(false);
  }, []);
  useEffect(() => {
    (async () => {
      const cat = await getCatalogos();
      setRazones(cat.razones); setOficinas(cat.oficinas); setJornada(cat.jornada);
      setLoading(false);
    })();
  }, []);

  const inputCls = 'px-3 py-2 border border-neutral-300 dark:border-white/15 rounded-xl text-sm bg-surface-card dark:bg-white/5 text-neutral-900 dark:text-white focus:ring-2 focus:ring-accent/40 focus:outline-none';

  const addRazon = async () => {
    if (!rsNombre.trim()) return;
    const { error } = await supabase.from('asist_razones_sociales').insert({ nombre: rsNombre.trim(), rfc: rsRfc.trim() || null });
    if (error) { setErr(error.message); return; }
    setRsNombre(''); setRsRfc(''); setErr(null); cargar();
  };

  if (loading) return <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>;

  const card = 'bg-surface-card dark:bg-white/5 rounded-2xl shadow-card border border-soft dark:border-white/10 p-6 space-y-4';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {err && <div className="lg:col-span-3 px-4 py-3 rounded-xl text-sm bg-red-50 text-red-700 border border-red-200">{err}</div>}

      {/* Razones sociales */}
      <div className={card}>
        <h3 className="font-semibold text-neutral-900 dark:text-white flex items-center gap-2"><Building2 className="w-4 h-4" /> Razones sociales</h3>
        <div className="space-y-2">
          {razones.map(r => (
            <div key={r.id} className="flex items-center justify-between text-sm py-1.5 px-3 rounded-lg bg-neutral-50 dark:bg-white/5">
              <span className="text-neutral-800 dark:text-white/80 truncate">{r.nombre}{r.rfc ? <span className="text-neutral-400 dark:text-white/40"> · {r.rfc}</span> : ''}</span>
            </div>
          ))}
          {razones.length === 0 && <p className="text-sm text-neutral-500 dark:text-white/55">Sin razones sociales.</p>}
        </div>
        <div className="pt-2 border-t border-soft dark:border-white/10 space-y-2">
          <input className={`${inputCls} w-full`} placeholder="Nombre o razón social" value={rsNombre} onChange={e => setRsNombre(e.target.value)} />
          <input className={`${inputCls} w-full`} placeholder="RFC (opcional)" value={rsRfc} onChange={e => setRsRfc(e.target.value)} />
          <button onClick={addRazon} className="flex items-center gap-1.5 px-3 py-2 bg-accent text-accent-foreground rounded-lg text-sm font-medium hover:bg-accent-hover"><Plus className="w-4 h-4" /> Agregar</button>
        </div>
      </div>

      {/* Sedes — son las oficinas existentes, se administran en /oficinas */}
      <div className={card}>
        <h3 className="font-semibold text-neutral-900 dark:text-white flex items-center gap-2"><MapPin className="w-4 h-4" /> Sedes (oficinas)</h3>
        <p className="text-xs text-neutral-500 dark:text-white/55">
          Las sedes son las oficinas del sistema. Se administran en <Link to="/oficinas" className="text-accent underline">Oficinas</Link>.
        </p>
        <div className="space-y-2 max-h-72 overflow-auto">
          {oficinas.map(o => (
            <div key={o.id} className="text-sm py-1.5 px-3 rounded-lg bg-neutral-50 dark:bg-white/5">
              <span className="text-neutral-800 dark:text-white/80">{o.nombre}</span>
              <span className="text-neutral-400 dark:text-white/40"> · {o.ubicacion_lat != null ? 'con ubicación' : 'sin ubicación'}</span>
            </div>
          ))}
          {oficinas.length === 0 && <p className="text-sm text-neutral-500 dark:text-white/55">Sin oficinas activas.</p>}
        </div>
      </div>

      {/* Jornada laboral (global) + Días no hábiles — módulos existentes */}
      <div className={card}>
        <h3 className="font-semibold text-neutral-900 dark:text-white flex items-center gap-2"><CalendarClock className="w-4 h-4" /> Jornada y días laborales</h3>
        <p className="text-xs text-neutral-500 dark:text-white/55">Se toman de los módulos existentes de MOVI.</p>
        <div className="py-2 px-3 rounded-lg bg-neutral-50 dark:bg-white/5">
          <p className="text-xs text-neutral-500 dark:text-white/55 mb-0.5">Horario (Jornada Laboral global)</p>
          <p className="text-neutral-800 dark:text-white/80 font-medium">
            {jornada ? `${jornada.hora_inicio.slice(0, 5)}–${jornada.hora_fin.slice(0, 5)} · ${jornada.horas_productivas_dia} h productivas` : 'Sin configurar'}
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <Link to="/admin/config-jornada" className="text-accent underline text-sm">Configurar Jornada Laboral</Link>
          <Link to="/admin/dias-no-habiles" className="text-accent underline text-sm">Administrar Días No Hábiles</Link>
        </div>
      </div>
    </div>
  );
}

// ── Incidencias ────────────────────────────────────────────────────────────
function TabIncidencias() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<AsistIncidencia[]>([]);
  const [filtro, setFiltro] = useState('abierta');

  const cargar = useCallback(async () => {
    const data = await listIncidencias(filtro || undefined);
    setRows(data); setLoading(false);
  }, [filtro]);
  useEffect(() => {
    (async () => {
      const data = await listIncidencias(filtro || undefined);
      setRows(data);
      setLoading(false);
    })();
  }, [filtro]);

  const resolver = async (id: string, estado: string) => {
    await resolverIncidencia(id, estado, 'Revisada desde el panel de RRHH');
    cargar();
  };

  const badge = (sev: string) => sev === 'alta' ? 'bg-red-50 text-red-700' : sev === 'media' ? 'bg-amber-50 text-amber-700' : 'bg-neutral-100 text-neutral-600';

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {['abierta', 'en_revision', 'resuelta', ''].map(f => (
          <button key={f || 'todas'} onClick={() => setFiltro(f)}
            className={`px-3 py-1.5 rounded-lg text-sm border transition ${filtro === f ? 'bg-accent text-accent-foreground border-accent' : 'border-soft dark:border-white/15 text-neutral-600 dark:text-white/60 hover:bg-neutral-50 dark:hover:bg-white/5'}`}>
            {f === '' ? 'Todas' : f === 'abierta' ? 'Abiertas' : f === 'en_revision' ? 'En revisión' : 'Resueltas'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
      ) : (
        <div className="bg-surface-card dark:bg-white/5 rounded-2xl border border-soft dark:border-white/10 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-neutral-500 dark:text-white/55 border-b border-soft dark:border-white/10">
                <th className="px-4 py-2 font-medium">Empleado</th>
                <th className="px-4 py-2 font-medium">Tipo</th>
                <th className="px-4 py-2 font-medium">Severidad</th>
                <th className="px-4 py-2 font-medium">Fecha</th>
                <th className="px-4 py-2 font-medium">Acción</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-500 dark:text-white/55">Sin incidencias.</td></tr>}
              {rows.map(i => (
                <tr key={i.id} className="border-b border-soft/60 dark:border-white/5">
                  <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{i.usuarios ? `${i.usuarios.nombre} ${i.usuarios.apellidos}` : '—'}</td>
                  <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{i.tipo.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${badge(i.severidad)}`}>{i.severidad}</span></td>
                  <td className="px-4 py-2 text-neutral-500 dark:text-white/55">{fechaLargaMexico(i.created_at)}</td>
                  <td className="px-4 py-2">
                    {i.estado === 'resuelta' || i.estado === 'descartada' ? (
                      <span className="text-xs text-neutral-400 dark:text-white/40">{i.estado}</span>
                    ) : (
                      <div className="flex gap-2">
                        <button onClick={() => resolver(i.id, 'resuelta')} className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-green-50 text-green-700 hover:bg-green-100"><CheckCircle2 className="w-3.5 h-3.5" /> Resolver</button>
                        <button onClick={() => resolver(i.id, 'descartada')} className="text-xs px-2 py-1 rounded-lg bg-neutral-100 text-neutral-600 hover:bg-neutral-200">Descartar</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Jornadas y reportes ────────────────────────────────────────────────────
function TabJornadas() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<AsistJornada[]>([]);

  useEffect(() => {
    (async () => { setRows(await listJornadasRecientes(200)); setLoading(false); })();
  }, []);

  const exportar = () => {
    const head = ['Folio', 'Fecha', 'Entrada', 'Salida', 'Razón social', 'Modalidad', 'Estado'];
    const lines = rows.map(j => [
      j.folio, j.fecha, horaMexico(j.entrada_at), horaMexico(j.salida_at),
      j.razon_social_nombre ?? '', j.modalidad ?? '', j.estado,
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv = [head.join(','), ...lines].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `asistencia_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="flex items-center gap-2 text-neutral-500 dark:text-white/60 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button onClick={exportar} className="flex items-center gap-2 px-4 py-2 border border-soft dark:border-white/15 rounded-xl text-sm text-neutral-700 dark:text-white/70 hover:bg-neutral-50 dark:hover:bg-white/5"><Download className="w-4 h-4" /> Exportar CSV</button>
      </div>
      <div className="bg-surface-card dark:bg-white/5 rounded-2xl border border-soft dark:border-white/10 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-neutral-500 dark:text-white/55 border-b border-soft dark:border-white/10">
              <th className="px-4 py-2 font-medium">Fecha</th>
              <th className="px-4 py-2 font-medium">Entrada</th>
              <th className="px-4 py-2 font-medium">Salida</th>
              <th className="px-4 py-2 font-medium">Razón social</th>
              <th className="px-4 py-2 font-medium">Modalidad</th>
              <th className="px-4 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-neutral-500 dark:text-white/55">Sin jornadas registradas.</td></tr>}
            {rows.map(j => (
              <tr key={j.id} className="border-b border-soft/60 dark:border-white/5">
                <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{fechaLargaMexico(j.fecha + 'T12:00:00')}</td>
                <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{horaMexico(j.entrada_at)}</td>
                <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{horaMexico(j.salida_at)}</td>
                <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{j.razon_social_nombre ?? '—'}</td>
                <td className="px-4 py-2 text-neutral-800 dark:text-white/80">{modalidadLabel(j.modalidad)}</td>
                <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${j.estado === 'abierta' ? 'bg-green-50 text-green-700' : 'bg-neutral-100 text-neutral-600'}`}>{j.estado}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
