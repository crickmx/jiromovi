import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DailyIframe from '@daily-co/daily-js';
import type { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import {
  Mic, MicOff, Video, VideoOff, MonitorUp, MonitorX, Hand, MessageSquare,
  Users, PhoneOff, Paperclip, Send, Shield, Volume2, CircleStop, Radio, X, Crown,
  Copy, Check, Mail, MessageCircle, PictureInPicture2, Pin, PinOff, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { supabase, supabaseUrl, supabaseAnonKey } from '../../lib/supabase';
import { aulaDaily, aulaInvitado, aulaPublicar, subirConUrlFirmada, type EntradaAula } from '../../lib/aulaDaily';
import { GrabadorClase } from '../../lib/aulaGrabacion';
import {
  MAX_PRINCIPALES, MINIATURAS_POR_PAGINA, comparte, esModerador, ponentesDe, principalesDe,
} from '../../lib/aulaEscenario';
import { BaseModal } from '../BaseModal';

export interface MensajeChat {
  id: string;
  autor_nombre: string;
  autor_rol: string | null;
  texto: string | null;
  adjunto_url: string | null;
  adjunto_nombre: string | null;
  adjunto_mime: string | null;
  enviado_at: string;
}

interface Props {
  eventoId: string;
  entrada: EntradaAula;
  anfitrion: boolean;
  esInvitado?: boolean;
  sesionInvitado?: string | null;
  /** Id del usuario de MOVI. En la ruta pública del invitado viene nulo. */
  usuarioId?: string | null;
  /** Link público para invitar ponentes externos. Solo lo recibe quien conduce. */
  linkInvitado?: string | null;
  /** Link público para invitar oyentes (público, sin voz). */
  linkOyente?: string | null;
  titulo: string;
  conGrabacion?: boolean;
  onSalir: () => void;
}

// destroy() de Daily es asíncrono: hasta que termina no se puede crear otra
// instancia ("Duplicate DailyIframe instances are not allowed").
let liberando: Promise<unknown> = Promise.resolve();

function liberar(instancia: DailyCall) {
  liberando = Promise.all([liberando, instancia.destroy().catch(() => null)]);
}

const MAX_ARCHIVO_MOVI = 25 * 1024 * 1024;
const MAX_ARCHIVO_INVITADO = 3.5 * 1024 * 1024;

function nombreDe(p: DailyParticipant) {
  return (p.user_name || 'Participante').slice(0, 40);
}

function iniciales(texto: string) {
  return texto.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

// Daily en modo call object no reproduce nada por sí solo: sin este <audio>
// la sala queda muda.
function PistaAudio({ pista, onBloqueado }: { pista: MediaStreamTrack; onBloqueado: () => void }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([pista]);
    el.play().catch((e: Error) => {
      if (e.name === 'NotAllowedError') onBloqueado();
    });
  }, [pista, onBloqueado]);
  return <audio ref={ref} autoPlay data-aula-audio />;
}

function VideoTile({ participante, grande, soloCamara, fijado, onFijar }: {
  participante: DailyParticipant;
  grande?: boolean;
  soloCamara?: boolean;
  fijado?: boolean;
  onFijar?: (sessionId: string) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const esPantalla = !soloCamara && participante.tracks?.screenVideo?.state === 'playable';
  const track = esPantalla
    ? participante.tracks.screenVideo.persistentTrack
    : participante.tracks?.video?.state === 'playable'
    ? participante.tracks.video.persistentTrack
    : null;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (track) {
      el.srcObject = new MediaStream([track]);
      void el.play().catch(() => null);
    } else {
      el.srcObject = null;
    }
  }, [track]);

  const hablando = participante.tracks?.audio?.state === 'playable';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-surface-900 ${
        grande ? 'min-h-0 flex-1' : 'aspect-video h-full shrink-0'
      } ${hablando ? 'ring-2 ring-accent/70' : 'ring-1 ring-white/10'}`}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={`h-full w-full bg-surface-900 ${esPantalla || grande ? 'object-contain' : 'object-cover'}`}
      />
      {!track && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-800">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent/20 text-base font-bold text-accent-ink">
            {iniciales(nombreDe(participante))}
          </div>
          <span className="text-caption text-white/60">Cámara apagada</span>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-3 py-2">
        <span className="truncate text-caption font-semibold text-white">{nombreDe(participante)}</span>
        {participante.local && <span className="rounded bg-white/20 px-1.5 text-[10px] font-bold text-white">TÚ</span>}
        {!hablando && <MicOff className="h-3 w-3 text-white/60" />}
      </div>
      {onFijar && (
        <button
          onClick={() => onFijar(participante.session_id)}
          className={`absolute right-2 top-2 rounded-lg p-1.5 text-white ${fijado ? 'bg-accent' : 'bg-black/50 hover:bg-black/70'}`}
          title={fijado ? 'Quitar de primer plano' : 'Poner en primer plano para todos'}
          aria-label={fijado ? 'Quitar de primer plano' : 'Poner en primer plano para todos'}
        >
          {fijado ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      )}
      {esPantalla && (
        <span className="absolute left-3 top-3 rounded-md bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          Compartiendo
        </span>
      )}
    </div>
  );
}

export function SalaAula({
  eventoId,
  entrada,
  anfitrion,
  esInvitado = false,
  sesionInvitado = null,
  usuarioId = null,
  linkInvitado = null,
  linkOyente = null,
  titulo,
  conGrabacion = false,
  onSalir,
}: Props) {
  const [call, setCall] = useState<DailyCall | null>(null);
  const [participantes, setParticipantes] = useState<DailyParticipant[]>([]);
  const [estado, setEstado] = useState<'conectando' | 'dentro' | 'error'>('conectando');
  const [error, setError] = useState<string | null>(null);
  const [fuera, setFuera] = useState(false);
  const [sonidoBloqueado, setSonidoBloqueado] = useState(false);
  const [invitacionAV, setInvitacionAV] = useState(false);
  const [registrados, setRegistrados] = useState<string[]>([]);
  const [textoPonente, setTextoPonente] = useState('');
  const [fijados, setFijados] = useState<string[]>([]);
  const [ponentesRemotos, setPonentesRemotos] = useState<string[]>([]);
  const [hablandoId, setHablandoId] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);
  const enfoqueRef = useRef<string | undefined>(undefined);
  // Lo que un moderador reenvía a quien entra tarde.
  const escenarioActual = useRef<{ fijados: string[]; ponentes: string[] }>({ fijados: [], ponentes: [] });
  const bloquearSonido = useCallback(() => setSonidoBloqueado(true), []);

  const [mic, setMic] = useState(!esInvitado ? false : true);
  const [cam, setCam] = useState(false);
  const [pantalla, setPantalla] = useState(false);
  const [mano, setMano] = useState(false);
  const [manos, setManos] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'chat' | 'gente'>('chat');
  // En móvil el chat arranca cerrado (tapaba la cámara en Safari); en
  // escritorio sigue abierto como hasta ahora.
  const [panelAbierto, setPanelAbierto] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
  );

  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [invitarTipo, setInvitarTipo] = useState<'ponente' | 'oyente' | null>(null);
  const [linkCopiado, setLinkCopiado] = useState(false);

  const [grabando, setGrabando] = useState(false);
  const [segundosGrabacion, setSegundosGrabacion] = useState(0);
  const [publicando, setPublicando] = useState<string | null>(null);

  const grabadorRef = useRef<GrabadorClase | null>(null);
  const chatFondo = useRef<HTMLDivElement | null>(null);
  const escenarioRef = useRef<HTMLDivElement | null>(null);
  const avisoTimer = useRef<number | null>(null);

  const avisar = useCallback((mensaje: string) => {
    setAviso(mensaje);
    if (avisoTimer.current) window.clearTimeout(avisoTimer.current);
    avisoTimer.current = window.setTimeout(() => setAviso(null), 4200);
  }, []);

  // ── Conexión a la sala ───────────────────────────────────────────────────
  useEffect(() => {
    let vivo = true;

    let objeto: DailyCall | null = null;

    const conectar = (objeto: DailyCall) => {
      // Con decenas de personas Daily emite ráfagas de eventos: se agrupan.
      let pendiente: number | null = null;
      const refrescar = () => {
        if (!vivo || pendiente !== null) return;
        pendiente = window.setTimeout(() => {
          pendiente = null;
          if (!vivo) return;
          const todos = objeto.participants() ?? {};
          setParticipantes(Object.values(todos));
          // Si un moderador apagó mi micrófono o cámara, el botón debe reflejarlo.
          setMic(!!todos.local?.audio);
          setCam(!!todos.local?.video);
        }, 120);
      };

      const alEntrar = () => {
        refrescar();
        objeto.sendAppMessage({ tipo: 'pedir-escenario' }, '*');
        setEstado('dentro');
        setCall(objeto);
        const local = objeto.participants()?.local;
        setMic(!!local?.audio);
        setCam(!!local?.video);

        // La grabación en nube la arranca el servidor, pero solo cuando ya hay
        // alguien dentro: Daily no graba salas vacías.
        if (anfitrion && conGrabacion) {
          void aulaDaily.iniciarGrabacionNube(eventoId).catch(() => null);
        }
      };

      const alMensaje = (e: { data?: Record<string, unknown>; fromId?: string }) => {
        const datos = e.data ?? {};
        const desde = String(e.fromId ?? '');
        const todos = Object.values(objeto.participants() ?? {});
        const remitente = todos.find((p) => p.session_id === desde);
        // Cualquiera puede mandar mensajes: las órdenes solo valen si vienen de un moderador.
        const deModerador = !!remitente && esModerador(remitente);
        const yo = objeto.participants()?.local;

        if (datos.tipo === 'palabra' && deModerador && !anfitrion) {
          objeto.setLocalAudio(true);
          setMic(true);
          avisar('El instructor te dio la palabra: tu micrófono está abierto.');
        }
        if (datos.tipo === 'activar-av' && deModerador && !anfitrion) {
          setInvitacionAV(true);
        }
        if (datos.tipo === 'escenario' && deModerador) {
          if (Array.isArray(datos.fijados)) setFijados(datos.fijados.map(String));
          if (Array.isArray(datos.ponentes)) setPonentesRemotos(datos.ponentes.map(String));
        }
        if (datos.tipo === 'pedir-escenario' && yo && esModerador(yo) && desde) {
          const { fijados: f, ponentes } = escenarioActual.current;
          if (f.length || ponentes.length) {
            objeto.sendAppMessage(
              { tipo: 'escenario', ...(f.length ? { fijados: f } : {}), ...(ponentes.length ? { ponentes } : {}) },
              desde,
            );
          }
        }
        if (datos.tipo === 'mano') {
          setManos((prev) => {
            const copia = { ...prev };
            if (datos.arriba && desde) copia[desde] = String(datos.nombre ?? 'Participante');
            else delete copia[desde];
            return copia;
          });
        }
      };

      objeto
        .on('joined-meeting', alEntrar)
        .on('participant-joined', refrescar)
        .on('participant-updated', refrescar)
        .on('participant-left', refrescar)
        .on('track-started', refrescar)
        .on('track-stopped', refrescar)
        .on('app-message', alMensaje)
        .on('active-speaker-change', (e) => {
          if (vivo) setHablandoId(e?.activeSpeaker?.peerId ?? null);
        })
        .on('error', (e) => {
          setError(e?.errorMsg || 'No se pudo conectar a la sala');
          setEstado('error');
        })
        .on('left-meeting', () => {
          // Sin sacar a la persona de la pantalla: se le ofrece volver a entrar.
          if (vivo) setFuera(true);
        });

      objeto
        .join({
          url: entrada.room_url,
          token: entrada.token,
          startVideoOff: true,
          startAudioOff: true,
          // Solo se descarga el video que se está viendo (ver efecto de suscripciones).
          subscribeToTracksAutomatically: false,
        })
        .catch((e: Error) => {
          setError(e?.message || 'No se pudo entrar a la sala');
          setEstado('error');
        });
    };

    void (async () => {
      const previa = DailyIframe.getCallInstance();
      if (previa) liberar(previa);
      await liberando;
      if (!vivo) return;
      objeto = DailyIframe.createCallObject();
      conectar(objeto);
    })().catch((e: Error) => {
      if (!vivo) return;
      setError(e?.message || 'No se pudo entrar a la sala');
      setEstado('error');
    });

    return () => {
      vivo = false;
      // destroy() ya saca de la llamada.
      if (objeto) liberar(objeto);
    };
    // La sala se conecta una sola vez por entrada; reconectar al cambiar de
    // evento rompería la grabación en curso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrada.room_url, entrada.token]);

  useEffect(() => {
    if (!grabando) return;
    const id = window.setInterval(() => setSegundosGrabacion((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [grabando]);

  useEffect(() => {
    if (esInvitado) return;
    void supabase
      .from('aula_evento_hosts')
      .select('usuario_id')
      .eq('evento_id', eventoId)
      .in('rol', ['host', 'cohost'])
      .then(({ data }) => setRegistrados((data ?? []).map((h) => h.usuario_id)));
    void supabase
      .from('aula_eventos')
      .select('ponente')
      .eq('id', eventoId)
      .maybeSingle()
      .then(({ data }) => setTextoPonente(data?.ponente ?? ''));
  }, [eventoId, esInvitado]);

  // ── Chat ─────────────────────────────────────────────────────────────────
  const cargarMensajes = useCallback(async () => {
    if (esInvitado && sesionInvitado) {
      const res = await fetch(`${supabaseUrl}/functions/v1/aula-invitado`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify({ action: 'mensajes', sesion: sesionInvitado }),
      }).then((r) => r.json()).catch(() => null);
      if (res?.mensajes) setMensajes(res.mensajes as MensajeChat[]);
      return;
    }

    const { data } = await supabase
      .from('aula_chat')
      .select('id, autor_nombre, autor_rol, texto, adjunto_path, adjunto_nombre, adjunto_mime, enviado_at')
      .eq('evento_id', eventoId)
      .eq('borrado', false)
      .order('enviado_at', { ascending: true })
      .limit(200);

    setMensajes(
      (data ?? []).map((m) => ({
        ...m,
        adjunto_url: m.adjunto_path
          ? supabase.storage.from('aula-adjuntos').getPublicUrl(m.adjunto_path).data.publicUrl
          : null,
      })) as MensajeChat[],
    );
  }, [eventoId, esInvitado, sesionInvitado]);

  useEffect(() => {
    // La carga es asíncrona (fetch/consulta): no hay cascada de renders.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarMensajes();

    if (esInvitado) {
      const id = window.setInterval(() => void cargarMensajes(), 3500);
      return () => window.clearInterval(id);
    }

    const canal = supabase
      .channel(`aula-chat-${eventoId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'aula_chat', filter: `evento_id=eq.${eventoId}` },
        () => void cargarMensajes(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [eventoId, esInvitado, cargarMensajes]);

  useEffect(() => {
    if (tab === 'chat' && chatFondo.current) {
      chatFondo.current.scrollTop = chatFondo.current.scrollHeight;
    }
  }, [mensajes, tab]);

  // ── Controles ────────────────────────────────────────────────────────────
  const alternarMic = async () => {
    if (!call) return;
    await call.setLocalAudio(!mic);
    setMic(!mic);
  };

  const alternarCam = async () => {
    if (!call) return;
    await call.setLocalVideo(!cam);
    setCam(!cam);
  };

  const alternarPantalla = async () => {
    if (!call) return;
    try {
      if (pantalla) await call.stopScreenShare();
      else await call.startScreenShare();
      setPantalla(!pantalla);
    } catch {
      avisar('No se pudo compartir la pantalla. Revisa los permisos del navegador.');
    }
  };

  const alternarMano = async () => {
    if (!call) return;
    const arriba = !mano;
    setMano(arriba);
    call.sendAppMessage({ tipo: 'mano', arriba, nombre: entrada.nombre }, '*');
    if (!esInvitado && usuarioId) {
      await supabase
        .from('aula_participantes')
        .update({ mano_levantada: arriba, mano_levantada_at: arriba ? new Date().toISOString() : null })
        .eq('evento_id', eventoId)
        .eq('usuario_id', usuarioId)
        .is('salido_at', null)
        .then(() => null, () => null);
    }
    if (arriba) avisar('Levantaste la mano. El instructor lo está viendo.');
  };

  // ── Moderación (host y co-host) ──────────────────────────────────────────
  const silenciar = async (p: DailyParticipant) => {
    if (!call) return;
    await call.updateParticipant(p.session_id, { setAudio: false });
    avisar(`${nombreDe(p)} quedó en silencio.`);
  };

  const apagarCamara = async (p: DailyParticipant) => {
    if (!call) return;
    await call.updateParticipant(p.session_id, { setVideo: false });
  };

  const cortarPantalla = async (p: DailyParticipant) => {
    if (!call) return;
    await call.updateParticipant(p.session_id, { setScreenShare: false });
  };

  const darPalabra = (p: DailyParticipant) => {
    if (!call) return;
    call.sendAppMessage({ tipo: 'palabra', nombre: entrada.nombre }, p.session_id);
    avisar(`Le diste la palabra a ${nombreDe(p)}. Su micrófono se abre en su equipo.`);
  };

  const pedirActivarATodos = () => {
    if (!call) return;
    call.sendAppMessage({ tipo: 'activar-av' }, '*');
    avisar('Se pidió a todos encender micrófono y cámara.');
  };

  const apagarATodos = async () => {
    if (!call) return;
    const cambios: Record<string, { setAudio: boolean; setVideo: boolean }> = {};
    for (const p of participantes) {
      if (!p.local && !(p as unknown as { owner?: boolean }).owner) {
        cambios[p.session_id] = { setAudio: false, setVideo: false };
      }
    }
    await call.updateParticipants(cambios);
    avisar('Micrófonos y cámaras de los participantes apagados.');
  };

  const activarMiAV = async () => {
    if (!call) return;
    await call.setLocalAudio(true);
    await call.setLocalVideo(true);
    setMic(true);
    setCam(true);
    setInvitacionAV(false);
  };

  const activarSonido = () => {
    document.querySelectorAll<HTMLAudioElement>('audio[data-aula-audio]').forEach((a) => void a.play().catch(() => null));
    setSonidoBloqueado(false);
  };

  const expulsar = async (p: DailyParticipant) => {
    if (!call) return;
    await call.updateParticipant(p.session_id, { eject: true });
    setManos((prev) => {
      const copia = { ...prev };
      delete copia[p.session_id];
      return copia;
    });
  };

  const bajarMano = (sessionId: string) => {
    setManos((prev) => {
      const copia = { ...prev };
      delete copia[sessionId];
      return copia;
    });
  };

  // ── Chat: enviar ─────────────────────────────────────────────────────────
  const enviarTexto = async () => {
    const limpio = texto.trim();
    if (!limpio || enviando) return;
    setEnviando(true);
    try {
      if (esInvitado && sesionInvitado) {
        await aulaInvitado.mensaje(sesionInvitado, limpio);
      } else {
        const { error: e } = await supabase.from('aula_chat').insert({
          evento_id: eventoId,
          autor_tipo: 'usuario',
          autor_id: usuarioId,
          autor_nombre: entrada.nombre,
          autor_rol: entrada.rol,
          texto: limpio,
        });
        if (e) throw e;
      }
      setTexto('');
      if (esInvitado) await cargarMensajes();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo enviar el mensaje');
    } finally {
      setEnviando(false);
    }
  };

  const enviarArchivo = async (archivo: File) => {
    const tope = esInvitado ? MAX_ARCHIVO_INVITADO : MAX_ARCHIVO_MOVI;
    if (archivo.size > tope) {
      avisar(`El archivo supera ${Math.round(tope / 1024 / 1024)} MB`);
      return;
    }

    try {
      if (esInvitado && sesionInvitado) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const lector = new FileReader();
          lector.onload = () => resolve(String(lector.result));
          lector.onerror = () => reject(new Error('No se pudo leer el archivo'));
          lector.readAsDataURL(archivo);
        });
        await aulaInvitado.adjunto(sesionInvitado, archivo.name, archivo.type || 'application/octet-stream', base64);
        await cargarMensajes();
      } else {
        const ext = (archivo.name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
        const path = `${eventoId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('aula-adjuntos').upload(path, archivo, {
          contentType: archivo.type || 'application/octet-stream',
        });
        if (upErr) throw upErr;

        await supabase.from('aula_chat').insert({
          evento_id: eventoId,
          autor_tipo: 'usuario',
          autor_id: usuarioId,
          autor_nombre: entrada.nombre,
          autor_rol: entrada.rol,
          adjunto_path: path,
          adjunto_nombre: archivo.name,
          adjunto_bytes: archivo.size,
          adjunto_mime: archivo.type,
        });
      }
      avisar('Archivo compartido en el chat.');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo enviar el archivo');
    }
  };

  // ── Las dos invitaciones ─────────────────────────────────────────────────
  const esPonente = invitarTipo === 'ponente';
  const linkActual = esPonente ? linkInvitado : linkOyente;

  const mensajeInvitacion = esPonente
    ? [
        `Te invito como PONENTE a la capacitación "${titulo}".`,
        '',
        'Entra desde aquí (no necesitas cuenta, solo tu nombre, tu empresa y una foto):',
        linkInvitado ?? '',
        '',
        'Podrás hablar y compartir tu pantalla cuando te ceda la palabra quien conduce.',
      ].join('\n')
    : [
        `Te invito a la capacitación "${titulo}".`,
        '',
        'Entra desde aquí como oyente (puedes usar tu cuenta MOVI o registrarte como invitado):',
        linkOyente ?? '',
        '',
        'La sesión se graba y queda publicada en On Demand.',
      ].join('\n');

  const copiarLink = async () => {
    if (!linkActual) return;
    try {
      await navigator.clipboard.writeText(linkActual);
      setLinkCopiado(true);
      window.setTimeout(() => setLinkCopiado(false), 2000);
    } catch {
      window.prompt('Copia el link:', linkActual);
    }
  };

  const enviarPorCorreo = () => {
    if (!linkActual) return;
    const asunto = esPonente ? `Invitación como ponente: ${titulo}` : `Invitación a la capacitación: ${titulo}`;
    window.open(`mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensajeInvitacion)}`, '_blank');
  };

  const enviarPorWhatsapp = () => {
    if (!linkActual) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(mensajeInvitacion)}`, '_blank');
  };

  // ── Grabación local + publicación ────────────────────────────────────────
  const iniciarGrabacion = async () => {
    if (!call) return;
    try {
      const grabador = new GrabadorClase(call, () => enfoqueRef.current);
      await grabador.iniciar();
      grabadorRef.current = grabador;
      setGrabando(true);
      setSegundosGrabacion(0);
      avisar('Grabando la clase. Se publicará sola en On Demand al terminar.');
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo iniciar la grabación');
    }
  };

  const detenerGrabacion = async () => {
    const grabador = grabadorRef.current;
    if (!grabador) return;
    setGrabando(false);
    setPublicando('Preparando la grabación…');
    try {
      const res = await grabador.detener();
      grabadorRef.current = null;
      if (!res) {
        setPublicando(null);
        avisar('La grabación quedó vacía. La copia en la nube sigue disponible.');
        return;
      }

      setPublicando('Subiendo la grabación…');
      const [videoUrl, audioUrl] = await aulaPublicar.subirUrls(eventoId);
      await subirConUrlFirmada(videoUrl.path, videoUrl.token, res.video);
      if (res.audio) await subirConUrlFirmada(audioUrl.path, audioUrl.token, res.audio);

      setPublicando('Publicando en On Demand…');
      await aulaPublicar.publicar(eventoId, {
        video_path: videoUrl.path,
        audio_path: res.audio ? audioUrl.path : null,
        duracion_segundos: res.duracionSegundos,
        tamano_bytes: res.video.size,
      });

      setPublicando(null);
      avisar('Clase publicada en On Demand con su transcripción y material de apoyo.');
    } catch (e) {
      setPublicando(null);
      avisar(e instanceof Error ? e.message : 'No se pudo publicar la grabación');
    }
  };

  const terminarClase = async () => {
    if (!confirm('¿Finalizar la sesión? Se desconectará a todos y la grabación se publicará.')) return;
    try {
      if (grabando) await detenerGrabacion();
      await aulaDaily.finalizar(eventoId);
    } catch {
      /* aunque falle el cierre remoto, salimos */
    }
    await call?.leave().catch(() => null);
    onSalir();
  };

  const salir = async () => {
    if (grabando) await detenerGrabacion();
    if (esInvitado && sesionInvitado) await aulaInvitado.salir(sesionInvitado).catch(() => null);
    await call?.leave().catch(() => null);
    onSalir();
  };

  useEffect(() => {
    const antes = (e: BeforeUnloadEvent) => {
      if (grabando) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', antes);
    return () => window.removeEventListener('beforeunload', antes);
  }, [grabando]);

  // ── Orden de la rejilla: quien conduce primero ───────────────────────────
  const ordenados = useMemo(() => {
    const peso = (p: DailyParticipant) => {
      if (p.tracks?.screenVideo?.state === 'playable') return 0;
      if ((p as unknown as { owner?: boolean }).owner) return 1;
      if (p.local) return 2;
      if (p.tracks?.video?.state === 'playable') return 3;
      return 4;
    };
    return [...participantes].sort((a, b) => peso(a) - peso(b));
  }, [participantes]);

  const puedoModerarSala = anfitrion || entrada.rol === 'cohost';
  const propios = esInvitado ? [] : ponentesDe(ordenados, registrados, textoPonente);
  // Los invitados no leen la base: usan la lista que les manda un moderador.
  const ponentes = propios.length ? propios : [...new Set([...ponentesDe(ordenados, [], ''), ...ponentesRemotos])];
  const principales = principalesDe(ordenados, fijados, ponentes);
  const enPrimerPlano = principales
    .map((id) => ordenados.find((p) => p.session_id === id))
    .filter((p): p is DailyParticipant => !!p);
  const pantallaDe = ordenados.find(comparte);

  // Miniaturas por páginas; primero ponentes, manos levantadas, quien habla y cámaras encendidas.
  const prioridad = (p: DailyParticipant) =>
    principales.includes(p.session_id) ? 0
      : manos[p.session_id] ? 1
      : p.session_id === hablandoId ? 2
      : p.tracks?.video?.state === 'playable' ? 3
      : 4;
  const miniaturas = ordenados
    .filter((p) => pantallaDe || !principales.includes(p.session_id))
    .sort((a, b) => prioridad(a) - prioridad(b));
  const paginas = Math.max(1, Math.ceil(miniaturas.length / MINIATURAS_POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas - 1);
  const visibles = miniaturas.slice(
    paginaActual * MINIATURAS_POR_PAGINA,
    (paginaActual + 1) * MINIATURAS_POR_PAGINA,
  );
  const conVideo = [...new Set([...principales, ...visibles.map((p) => p.session_id)])].join(',');

  // Audio y pantalla de todos; video solo de quien se ve.
  useEffect(() => {
    if (!call) return;
    const ver = new Set(conVideo.split(','));
    const cambios: Record<string, object> = {};
    const capas: Record<string, object> = {};
    for (const p of participantes) {
      if (p.local) continue;
      const video = ver.has(p.session_id);
      const t = p.tracks;
      if (!t?.audio?.subscribed || !t?.screenVideo?.subscribed || !!t?.video?.subscribed !== video) {
        cambios[p.session_id] = {
          setSubscribedTracks: { audio: true, screenAudio: true, screenVideo: true, video },
        };
      }
      if (video) capas[p.session_id] = { video: { layer: conVideo.startsWith(p.session_id) ? 2 : 0 } };
    }
    if (Object.keys(cambios).length) call.updateParticipants(cambios);
    if (Object.keys(capas).length) void call.updateReceiveSettings(capas as never).catch(() => null);
  }, [call, participantes, conVideo]);

  // Quien modera mantiene a todos (incluidos invitados) con el mismo escenario.
  const listaPonentes = propios.join(',');
  useEffect(() => {
    enfoqueRef.current = principales[0];
    escenarioActual.current = { fijados, ponentes };
  });
  useEffect(() => {
    if (call && puedoModerarSala && listaPonentes) {
      call.sendAppMessage({ tipo: 'escenario', ponentes: listaPonentes.split(',') }, '*');
    }
  }, [call, puedoModerarSala, listaPonentes]);

  const alternarFijado = (sessionId: string) => {
    if (!call) return;
    if (!fijados.includes(sessionId) && fijados.length >= MAX_PRINCIPALES) {
      avisar(`Puedes fijar hasta ${MAX_PRINCIPALES} personas.`);
      return;
    }
    const nuevos = fijados.includes(sessionId) ? fijados.filter((x) => x !== sessionId) : [...fijados, sessionId];
    setFijados(nuevos);
    call.sendAppMessage({ tipo: 'escenario', fijados: nuevos }, '*');
  };
  const fijar = puedoModerarSala ? alternarFijado : undefined;

  const manosActivas = Object.entries(manos);
  const puedoModerar = anfitrion || entrada.rol === 'cohost';

  const tiempo = `${String(Math.floor(segundosGrabacion / 60)).padStart(2, '0')}:${String(segundosGrabacion % 60).padStart(2, '0')}`;

  // ── Ventana flotante (Picture-in-Picture) ────────────────────────────────
  // Sirve para seguir viendo la sesión mientras se usa otra app. Chrome y Edge
  // lo permiten con cualquier <video>; Safari solo con pistas de video reales.
  const [pipActivo, setPipActivo] = useState(false);

  const abrirVentanaFlotante = async () => {
    const videos = Array.from(escenarioRef.current?.querySelectorAll('video') ?? []) as HTMLVideoElement[];
    const conImagen = videos.filter((v) => {
      const flujo = v.srcObject as MediaStream | null;
      return !!flujo && flujo.getVideoTracks().some((t) => t.readyState === 'live');
    });
    // Quien comparte pantalla primero, luego el que esté hablando.
    const elegido = conImagen.sort((a, b) => b.videoWidth - a.videoWidth)[0] ?? videos[0];

    if (!elegido || !elegido.videoWidth) {
      avisar('Todavía no hay cámara que puedas sacar a una ventana flotante.');
      return;
    }

    try {
      const cualquierVideo = elegido as HTMLVideoElement & {
        webkitSetPresentationMode?: (modo: string) => void;
        webkitSupportsPresentationMode?: (modo: string) => boolean;
      };

      if (document.pictureInPictureEnabled && elegido.requestPictureInPicture) {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        await elegido.requestPictureInPicture();
        setPipActivo(true);
        return;
      }

      if (cualquierVideo.webkitSupportsPresentationMode?.('picture-in-picture')) {
        cualquierVideo.webkitSetPresentationMode?.('picture-in-picture');
        setPipActivo(true);
        return;
      }

      avisar('Este navegador no permite ventana flotante. En iPhone, deja la pestaña abierta: el audio sigue sonando al cambiar de app.');
    } catch {
      avisar('No se pudo abrir la ventana flotante. Mantén esta pestaña abierta para no perder la sesión.');
    }
  };

  useEffect(() => {
    const salir = () => setPipActivo(false);
    document.addEventListener('leavepictureinpicture', salir);
    return () => document.removeEventListener('leavepictureinpicture', salir);
  }, []);

  // Al volver de otra app, la sesión puede haber quedado caída (iOS suspende la
  // pestaña): se reintenta la unión para que nadie se quede fuera sin saberlo.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== 'visible' || !call) return;
      const estadoLlamada = call.meetingState();
      if (estadoLlamada === 'left-meeting' || estadoLlamada === 'error') {
        void call.join().catch(() => null);
      }
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [call]);

  if (estado === 'error') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
        <p className="text-body font-semibold text-neutral-900 dark:text-white">No se pudo entrar a la sesión</p>
        <p className="max-w-md text-body-sm text-neutral-500 dark:text-white/60">{error}</p>
        <button onClick={onSalir} className="rounded-xl bg-accent px-4 py-2 text-body-sm font-semibold text-white">
          Volver
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-5.25rem)] flex-col gap-2 pb-[4.75rem] lg:h-[calc(100vh-7rem)] lg:flex-row lg:gap-3 lg:pb-0">
      {/* ── Escenario ── */}
      <div ref={escenarioRef} className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
            </span>
            <h2 className="truncate text-title-sm font-bold text-neutral-900 dark:text-white">{titulo}</h2>
            <span className="rounded-full bg-surface-100 px-2 py-0.5 text-micro font-semibold text-neutral-600 dark:bg-white/10 dark:text-white/70">
              {participantes.length} conectados
            </span>
            {grabando && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-micro font-bold text-red-600 dark:bg-red-500/15 dark:text-red-400">
                REC {tiempo}
              </span>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            {anfitrion && linkInvitado && (
              <button
                onClick={() => setInvitarTipo('ponente')}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent px-3 py-2 text-caption font-semibold text-white transition hover:bg-accent-hover"
                title="Ponente externo: habla y comparte pantalla"
              >
                <Mic className="h-4 w-4" /> Invitar ponente
              </button>
            )}
            {anfitrion && linkOyente && (
              <button
                onClick={() => setInvitarTipo('oyente')}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent-soft px-3 py-2 text-caption font-semibold text-accent-ink transition hover:bg-accent/15"
                title="Oyentes: entran como público, sin micrófono ni cámara"
              >
                <Users className="h-4 w-4" /> Invitar oyentes
              </button>
            )}
            {anfitrion && conGrabacion && (
              grabando ? (
                <button
                  onClick={detenerGrabacion}
                  className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-caption font-semibold text-white hover:bg-red-700"
                >
                  <CircleStop className="h-4 w-4" /> Detener grabación
                </button>
              ) : (
                <button
                  onClick={iniciarGrabacion}
                  disabled={publicando !== null}
                  className="flex items-center gap-1.5 rounded-xl bg-surface-100 px-3 py-2 text-caption font-semibold text-neutral-700 hover:bg-surface-200 disabled:opacity-50 dark:bg-white/10 dark:text-white/80"
                >
                  <Radio className="h-4 w-4" /> Grabar clase
                </button>
              )
            )}
            {anfitrion && (
              <button
                onClick={terminarClase}
                className="flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3 py-2 text-caption font-semibold text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900"
              >
                <PhoneOff className="h-4 w-4" /> Finalizar
              </button>
            )}
          </div>
        </div>

        {publicando && (
          <div className="flex items-center gap-2 rounded-xl border border-accent/25 bg-accent-soft px-3 py-2 text-caption font-medium text-accent-ink">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
            {publicando}
          </div>
        )}

        {participantes
          .filter((p) => !p.local)
          .flatMap((p) =>
            [p.tracks?.audio, p.tracks?.screenAudio].map((t, i) =>
              t?.state === 'playable' && t.persistentTrack ? (
                <PistaAudio key={`${p.session_id}-${i}`} pista={t.persistentTrack} onBloqueado={bloquearSonido} />
              ) : null,
            ),
          )}

        {sonidoBloqueado && (
          <button onClick={activarSonido} className="rounded-xl bg-amber-500 px-3 py-2 text-body-sm font-bold text-white">
            <Volume2 className="mr-1.5 inline h-4 w-4" /> Toca aquí para activar el sonido
          </button>
        )}

        {invitacionAV && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-body-sm font-semibold text-accent-ink">
            <span className="flex-1">Ya puedes participar con micrófono y cámara.</span>
            <button onClick={() => void activarMiAV()} className="rounded-lg bg-accent px-3 py-1.5 text-white">Activar</button>
            <button onClick={() => setInvitacionAV(false)} className="rounded-lg px-2 py-1.5">Ahora no</button>
          </div>
        )}

        {fuera && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-body-sm font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <span className="flex-1">Saliste de la llamada (conexión perdida o sesión terminada).</span>
            <button onClick={() => window.location.reload()} className="rounded-lg bg-accent px-3 py-1.5 text-white">Volver a entrar</button>
            <button onClick={onSalir} className="rounded-lg px-2 py-1.5">Salir</button>
          </div>
        )}

        <div className="flex min-h-[18rem] flex-1 flex-col gap-2 rounded-2xl bg-surface-950 p-2">
          {!enPrimerPlano.length ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-white/50">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-white/70" />
              <span className="text-caption">Conectando a la sala…</span>
            </div>
          ) : pantallaDe ? (
            <VideoTile key={`pantalla-${pantallaDe.session_id}`} participante={pantallaDe} grande />
          ) : (
            <div className={`grid min-h-0 flex-1 auto-rows-fr gap-2 ${enPrimerPlano.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {enPrimerPlano.map((p) => (
                <div key={p.session_id} className="flex min-h-0 flex-col">
                  <VideoTile participante={p} grande fijado={fijados.includes(p.session_id)} onFijar={fijar} />
                </div>
              ))}
            </div>
          )}

          {visibles.length > 0 && (
            <div className="flex h-24 shrink-0 items-stretch gap-2 lg:h-32">
              {paginas > 1 && (
                <button onClick={() => setPagina(Math.max(0, paginaActual - 1))} disabled={paginaActual === 0} className="rounded-lg px-1 text-white/70 disabled:opacity-30" aria-label="Personas anteriores">
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
                {visibles.map((p) => (
                  <VideoTile key={`mini-${p.session_id}`} participante={p} soloCamara fijado={fijados.includes(p.session_id)} onFijar={fijar} />
                ))}
              </div>
              {paginas > 1 && (
                <button onClick={() => setPagina(Math.min(paginas - 1, paginaActual + 1))} disabled={paginaActual >= paginas - 1} className="rounded-lg px-1 text-white/70 disabled:opacity-30" aria-label="Más personas">
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          )}
        </div>

        {puedoModerar && (
          <div className="flex shrink-0 flex-wrap justify-center gap-2">
            <button onClick={pedirActivarATodos} className="flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-caption font-semibold text-white">
              <Mic className="h-4 w-4" /> Permitir audio y cámara a todos
            </button>
            <button onClick={() => void apagarATodos()} className="flex items-center gap-1.5 rounded-xl bg-surface-100 px-3 py-2 text-caption font-semibold text-neutral-700 dark:bg-white/10 dark:text-white/80">
              <MicOff className="h-4 w-4" /> Apagar a todos
            </button>
          </div>
        )}

        {/* Barra de controles */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto rounded-2xl border border-soft bg-surface-card px-2 py-2 [scrollbar-width:none] lg:flex-wrap lg:justify-center lg:overflow-visible lg:px-3 dark:border-white/10">
          <button
            onClick={alternarMic}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${
              mic ? 'bg-accent text-white' : 'bg-surface-100 text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70'
            }`}
            title={mic ? 'Silenciar micrófono' : 'Activar micrófono'}
          >
            {mic ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          </button>

          <button
            onClick={alternarCam}
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
              cam ? 'bg-accent text-white' : 'bg-surface-100 text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70'
            }`}
            title={cam ? 'Apagar cámara' : 'Encender cámara'}
          >
            {cam ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </button>

          {(anfitrion || entrada.rol === 'cohost' || entrada.rol === 'ponente' || entrada.rol === 'oyente') && (
            <button
              onClick={alternarPantalla}
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                pantalla ? 'bg-accent text-white' : 'bg-surface-100 text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70'
              }`}
              title={pantalla ? 'Dejar de compartir' : 'Compartir pantalla'}
            >
              {pantalla ? <MonitorX className="h-4 w-4" /> : <MonitorUp className="h-4 w-4" />}
            </button>
          )}

          <button
            onClick={alternarMano}
            className={`flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-caption font-semibold transition ${
              mano ? 'bg-amber-500 text-white' : 'bg-surface-100 text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70'
            }`}
            title="Levantar la mano"
          >
            <Hand className="h-4 w-4" /> {mano ? 'Mano levantada' : 'Pedir la palabra'}
          </button>

          <button
            onClick={() => void abrirVentanaFlotante()}
            className={`flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-caption font-semibold transition ${
              pipActivo ? 'bg-accent text-white' : 'bg-surface-100 text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70'
            }`}
            title="Seguir viendo la sesión en una ventana flotante mientras usas otra app"
          >
            <PictureInPicture2 className="h-4 w-4" /> <span className="hidden sm:inline">Flotante</span>
          </button>

          <div className="mx-1 h-6 w-px shrink-0 bg-neutral-200 dark:bg-white/10" />

          <button
            onClick={() => { setPanelAbierto(true); setTab('chat'); }}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-surface-100 px-3 text-caption font-semibold text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70"
          >
            <MessageSquare className="h-4 w-4" /> Chat
            {mensajes.length > 0 && (
              <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">{mensajes.length}</span>
            )}
          </button>

          <button
            onClick={() => { setPanelAbierto(true); setTab('gente'); }}
            className="relative flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-surface-100 px-3 text-caption font-semibold text-neutral-600 hover:bg-surface-200 dark:bg-white/10 dark:text-white/70"
          >
            <Users className="h-4 w-4" /> Gente
            {manosActivas.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white">
                {manosActivas.length}
              </span>
            )}
          </button>

          <button
            onClick={salir}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-red-50 px-3 text-caption font-semibold text-red-600 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-400"
          >
            <PhoneOff className="h-4 w-4" /> Salir
          </button>
        </div>
      </div>

      {/* ── Panel lateral ── */}
      {panelAbierto && (
        <aside
          className="fixed inset-x-0 bottom-[4.5rem] z-30 flex max-h-[52dvh] flex-col overflow-hidden rounded-t-2xl border-t border-soft bg-surface-card shadow-[0_-8px_30px_rgba(0,0,0,0.18)] dark:border-white/10 lg:static lg:bottom-auto lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:rounded-2xl lg:border lg:shadow-card"
        >
          {/* Asa para cerrar en móvil: el chat nunca debe tapar la cámara por completo */}
          <button
            onClick={() => setPanelAbierto(false)}
            className="flex w-full items-center justify-center py-2 lg:hidden"
            aria-label="Cerrar panel"
          >
            <span className="h-1.5 w-10 rounded-full bg-neutral-300 dark:bg-white/25" />
          </button>
          <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2 dark:border-white/10">
            <div className="flex gap-1">
              {(['chat', 'gente'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-2.5 py-1 text-caption font-semibold capitalize transition ${
                    tab === t ? 'bg-accent-soft text-accent-ink' : 'text-neutral-500 hover:text-neutral-800 dark:text-white/50'
                  }`}
                >
                  {t === 'chat' ? 'Chat' : 'Participantes'}
                </button>
              ))}
            </div>
            <button
              onClick={() => setPanelAbierto(false)}
              className="rounded-lg p-1 text-neutral-400 hover:bg-surface-100 dark:hover:bg-white/10"
              title="Ocultar panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {tab === 'chat' ? (
            <>
              <div ref={chatFondo} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
                {mensajes.length === 0 && (
                  <p className="py-8 text-center text-caption text-neutral-400">
                    Aquí aparecerá el chat de la sesión.
                  </p>
                )}
                {mensajes.map((m) => {
                  const propio = m.autor_nombre === entrada.nombre;
                  return (
                    <div key={m.id} className={`flex flex-col ${propio ? 'items-end' : 'items-start'}`}>
                      {!propio && (
                        <span className="mb-0.5 flex items-center gap-1 text-micro font-semibold text-neutral-500 dark:text-white/50">
                          {m.autor_nombre}
                          {(m.autor_rol === 'host' || m.autor_rol === 'cohost' || m.autor_rol === 'ponente') && (
                            <Crown className="h-2.5 w-2.5 text-amber-500" />
                          )}
                        </span>
                      )}
                      <div
                        className={`max-w-[85%] rounded-xl px-2.5 py-1.5 text-body-sm ${
                          propio
                            ? 'bg-accent text-white'
                            : 'bg-surface-100 text-neutral-800 dark:bg-white/10 dark:text-white/85'
                        }`}
                      >
                        {m.texto}
                        {m.adjunto_url && (
                          <a
                            href={m.adjunto_url}
                            target="_blank"
                            rel="noreferrer"
                            className={`mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-caption font-semibold underline ${
                              propio ? 'bg-white/15 text-white' : 'bg-white text-accent-ink dark:bg-white/10'
                            }`}
                          >
                            <Paperclip className="h-3 w-3" />
                            <span className="truncate">{m.adjunto_nombre ?? 'Archivo'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="shrink-0 border-t border-neutral-200 p-2 dark:border-white/10">
                <div className="flex items-end gap-1.5">
                  <label className="cursor-pointer rounded-lg p-2 text-neutral-500 hover:bg-surface-100 dark:hover:bg-white/10" title="Enviar archivo">
                    <Paperclip className="h-4 w-4" />
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void enviarArchivo(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <textarea
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void enviarTexto();
                      }
                    }}
                    rows={1}
                    placeholder="Escribe un mensaje…"
                    className="max-h-24 min-h-[38px] flex-1 resize-none rounded-lg border border-neutral-200 bg-surface-50 px-2.5 py-2 text-body-sm text-neutral-900 placeholder:text-neutral-400 focus:border-accent focus:outline-none dark:border-white/10 dark:bg-white/5 dark:text-white"
                  />
                  <button
                    onClick={() => void enviarTexto()}
                    disabled={!texto.trim() || enviando}
                    className="rounded-lg bg-accent p-2 text-white disabled:opacity-40"
                    title="Enviar"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 space-y-1 overflow-y-auto p-2">
              {manosActivas.length > 0 && (
                <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 p-2 dark:border-amber-500/30 dark:bg-amber-500/10">
                  <p className="mb-1 flex items-center gap-1 text-caption font-bold text-amber-800 dark:text-amber-300">
                    <Hand className="h-3.5 w-3.5" /> Piden la palabra
                  </p>
                  {manosActivas.map(([sessionId, nombre]) => (
                    <div key={sessionId} className="flex items-center justify-between py-0.5">
                      <span className="truncate text-caption text-amber-900 dark:text-amber-200">{nombre}</span>
                      {puedoModerar && (
                        <div className="flex gap-1">
                          <button
                            onClick={() => {
                              const p = participantes.find((x) => x.session_id === sessionId);
                              if (p) darPalabra(p);
                            }}
                            className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white"
                          >
                            Dar palabra
                          </button>
                          <button
                            onClick={() => bajarMano(sessionId)}
                            className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-amber-700"
                          >
                            Bajar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {ordenados.map((p) => (
                <div
                  key={p.session_id}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-100 dark:hover:bg-white/5"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent-ink">
                    {iniciales(nombreDe(p))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-caption font-semibold text-neutral-800 dark:text-white/85">
                      {nombreDe(p)} {p.local && <span className="text-neutral-400">(tú)</span>}
                    </p>
                    <p className="text-[10px] text-neutral-400">
                      {(p as unknown as { owner?: boolean }).owner ? 'Instructor' : 'Participante'}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 text-neutral-400">
                    {p.tracks?.audio?.state === 'playable' ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                    {p.tracks?.video?.state === 'playable' ? <Video className="h-3 w-3" /> : <VideoOff className="h-3 w-3" />}
                  </div>

                  {puedoModerar && !p.local && (
                    <div className="flex items-center gap-0.5">
                      <button onClick={() => void silenciar(p)} title="Silenciar" className="rounded p-1 text-neutral-400 hover:bg-surface-200 hover:text-red-600 dark:hover:bg-white/10">
                        <MicOff className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => darPalabra(p)} title="Dar la palabra" className="rounded p-1 text-neutral-400 hover:bg-surface-200 hover:text-emerald-600 dark:hover:bg-white/10">
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => void apagarCamara(p)} title="Apagar cámara" className="rounded p-1 text-neutral-400 hover:bg-surface-200 hover:text-red-600 dark:hover:bg-white/10">
                        <VideoOff className="h-3.5 w-3.5" />
                      </button>
                      {p.tracks?.screenVideo?.state === 'playable' && (
                        <button onClick={() => void cortarPantalla(p)} title="Cortar pantalla" className="rounded p-1 text-neutral-400 hover:bg-surface-200 hover:text-red-600 dark:hover:bg-white/10">
                          <MonitorX className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button onClick={() => void expulsar(p)} title="Sacar de la sesión" className="rounded p-1 text-neutral-400 hover:bg-surface-200 hover:text-red-600 dark:hover:bg-white/10">
                        <Shield className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      )}

      <BaseModal
        isOpen={invitarTipo !== null}
        onClose={() => setInvitarTipo(null)}
        title={esPonente ? 'Invitar a un ponente externo' : 'Invitar a oyentes'}
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${
              esPonente
                ? 'border-accent/30 bg-accent-soft/60 dark:bg-accent/10'
                : 'border-sky-200 bg-sky-50 dark:border-sky-500/30 dark:bg-sky-500/10'
            }`}
          >
            {esPonente ? (
              <Mic className="mt-0.5 h-4 w-4 shrink-0 text-accent-ink" />
            ) : (
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            )}
            <p className="text-caption leading-relaxed text-neutral-700 dark:text-white/75">
              {esPonente ? (
                <>
                  <strong className="font-semibold">Ponente.</strong> No necesita cuenta: escribe su nombre,
                  su empresa y una foto, y entra con voz y pantalla compartida. Tú decides cuándo le cedes la
                  palabra.
                </>
              ) : (
                <>
                  <strong className="font-semibold">Oyente.</strong> Entra como público: micrófono y cámara
                  apagados, con chat, archivos y mano levantada. Puede entrar con su cuenta MOVI o
                  registrarse como invitado.
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              readOnly
              value={linkActual ?? ''}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-surface-50 px-3 py-2.5 text-caption text-neutral-700 focus:border-accent focus:outline-none dark:border-white/10 dark:bg-white/5 dark:text-white/80"
            />
            <button
              onClick={() => void copiarLink()}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2.5 text-caption font-semibold transition ${
                linkCopiado ? 'bg-emerald-600 text-white' : 'bg-accent text-white hover:bg-accent-hover'
              }`}
            >
              {linkCopiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {linkCopiado ? 'Copiado' : 'Copiar'}
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              onClick={enviarPorCorreo}
              className="flex items-center justify-center gap-2 rounded-xl border border-neutral-200 px-3 py-2.5 text-body-sm font-semibold text-neutral-700 transition hover:border-accent hover:text-accent-ink dark:border-white/10 dark:text-white/75"
            >
              <Mail className="h-4 w-4" /> Enviar por correo
            </button>
            <button
              onClick={enviarPorWhatsapp}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-body-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              <MessageCircle className="h-4 w-4" /> Enviar por WhatsApp
            </button>
          </div>

          <p className="rounded-lg bg-surface-50 px-3 py-2 text-[11px] leading-relaxed text-neutral-500 dark:bg-white/5 dark:text-white/50">
            El link sirve para todo el evento y deja de funcionar cuando finalizas la clase.
            {esPonente
              ? ' Quien entre por aquí queda registrado como ponente invitado, con nombre y empresa en la ficha de On Demand.'
              : ' Los oyentes no pueden hablar ni encender cámara hasta que tú les des la palabra.'}
          </p>
        </div>
      </BaseModal>

      {aviso && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-neutral-900 px-4 py-2.5 text-caption font-medium text-white shadow-xl">
          {aviso}
        </div>
      )}
    </div>
  );
}

export default SalaAula;