import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, ChevronRight, FileText,
  Mail, MessageCircle, Play, Radio, TrendingDown, TrendingUp, Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { Usuario } from '@/contexts/MoviAuthContext';
import { useMiResumen } from '@/lib/useMiResumen';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { filtroTramitesVistaComo } from '@/lib/tramitesVisibilidad';

// ── Tipos ───────────────────────────────────────────────────────────────

interface Tramite {
  id: string;
  folio: string | null;
  tipo_tramite: string | null;
  prioridad: string | null;
  fecha_creacion: string | null;
  estatus: { nombre: string; color?: string | null } | null;
}

interface CuentaCorreo {
  email: string;
  estado_conexion: string | null;
}

/**
 * El gestor de correo lee del buzón EN VIVO: no guarda copia local. Por eso la
 * tarjeta no puede contar correos ni decir "bandeja al día" — lo único que se
 * sabe de verdad es si la cuenta está configurada y si el último intento entró.
 * Antes esto se medía contra `correos_usuario`, que está vacía y va a seguir
 * vacía: la tarjeta decía "Correo sin sincronizar" a todo el mundo, para
 * siempre, y mandaba a una pantalla que ya no existe.
 * Ojo con `estado_conexion`: SOLO se actualiza cuando alguien guarda o prueba la
 * configuración, no en cada lectura. Hay cuentas que entran perfectamente y
 * siguen marcadas como 'desconectado' — la del propio reporte, con 20.338 sin
 * leer. Por eso solo se afirma "Conectado" cuando el último chequeo lo dijo, y
 * en cualquier otro caso se dice el hecho comprobable: que la cuenta está
 * configurada. Acusar de "sin conexión" a un buzón que funciona es el mismo
 * error que este arreglo viene a corregir, nada más al revés.
 */
function textoCorreo(cuenta: CuentaCorreo | null): string {
  if (!cuenta) return 'Sin cuenta de correo';
  return cuenta.estado_conexion === 'conectado'
    ? `Conectado · ${cuenta.email}`
    : `Cuenta configurada · ${cuenta.email}`;
}

interface ChatWa {
  id: string;
  remote_name: string | null;
  remote_phone: string | null;
  last_message_text: string | null;
  last_message_at: string | null;
  unread_count: number | null;
}

interface Comunicado {
  id: string;
  titulo: string;
  imagen_principal: string | null;
  fecha_publicacion: string | null;
}

interface Capacitacion {
  id: string;
  titulo: string;
  fecha_inicio: string | null;
  portada_url: string | null;
  estado: string;
}

interface Leccion {
  id: string;
  titulo: string;
  miniatura_url: string | null;
  duracion: number | null;
}

// ── Utilidades ──────────────────────────────────────────────────────────

const dinero = (n: number) =>
  n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

function hace(iso: string | null, ahora: number) {
  if (!iso || !ahora) return '';
  const min = Math.floor((ahora - new Date(iso).getTime()) / 60000);
  if (min < 60) return `${Math.max(min, 1)} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 día' : `${d} días`;
}

function cuando(iso: string | null, ahora: number) {
  if (!iso || !ahora) return '';
  const d = new Date(iso);
  const hoy = new Date(ahora);
  const mismoDia = d.toDateString() === hoy.toDateString();
  const hora = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  if (mismoDia) return `Hoy · ${hora}`;
  return `${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })} · ${hora}`;
}

function minutos(seg: number | null) {
  const total = Math.round(seg || 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

// ── Bloque principal ────────────────────────────────────────────────────

export function PanelDelDia({ usuario }: { usuario: Usuario }) {
  const navigate = useNavigate();
  const resumen = useMiResumen();
  const { isImpersonating, impersonatedUser } = useImpersonation();

  const [cargando, setCargando] = useState(true);
  // Se fija al cargar para no leer el reloj durante el render.
  const [ahora, setAhora] = useState(0);
  const [tramites, setTramites] = useState<Tramite[]>([]);
  const [totalTramites, setTotalTramites] = useState(0);
  const [cuentaCorreo, setCuentaCorreo] = useState<CuentaCorreo | null>(null);
  const [chats, setChats] = useState<ChatWa[]>([]);
  const [totalChats, setTotalChats] = useState(0);
  const [comunicado, setComunicado] = useState<Comunicado | null>(null);
  const [capacitacion, setCapacitacion] = useState<Capacitacion | null>(null);
  const [leccion, setLeccion] = useState<Leccion | null>(null);
  const [ultimaClase, setUltimaClase] = useState<Capacitacion | null>(null);

  useEffect(() => {
    let vivo = true;

    const cargar = async () => {
      const t0 = Date.now();

      // Trámites abiertos: primero los de prioridad alta y los más viejos.
      //
      // 🔑 Esta consulta NO filtra por persona: se apoya entera en la RLS
      // (`tickets_select_v10`), que ya deja solo lo que le toca a cada rol.
      //
      // Pero la RLS mira la SESIÓN, no a quién dice la pantalla que estás
      // viendo. En "Vista Admin — Viendo como" el JWT sigue siendo el del
      // Administrador, así que sin esto el panel le mostraba a cualquier
      // persona impersonada los trámites de TODA la empresa bajo su nombre —
      // reportes de bug de hace meses incluidos. Lo reportó Ricardo el 23/11
      // viendo el tablero de un Gerente.
      //
      // `filtroTramitesVistaComo` existe justo para esto y ya lo usaba
      // `Tramites.tsx`; este panel era el que no lo llamaba.
      let consultaTramites = supabase
        .from('tickets')
        .select('id, folio, tipo_tramite, prioridad, fecha_creacion, estatus:estatus_id(nombre, color)')
        .is('cerrado_en', null)
        .is('eliminado_at', null)
        .order('fecha_creacion', { ascending: true })
        .limit(30);

      if (isImpersonating && impersonatedUser) {
        const filtroVistaComo = await filtroTramitesVistaComo(impersonatedUser);
        if (filtroVistaComo) consultaTramites = consultaTramites.or(filtroVistaComo);
      }

      const [tramitesRes, correosRes, chatsRes, comunicadoRes, claseRes, leccionRes, ultimaClaseRes] = await Promise.all([
        consultaTramites,
        supabase
          .from('email_configuraciones')
          .select('email, estado_conexion')
          .eq('usuario_id', usuario.id)
          .eq('activa', true)
          .order('created_at', { ascending: true })
          .limit(1),
        // `unread_count` no se llena: lo real es "el cliente escribió al final".
        supabase.rpc('wa_sin_responder', { p_user_id: usuario.id, p_dias: 14, p_limite: 12 }),
        supabase
          .from('comunicados_publicaciones')
          .select('id, titulo, imagen_principal, fecha_publicacion')
          .eq('publicado', true)
          .order('fecha_publicacion', { ascending: false })
          .limit(1),
        supabase
          .from('aula_eventos')
          .select('id, titulo, fecha_inicio, portada_url, estado')
          .in('estado', ['programado', 'en_vivo'])
          .gte('fecha_inicio', new Date(Date.now() - 3600_000).toISOString())
          .order('fecha_inicio', { ascending: true })
          .limit(1),
        supabase
          .from('seguros_lessons')
          .select('id, titulo, miniatura_url, duracion')
          .order('fecha_creacion', { ascending: false })
          .limit(1),
        // Sin clase programada, la tarjeta del Aula muestra la última impartida.
        supabase
          .from('aula_eventos')
          .select('id, titulo, fecha_inicio, portada_url, estado')
          .eq('estado', 'finalizado')
          .order('fecha_inicio', { ascending: false })
          .limit(1),
      ]);

      if (!vivo) return;
      setAhora(t0);

      const listaTramites = (tramitesRes.data ?? []) as unknown as Tramite[];
      const ordenados = [...listaTramites].sort((a, b) => {
        const peso = (p: string | null) => (p === 'Alta' ? 0 : p === 'Media' ? 1 : 2);
        const porPrioridad = peso(a.prioridad) - peso(b.prioridad);
        if (porPrioridad !== 0) return porPrioridad;
        return new Date(a.fecha_creacion ?? 0).getTime() - new Date(b.fecha_creacion ?? 0).getTime();
      });
      setTramites(ordenados.slice(0, 4));
      setTotalTramites(ordenados.length);

      const cuentas = (correosRes.data ?? []) as CuentaCorreo[];
      setCuentaCorreo(cuentas[0] ?? null);

      type Pendiente = { conversation_id: string; nombre: string | null; telefono: string | null; ultimo: string | null; cuando: string | null };
      const pendientes = (chatsRes.data ?? []) as Pendiente[];
      setChats(
        pendientes.slice(0, 3).map(p => ({
          id: p.conversation_id,
          remote_name: p.nombre,
          remote_phone: p.telefono,
          last_message_text: p.ultimo,
          last_message_at: p.cuando,
          unread_count: 0,
        })),
      );
      setTotalChats(pendientes.length);

      setComunicado(((comunicadoRes.data ?? []) as Comunicado[])[0] ?? null);
      setCapacitacion(((claseRes.data ?? []) as Capacitacion[])[0] ?? null);
      setLeccion(((leccionRes.data ?? []) as Leccion[])[0] ?? null);
      setUltimaClase(((ultimaClaseRes.data ?? []) as Capacitacion[])[0] ?? null);
      setCargando(false);
    };

    void cargar();
    return () => {
      vivo = false;
    };
    // Sin `isImpersonating`/`impersonatedUser` el panel se quedaría con la
    // lista de la sesión anterior al entrar o salir de "Viendo como".
  }, [usuario.id, isImpersonating, impersonatedUser]);

  const produccion = resumen !== 'loading' && resumen !== 'error' ? resumen.produccion : null;
  const zona = useMemo(() => usuario.oficina?.nombre ?? null, [usuario.oficina?.nombre]);

  return (
    <div className="space-y-4">

      {/* ── 1. Lo que requiere tu atención ─────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">

        {/* Trámites: lista, no tarjetas */}
        <section className="flex flex-col overflow-hidden rounded-2xl border border-soft bg-surface-card shadow-card dark:border-white/[0.07] dark:bg-neutral-900/60">
          <header className="flex items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3 dark:border-white/[0.06]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold leading-tight text-neutral-900 dark:text-white">Requieren tu atención</h2>
                <p className="text-[11px] text-neutral-500 dark:text-white/50">
                  {cargando ? 'Cargando…' : `${totalTramites} trámite${totalTramites === 1 ? '' : 's'} abierto${totalTramites === 1 ? '' : 's'}`}
                </p>
              </div>
            </div>
            <button
              onClick={() => navigate('/tramites')}
              className="flex items-center gap-0.5 text-[11px] font-semibold text-accent-ink hover:underline"
            >
              Ver todos <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </header>

          <div className="flex-1 divide-y divide-neutral-100 dark:divide-white/[0.05]">
            {cargando ? (
              [0, 1, 2].map(i => (
                <div key={i} className="flex items-center gap-3 px-4 py-3">
                  <div className="h-9 w-9 animate-pulse rounded-lg bg-neutral-200/70 dark:bg-white/10" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-2/5 animate-pulse rounded bg-neutral-200/70 dark:bg-white/10" />
                    <div className="h-2.5 w-1/4 animate-pulse rounded bg-neutral-200/70 dark:bg-white/10" />
                  </div>
                </div>
              ))
            ) : tramites.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1 px-4 py-10 text-center">
                <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-500/10">
                  <FileText className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="text-sm font-semibold text-neutral-700 dark:text-white/80">Todo al día</p>
                <p className="text-[11px] text-neutral-500 dark:text-white/50">No hay trámites abiertos contigo.</p>
              </div>
            ) : (
              tramites.map(t => {
                const dias = t.fecha_creacion && ahora
                  ? Math.floor((ahora - new Date(t.fecha_creacion).getTime()) / 86_400_000)
                  : 0;
                const urgente = t.prioridad === 'Alta' || dias >= 3;
                return (
                  <button
                    key={t.id}
                    onClick={() => navigate(`/tramites/${t.id}`)}
                    className="group flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold',
                        urgente
                          ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                          : 'bg-neutral-100 text-neutral-500 dark:bg-white/[0.06] dark:text-white/60',
                      )}
                    >
                      {dias > 0 ? `${dias}d` : 'hoy'}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-neutral-800 dark:text-white">
                        {t.tipo_tramite || 'Trámite'} {t.folio ? <span className="font-normal text-neutral-400">· {t.folio}</span> : null}
                      </p>
                      <p className="truncate text-[11px] text-neutral-500 dark:text-white/50">
                        {t.estatus?.nombre || 'Sin estatus'}
                        {t.prioridad ? ` · Prioridad ${t.prioridad.toLowerCase()}` : ''}
                      </p>
                    </div>

                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition group-hover:translate-x-0.5 group-hover:text-accent-ink" />
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Mensajes sin leer */}
        <div className="flex flex-col gap-4 sm:grid sm:grid-cols-2 lg:flex lg:flex-col">
          <BandejaMensajes
            icono={Mail}
            titulo="Correos"
            tono="azul"
            total={0}
            cargando={cargando}
            vacio={textoCorreo(cuentaCorreo)}
            items={[]}
            onVerTodo={() => navigate('/centro-contacto/email')}
          />

          <BandejaMensajes
            icono={MessageCircle}
            titulo="WhatsApp personal"
            tono="verde"
            total={totalChats}
            cargando={cargando}
            vacio="Sin conversaciones pendientes"
            etiquetaTotal={totalChats > 0 ? 'esperando respuesta' : undefined}
            items={chats.map(c => ({
              id: c.id,
              titulo: (() => {
                if (c.remote_name) return c.remote_name;
                // El nombre guardado del grupo suele ser el propio jid.
                const g = (c as unknown as { group_name?: string | null }).group_name;
                if (g && !g.includes('@')) return g;
                return c.remote_phone?.includes('@g.us') ? 'Grupo de WhatsApp' : 'Contacto sin nombre';
              })(),
              detalle: c.last_message_text || 'Nuevo mensaje',
              cuando: hace(c.last_message_at, ahora),
            }))}
            onVerTodo={() => navigate('/centro-contacto')}
          />
        </div>
      </div>

      {/* ── 2. Para ponerte al día ─────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">

        {/* Aula Virtual */}
        <TarjetaMedia
          seccion="Aula Virtual"
          subtitulo="Clases en vivo"
          tono="esmeralda"
          imagen={(capacitacion ?? ultimaClase)?.portada_url ?? null}
          icono={Radio}
          onClick={() => navigate('/seguros-education/aula-virtual')}
          titulo={(capacitacion ?? ultimaClase)?.titulo ?? 'Sin capacitaciones programadas'}
          pie={
            capacitacion?.fecha_inicio
              ? cuando(capacitacion.fecha_inicio, ahora)
              : ultimaClase
                ? `Última clase · ${cuando(ultimaClase.fecha_inicio, ahora)}`
                : 'Agenda la siguiente desde el Aula'
          }
          cta="Ver Aula Virtual"
          destacado={capacitacion?.estado === 'en_vivo'}
          textoDestacado={capacitacion?.estado === 'en_vivo' ? 'En vivo' : undefined}
        />

        {/* On Demand */}
        <TarjetaMedia
          seccion="On Demand"
          subtitulo="Clases grabadas"
          tono="indigo"
          imagen={leccion?.miniatura_url ?? null}
          icono={Play}
          onClick={() => navigate('/seguros-education/on-demand')}
          titulo={leccion?.titulo ?? 'Aún no hay grabaciones'}
          pie={leccion ? `Última publicada · ${minutos(leccion.duracion)}` : 'Publica desde Seguros Education'}
          cta="Ver On Demand"
        />

        {/* Comunicados */}
        <TarjetaMedia
          seccion="Comunicados"
          subtitulo="Avisos oficiales"
          tono="violeta"
          imagen={comunicado?.imagen_principal ?? null}
          icono={Mail}
          onClick={() => navigate('/comunicados')}
          titulo={comunicado?.titulo ?? 'Sin comunicados nuevos'}
          pie={comunicado?.fecha_publicacion ? cuando(comunicado.fecha_publicacion, ahora) : 'Todo publicado'}
          cta="Ver comunicados"
        />
      </div>

      {/* ── 3. Central de producción ───────────────────────────────── */}
      {produccion && (
        <section className="overflow-hidden rounded-2xl border border-soft bg-surface-card dark:border-white/[0.07] dark:bg-neutral-900/60">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
                <Wallet className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-400">Central de producción</p>
                <p className="text-[11px] text-neutral-500 dark:text-white/50">
                  {zona ? `Tu producción · ${zona}` : 'Tu producción del año'}
                </p>
              </div>
            </div>

            <div className="flex flex-1 flex-wrap items-center gap-x-8 gap-y-3">
              <Dato
                etiqueta="Prima convenio"
                valor={dinero(produccion.prima_conv_actual)}
                extra={produccion.delta_pct != null ? {
                  texto: `${produccion.delta_pct >= 0 ? '+' : ''}${produccion.delta_pct}%`,
                  positivo: produccion.delta_pct >= 0,
                } : null}
              />
              {produccion.meta_monto != null && (
                <Dato
                  etiqueta="Meta anual"
                  valor={dinero(produccion.meta_monto)}
                  extra={produccion.meta_pct != null ? {
                    texto: `${Math.round(produccion.meta_pct)}%`,
                    positivo: produccion.meta_pct >= 50,
                  } : null}
                />
              )}
            </div>

            <button
              onClick={() => navigate('/central-produccion')}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-accent-ink transition hover:bg-accent-soft"
            >
              Ver detalle <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

// ── Piezas ──────────────────────────────────────────────────────────────

function Dato({
  etiqueta,
  valor,
  extra,
}: {
  etiqueta: string;
  valor: string;
  extra: { texto: string; positivo: boolean } | null;
}) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400 dark:text-white/40">{etiqueta}</p>
      <p className="flex items-baseline gap-2 text-lg font-bold leading-tight text-neutral-900 dark:text-white">
        {valor}
        {extra && (
          <span
            className={cn(
              'flex items-center gap-0.5 text-[11px] font-bold',
              extra.positivo ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500',
            )}
          >
            {extra.positivo ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {extra.texto}
          </span>
        )}
      </p>
    </div>
  );
}

function BandejaMensajes({
  icono: Icono,
  titulo,
  tono,
  total,
  items,
  vacio,
  cargando,
  onVerTodo,
  pista,
  etiquetaTotal,
}: {
  icono: typeof Mail;
  titulo: string;
  tono: 'azul' | 'verde';
  total: number;
  items: { id: string; titulo: string; detalle: string; cuando: string }[];
  vacio: string;
  cargando: boolean;
  onVerTodo: () => void;
  pista?: string;
  etiquetaTotal?: string;
}) {
  const color = tono === 'azul'
    ? { chip: 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400', barra: 'bg-blue-500' }
    : { chip: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400', barra: 'bg-emerald-500' };

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-soft bg-surface-card shadow-card dark:border-white/[0.07] dark:bg-neutral-900/60">
      <button
        onClick={onVerTodo}
        className="group flex items-center gap-2.5 border-b border-neutral-100 px-4 py-3 text-left transition hover:bg-neutral-50 dark:border-white/[0.06] dark:hover:bg-white/[0.03]"
      >
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', color.chip)}>
          <Icono className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-tight text-neutral-900 dark:text-white">{titulo}</p>
          <p className="text-[11px] text-neutral-500 dark:text-white/50">
            {cargando
              ? 'Cargando…'
              : total > 0
                ? `${total}${etiquetaTotal ? ` ${etiquetaTotal}` : ' sin leer'}`
                : pista || vacio}
          </p>
        </div>
        <ChevronRight className="h-3.5 w-3.5 text-neutral-300 transition group-hover:translate-x-0.5 group-hover:text-accent-ink" />
      </button>

      {items.length > 0 && (
        <div className="flex-1 divide-y divide-neutral-100 dark:divide-white/[0.05]">
          {items.map(item => (
            <button
              key={item.id}
              onClick={onVerTodo}
              className="group flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
            >
              <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', color.barra)} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold text-neutral-800 dark:text-white/90">{item.titulo}</p>
                <p className="truncate text-[11px] text-neutral-500 dark:text-white/45">{item.detalle}</p>
              </div>
              <span className="shrink-0 text-[10px] font-medium text-neutral-400">{item.cuando}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function TarjetaMedia({
  seccion,
  subtitulo,
  titulo,
  pie,
  imagen,
  icono: Icono,
  cta,
  onClick,
  tono,
  destacado,
  textoDestacado,
}: {
  seccion: string;
  subtitulo: string;
  titulo: string;
  pie: string;
  imagen: string | null;
  icono: typeof Mail;
  cta: string;
  onClick: () => void;
  tono: 'esmeralda' | 'indigo' | 'violeta';
  destacado?: boolean;
  textoDestacado?: string;
}) {
  const chips: Record<string, string> = {
    esmeralda: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400',
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400',
    violeta: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400',
  };

  const fondos: Record<string, string> = {
    esmeralda: 'from-emerald-600/90 to-teal-700/90',
    indigo: 'from-[#1C37E0]/90 to-indigo-800/90',
    violeta: 'from-violet-600/90 to-purple-800/90',
  };

  return (
    <button
      onClick={onClick}
      className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-soft bg-surface-card text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-lg dark:border-white/[0.07] dark:bg-neutral-900/60"
    >
      <div className="flex w-full items-center gap-2.5 border-b border-neutral-100 px-4 py-3 dark:border-white/[0.06]">
        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', chips[tono])}>
          <Icono className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold leading-tight text-neutral-900 dark:text-white">{seccion}</h2>
          <p className="text-[11px] text-neutral-500 dark:text-white/50">{subtitulo}</p>
        </div>
        <ChevronRight className="h-3.5 w-3.5 text-neutral-300 transition group-hover:translate-x-0.5 group-hover:text-accent-ink" />
      </div>

      <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100">
        {imagen ? (
          <img
            src={imagen}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className={cn('absolute inset-0 bg-gradient-to-br', fondos[tono])} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />

        {destacado && (
          <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-red-500 px-2.5 py-1 text-[10px] font-bold uppercase text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> {textoDestacado}
          </span>
        )}

      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <h3 className="line-clamp-2 text-[13px] font-bold leading-snug text-neutral-900 dark:text-white">
          {titulo}
        </h3>
        <p className="mt-1 truncate text-[11px] text-neutral-500 dark:text-white/50">{pie}</p>
        <span className="mt-2 flex items-center gap-0.5 text-[11px] font-bold text-accent-ink">
          {cta} <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
        </span>
      </div>
    </button>
  );
}