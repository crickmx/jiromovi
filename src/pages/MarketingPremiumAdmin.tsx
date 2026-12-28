import { useSearchParams } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Sparkles, User, CheckCircle, Save, TrendingUp, Users, DollarSign, Calendar, AlertTriangle, Copy, UserPlus, X, Megaphone, Upload, Trash2, Image as ImageIcon, Video as VideoIcon, Loader as Loader2, Plus, FileText, ExternalLink, Download, Paperclip, Camera, ZoomIn, Lock } from 'lucide-react';
import jsPDF from 'jspdf';
import { useAuth } from '../contexts/AuthContext';
import { supabase, supabaseUrl } from '../lib/supabase';
import { eventosDisparados, type EventoPremium, type EstadoPremium } from '../lib/mktPremiumEventos';
import { EventosPremiumPanel } from '../components/marketing/EventosPremiumPanel';
import { PagosPremiumPanel } from '../components/marketing/PagosPremiumPanel';
import { TriggersPanel } from '../components/admin/TriggersPanel';
import { CONFIG_TRIGGERS_PREMIUM } from '../lib/triggersConfig';
import type { PlanPremium } from '../lib/mktPremiumPagos';
import { PageHeader } from '@/components/ui/page-header';
import { LoadingState } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { resolveImageUrl } from '../lib/storageUtils';
import { tieneAccesoEquipoMkt } from '../lib/mktUtils';
import { uploadUserLogo, deleteUserLogo } from '../lib/logoUtils';
import { generarThumbnailVideo } from '../lib/videoThumbnail';
import { dispararTriggersPremium, triggersAplicablesPremium } from '../lib/mktPremiumTriggers';
import { cobrosDelPlan } from '../lib/mktPremiumPagos';
import { ConfirmarTramitesAutoModal, type TramiteAutoPreview } from '../components/admin/ConfirmarTramitesAutoModal';
import { adjuntarComprobantePremium, construirPDFComprobantePremium } from '../lib/mktPremiumPdf';

import { UserModal } from '../components/UserModal';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

type MetodoPago = 'deposito_jiro' | 'bono_anual' | 'comisiones';
type PlanTipo = 'mensual' | 'anual';

interface Agente {
  id: string;
  nombre: string;
  apellidos: string;
  puesto: string;
  imagen_perfil_url: string;
  plan_mkt_premium: boolean;
  mkt_premium_fecha_inicio: string | null;
  mkt_premium_fecha_pago: string | null;
  mkt_premium_plan: PlanTipo | null;
  mkt_premium_metodo_pago: MetodoPago | null;
  mkt_premium_parcialidades: number | null;
  /** Folio del Premium contratado, como el folio_oc de un pedido de Store. */
  mkt_premium_folio: string | null;
  /** Cada cuándo se descuenta. Del mismo catálogo que Store. */
  mkt_premium_frecuencia_pago: string | null;
  oficina: { nombre: string } | null;
  mi_logotipo_url: string | null;
}

interface FormData {
  plan_mkt_premium: boolean;
  mkt_premium_plan: PlanTipo | '';
  mkt_premium_metodo_pago: MetodoPago | '';
  mkt_premium_fecha_inicio: string;
  mkt_premium_fecha_pago: string;
  mkt_premium_parcialidades: string;
  mkt_premium_frecuencia_pago: string;
}

const METODOS: { value: MetodoPago; label: string }[] = [
  { value: 'deposito_jiro', label: 'Depósito a cuenta Jiro' },
  { value: 'bono_anual', label: 'Descuento de bono anual' },
  { value: 'comisiones', label: 'Descuento a comisiones' },
];

const PLANES: { value: PlanTipo; label: string; precio: string }[] = [
  { value: 'mensual', label: 'Mensual', precio: '$200 MXN/mes' },
  { value: 'anual', label: 'Anual', precio: '$2,000 MXN/año' },
];

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function formatFecha(iso: string | null | undefined) {
  if (!iso) return '—';
  try { return format(new Date(iso), "d 'de' MMMM, yyyy", { locale: es }); } catch { return '—'; }
}

interface TramiteResumen {
  id: string;
  folio: string;
  tipo_tramite: string;
  tipo_label: string;
  fecha_creacion: string;
  custom_estatus_label: string | null;
  creado_por: string | null;
}

interface DisenoAgente {
  id: string;
  titulo: string | null;
  tipo: 'imagen' | 'video' | null;
  archivo_resultante_url: string | null;
  thumbnail_url: string | null;
  created_at: string;
}

interface FotoEstudio {
  name: string;
  url: string;
  size: number;
}

function emptyForm(a?: Agente | null): FormData {
  return {
    plan_mkt_premium: a?.plan_mkt_premium ?? false,
    mkt_premium_plan: a?.mkt_premium_plan ?? '',
    mkt_premium_metodo_pago: a?.mkt_premium_metodo_pago ?? '',
    mkt_premium_fecha_inicio: a?.mkt_premium_fecha_inicio ?? '',
    mkt_premium_fecha_pago: a?.mkt_premium_fecha_pago ?? '',
    mkt_premium_parcialidades: a?.mkt_premium_parcialidades ? String(a.mkt_premium_parcialidades) : '',
    mkt_premium_frecuencia_pago: a?.mkt_premium_frecuencia_pago ?? '',
  };
}

export default function MarketingPremiumAdmin({ embedded }: { embedded?: boolean } = {}) {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const [agentes, setAgentes] = useState<Agente[]>([]);
  const [loading, setLoading] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [soloConPremium, setSoloConPremium] = useState(false);

  const [seleccionado, setSeleccionado] = useState<Agente | null>(null);
  const [form, setForm] = useState<FormData>(emptyForm());
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [sqlCopiado, setSqlCopiado] = useState(false);
  const [errorValidacion, setErrorValidacion] = useState('');
  const [triggerToast, setTriggerToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  // Cada cuándo se descuenta. Sale del catálogo de Store (`store_frecuencias_pago`)
  // para no mantener dos listas que se desincronicen.
  const [frecuenciasPago, setFrecuenciasPago] = useState<{ id: string; nombre: string }[]>([]);
  // Guardado esperando confirmación porque va a levantar trámites solo.
  const [confirmAuto, setConfirmAuto] = useState<{
    payload: Record<string, unknown>; eventos: string[]; items: TramiteAutoPreview[];
  } | null>(null);
  const [tieneAcceso, setTieneAcceso] = useState(false);
  const [verificandoAcceso, setVerificandoAcceso] = useState(true);

  const [mostrarNuevoAgente, setMostrarNuevoAgente] = useState(false);
  const [vista, setVista] = useState<'agentes' | 'triggers' | 'eventos'>('agentes');

  const [disenosAgente, setDisenosAgente] = useState<DisenoAgente[]>([]);
  const [cargandoDisenos, setCargandoDisenos] = useState(false);
  const [tituloNuevoDiseno, setTituloNuevoDiseno] = useState('');
  const [subiendoDiseno, setSubiendoDiseno] = useState(false);
  const [errorDiseno, setErrorDiseno] = useState('');
  const [avisoDiseno, setAvisoDiseno] = useState('');
  const [arrastrandoDiseno, setArrastrandoDiseno] = useState(false);
  const [archivoPendiente, setArchivoPendiente] = useState<File | null>(null);
  const [previewPendienteUrl, setPreviewPendienteUrl] = useState<string | null>(null);

  const [tramitesAgente, setTramitesAgente] = useState<TramiteResumen[]>([]);
  const [cargandoTramites, setCargandoTramites] = useState(false);
  const [generandoTramite, setGenerandoTramite] = useState(false);
  const [adjuntandoPdfId, setAdjuntandoPdfId] = useState<string | null>(null);

  const [nuevoAgente, setNuevoAgente] = useState({ nombre: '', apellidos: '', email_laboral: '', celular_laboral: '' });
  const [creandoAgente, setCreandoAgente] = useState(false);
  const [errorNuevoAgente, setErrorNuevoAgente] = useState('');

  const [accionLogo, setAccionLogo] = useState<'subiendo' | 'eliminando' | null>(null);
  const [errorLogo, setErrorLogo] = useState<string | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  const [fotosEstudio, setFotosEstudio] = useState<FotoEstudio[]>([]);
  const [loadingFotos, setLoadingFotos] = useState(false);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [eliminandoFoto, setEliminandoFoto] = useState<string | null>(null);
  const [fotoAmpliada, setFotoAmpliada] = useState<FotoEstudio | null>(null);
  const [errorFotos, setErrorFotos] = useState<string | null>(null);
  const fotosFileInputRef = useRef<HTMLInputElement>(null);

  async function handleSubirLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !seleccionado) return;
    setErrorLogo(null);
    setAccionLogo('subiendo');
    const result = await uploadUserLogo(seleccionado.id, file);
    if (result.success && result.url) {
      const url = result.url;
      setAgentes(prev => prev.map(a => a.id === seleccionado.id ? { ...a, mi_logotipo_url: url } : a));
      setSeleccionado(prev => prev ? { ...prev, mi_logotipo_url: url } : prev);
    } else {
      setErrorLogo(result.error || 'Error al subir el logo');
    }
    setAccionLogo(null);
  }

  async function handleEliminarLogo() {
    if (!seleccionado) return;
    if (!confirm(`¿Eliminar el logo de ${seleccionado.nombre}?`)) return;
    setErrorLogo(null);
    setAccionLogo('eliminando');
    const result = await deleteUserLogo(seleccionado.id);
    if (result.success) {
      setAgentes(prev => prev.map(a => a.id === seleccionado.id ? { ...a, mi_logotipo_url: null } : a));
      setSeleccionado(prev => prev ? { ...prev, mi_logotipo_url: null } : prev);
    } else {
      setErrorLogo(result.error || 'Error al eliminar el logo');
    }
    setAccionLogo(null);
  }

  async function cargarFotosAgente(userId: string) {
    setLoadingFotos(true);
    setErrorFotos(null);
    setFotosEstudio([]);
    const { data: archivos, error: listError } = await supabase.storage
      .from('fotos-estudio')
      .list(userId, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
    if (listError) { setErrorFotos('No se pudieron cargar las fotos.'); setLoadingFotos(false); return; }
    const imagenes = (archivos ?? []).filter(f => f.name !== '.emptyFolderPlaceholder');
    const fotosConUrl = await Promise.all(
      imagenes.map(async (archivo) => {
        const { data } = await supabase.storage.from('fotos-estudio').createSignedUrl(`${userId}/${archivo.name}`, 3600);
        return { name: archivo.name, url: data?.signedUrl ?? '', size: archivo.metadata?.size ?? 0 };
      })
    );
    setFotosEstudio(fotosConUrl.filter(f => f.url));
    setLoadingFotos(false);
  }

  async function handleUploadFoto(e: React.ChangeEvent<HTMLInputElement>) {
    if (!seleccionado || !e.target.files?.length) return;
    setSubiendoFoto(true);
    setErrorFotos(null);
    const archivos = Array.from(e.target.files);
    const resultados = await Promise.all(
      archivos.map(async (archivo) => {
        const ext = archivo.name.split('.').pop();
        const nombre = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error } = await supabase.storage.from('fotos-estudio').upload(`${seleccionado.id}/${nombre}`, archivo, { contentType: archivo.type });
        return error;
      })
    );
    const errores = resultados.filter(Boolean);
    if (errores.length) setErrorFotos(`Error al subir: ${(errores[0] as any)?.message ?? 'desconocido'}`);
    e.target.value = '';
    setSubiendoFoto(false);
    await cargarFotosAgente(seleccionado.id);
  }

  async function handleEliminarFoto(foto: FotoEstudio) {
    if (!seleccionado) return;
    setEliminandoFoto(foto.name);
    await supabase.storage.from('fotos-estudio').remove([`${seleccionado.id}/${foto.name}`]);
    setEliminandoFoto(null);
    setFotosEstudio(prev => prev.filter(f => f.name !== foto.name));
    if (fotoAmpliada?.name === foto.name) setFotoAmpliada(null);
  }

  useEffect(() => {
    (async () => {
      if (!usuario) { setVerificandoAcceso(false); return; }
      const acceso = usuario.rol === 'Administrador' || await tieneAccesoEquipoMkt(usuario.id);
      setTieneAcceso(acceso);
      setVerificandoAcceso(false);
    })();
  }, [usuario?.id]);

  useEffect(() => { cargarAgentes(); }, []);

  // La bitácora enlaza a un agente concreto con `?agente=<id>`: al abrirlo hay
  // que seleccionarlo y bajar a su panel de pagos, que es a lo que viene quien
  // hace clic en una fila con saldo.
  const [searchParams] = useSearchParams();
  const agentePedido = searchParams.get('agente');
  const [yaEnfocado, setYaEnfocado] = useState<string | null>(null);

  useEffect(() => {
    if (!agentePedido || agentes.length === 0 || yaEnfocado === agentePedido) return;
    const agente = agentes.find(a => a.id === agentePedido);
    if (!agente) return;
    seleccionar(agente);
    setYaEnfocado(agentePedido);
    // El panel vive abajo en la ficha; sin esto queda fuera de la pantalla.
    setTimeout(() => {
      document.getElementById('panel-pagos-premium')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 300);
  }, [agentePedido, agentes, yaEnfocado]);

  useEffect(() => {
    supabase.from('store_frecuencias_pago').select('id, nombre').eq('activo', true).order('orden')
      .then(({ data }) => setFrecuenciasPago((data ?? []) as { id: string; nombre: string }[]));
  }, []);

  async function cargarAgentes() {
    setLoading(true);

    // Intentar query completa (requiere que las migraciones estén aplicadas)
    const { data, error } = await supabase
      .from('usuarios')
      .select('id, nombre, apellidos, puesto, imagen_perfil_url, mi_logotipo_url, plan_mkt_premium, mkt_premium_fecha_inicio, mkt_premium_fecha_pago, mkt_premium_plan, mkt_premium_metodo_pago, mkt_premium_parcialidades, mkt_premium_folio, mkt_premium_frecuencia_pago, oficinas:oficina_id(nombre)')
      .eq('activo', true)
      .order('nombre');

    if (error) {
      // Fallback: columnas base sin campos de detalle premium (migraciones pendientes)
      const { data: fallback } = await supabase
        .from('usuarios')
        .select('id, nombre, apellidos, puesto, imagen_perfil_url, mi_logotipo_url, plan_mkt_premium, oficinas:oficina_id(nombre)')
        .eq('activo', true)
        .order('nombre');

      setAgentes(
        (fallback ?? []).map((u: any) => ({
          ...u,
          mkt_premium_fecha_inicio: null,
          mkt_premium_fecha_pago: null,
          mkt_premium_plan: null,
          mkt_premium_metodo_pago: null,
          mkt_premium_parcialidades: null,
          mkt_premium_folio: null,
          mkt_premium_frecuencia_pago: null,
          oficina: Array.isArray(u.oficinas) ? u.oficinas[0] ?? null : u.oficinas ?? null,
        }))
      );
      setNeedsMigration(true);
    } else {
      setAgentes(
        (data ?? []).map((u: any) => ({
          ...u,
          oficina: Array.isArray(u.oficinas) ? u.oficinas[0] ?? null : u.oficinas ?? null,
        }))
      );
    }

    setLoading(false);
  }

  function seleccionar(agente: Agente) {
    setSeleccionado(agente);
    setForm(emptyForm(agente));
    setGuardado(false);
    setTituloNuevoDiseno('');
    setErrorDiseno('');
    setAvisoDiseno('');
    cancelarArchivoPendiente();
    cargarDisenosAgente(agente.id);
    cargarTramitesAgente(agente.id);
    cargarFotosAgente(agente.id);
  }

  async function cargarTramitesAgente(agenteId: string) {
    setCargandoTramites(true);
    setTramitesAgente([]);
    try {
      // Cargar tipos de trámite configurados en triggers de marketing
      const tipoMap: Record<string, string> = {};
      const tipoValues: string[] = [];
      const { data: triggers } = await supabase
        .from('mkt_premium_triggers')
        .select('ticket_tipo_id')
        .not('ticket_tipo_id', 'is', null);

      const tipoIds = [...new Set((triggers ?? []).map((t: any) => t.ticket_tipo_id).filter(Boolean))];
      if (tipoIds.length > 0) {
        const { data: tipos } = await supabase
          .from('ticket_tipos')
          .select('id, value, label')
          .in('id', tipoIds);
        (tipos ?? []).forEach((t: any) => {
          if (t.value != null) {
            tipoMap[t.value] = t.label || t.value;
            tipoValues.push(t.value);
          }
        });
      }

      // Sin tipos de marketing configurados: no mostrar nada
      if (tipoValues.length === 0) {
        setTramitesAgente([]);
        return;
      }

      // Intentar primero con RPC SECURITY DEFINER (bypasea RLS)
      const { data: rpcData, error: rpcError } = await supabase
        .rpc('get_tickets_agente_premium', { p_agente_id: agenteId });

      let tickets: any[] | null = null;

      if (!rpcError && rpcData !== null) {
        // RPC devuelve ticket_id en vez de id (para evitar ambigüedad en Postgres)
        tickets = (rpcData as any[])
          .map((r: any) => ({ ...r, id: r.ticket_id ?? r.id }))
          .filter((t: any) => tipoValues.includes(t.tipo_tramite));
      } else {
        // Fallback: query directa, filtrada por tipos de marketing
        const { data: ticketsDirecto, error: errTickets } = await supabase
          .from('tickets')
          .select('id, folio, tipo_tramite, fecha_creacion, custom_estatus_label, creado_por')
          .or(`agente_id.eq.${agenteId},agente_usuario_id.eq.${agenteId}`)
          .in('tipo_tramite', tipoValues)
          .is('eliminado_at', null)
          .order('fecha_creacion', { ascending: false });

        tickets = ticketsDirecto;
        if (errTickets) console.error('[MKT historial] tickets error:', errTickets);
        if (rpcError) console.error('[MKT historial] rpc error:', rpcError);
      }

      setTramitesAgente(
        (tickets ?? []).map((t: any) => ({
          ...t,
          tipo_label: tipoMap[t.tipo_tramite] || t.tipo_tramite,
        }))
      );
    } catch (err) {
      console.error('Error cargando trámites premium:', err);
    } finally {
      setCargandoTramites(false);
    }
  }

  async function eliminarTramite(tramiteId: string) {
    if (!confirm('¿Eliminar este trámite? Esta acción no se puede deshacer.')) return;
    const { error } = await supabase
      .from('tickets')
      .update({ eliminado_at: new Date().toISOString(), eliminado_por: usuario?.id })
      .eq('id', tramiteId);
    if (error) {
      console.error('[MKT] eliminar tramite error:', error);
      alert(`Error al eliminar: ${error.message}`);
      return;
    }
    setTramitesAgente(prev => prev.filter(t => t.id !== tramiteId));
  }

  async function adjuntarPDFATramite(tramite: TramiteResumen) {
    if (!seleccionado || !usuario) return;
    setAdjuntandoPdfId(tramite.id);
    try {
      await adjuntarComprobantePremium({
        ticketId: tramite.id,
        folio: tramite.folio,
        fechaCreacion: tramite.fecha_creacion,
        tipoLabel: tramite.tipo_label,
        agente: {
          id: seleccionado.id,
          nombre: seleccionado.nombre,
          apellidos: seleccionado.apellidos,
          oficina: seleccionado.oficina,
          folio: seleccionado.mkt_premium_folio,
        },
        form: contextoFormDe(seleccionado),
        usuarioId: usuario.id,
        creadorNombre: `${usuario.nombre} ${usuario.apellidos ?? ''}`.trim(),
      });
      alert(`Comprobante adjuntado al trámite ${tramite.folio}`);
    } catch (err: any) {
      alert(`Error al adjuntar: ${err?.message || 'error desconocido'}`);
    } finally {
      setAdjuntandoPdfId(null);
    }
  }

  async function descargarPDFTramitePremium(tramite: TramiteResumen, agente: Agente) {
    let creadorNombre = '—';
    if (tramite.creado_por) {
      const { data: creador } = await supabase
        .from('usuarios').select('nombre, apellidos').eq('id', tramite.creado_por).single();
      if (creador) creadorNombre = `${(creador as any).nombre} ${(creador as any).apellidos ?? ''}`.trim();
    }

    // Es el MISMO documento que se adjunta solo al trámite. Antes este botón
    // traía su propia copia del PDF escrita a mano, y las dos versiones ya habían
    // empezado a diferir.
    const doc = construirPDFComprobantePremium({
      folio: agente.mkt_premium_folio || tramite.folio,
      fechaCreacion: tramite.fecha_creacion,
      tipoLabel: tramite.tipo_label,
      estatusLabel: tramite.custom_estatus_label || '',
      agente: {
        id: agente.id, nombre: agente.nombre, apellidos: agente.apellidos,
        oficina: agente.oficina, folio: agente.mkt_premium_folio,
      },
      form: contextoFormDe(agente),
      creadorNombre,
    });
    doc.save(`Orden_Compra_Servicio_${agente.mkt_premium_folio || tramite.folio}.pdf`);
  }

  /** Los datos de cobro del agente, en la forma que esperan el PDF y los triggers. */
  function contextoFormDe(agente: Agente) {
    return {
      mkt_premium_plan: agente.mkt_premium_plan ?? '',
      mkt_premium_metodo_pago: agente.mkt_premium_metodo_pago ?? '',
      mkt_premium_parcialidades: agente.mkt_premium_parcialidades?.toString() ?? '',
      mkt_premium_fecha_inicio: agente.mkt_premium_fecha_inicio ?? '',
      mkt_premium_fecha_pago: agente.mkt_premium_fecha_pago ?? '',
      mkt_premium_frecuencia_pago: agente.mkt_premium_frecuencia_pago ?? '',
    };
  }

  async function generarTramiteManual() {
    if (!seleccionado || !usuario) return;
    setGenerandoTramite(true);
    try {
      const res = await dispararTriggersPremium({
        eventoKey: 'activacion',
        agente: { id: seleccionado.id, nombre: seleccionado.nombre, apellidos: seleccionado.apellidos, oficina: seleccionado.oficina, folio: seleccionado.mkt_premium_folio },
        form: contextoFormDe(seleccionado),
        usuarioId: usuario.id,
        usuarioNombre: `${usuario.nombre} ${usuario.apellidos}`.trim(),
      });
      const partes: string[] = [];
      if (res.creados.length > 0)
        partes.push(`Trámite creado: ${res.creados.map(c => `${c.tipoLabel} (${c.folio})`).join(', ')}`);
      if (res.omitidos.length > 0)
        partes.push(`Ya existía: ${res.omitidos.map(o => `${o.tipoLabel} (${o.folio})`).join(', ')}`);
      if (partes.length > 0) {
        const tipo = res.creados.length > 0 ? 'success' : 'info';
        setTriggerToast({ message: partes.join(' · '), type: tipo });
        setTimeout(() => setTriggerToast(null), 6000);
      }
      await cargarTramitesAgente(seleccionado.id);
    } catch (err) {
      console.error('Error generando trámite:', err);
    } finally {
      setGenerandoTramite(false);
    }
  }

  function seleccionarArchivoPendiente(file: File) {
    if (previewPendienteUrl) URL.revokeObjectURL(previewPendienteUrl);
    setArchivoPendiente(file);
    setPreviewPendienteUrl(URL.createObjectURL(file));
    setErrorDiseno('');
    setAvisoDiseno('');
  }

  function cancelarArchivoPendiente() {
    if (previewPendienteUrl) URL.revokeObjectURL(previewPendienteUrl);
    setArchivoPendiente(null);
    setPreviewPendienteUrl(null);
  }

  async function confirmarSubidaPendiente() {
    if (!archivoPendiente) return;
    await subirDisenoSemanal(archivoPendiente);
    cancelarArchivoPendiente();
  }

  async function cargarDisenosAgente(usuarioId: string) {
    setCargandoDisenos(true);
    const { data } = await supabase
      .from('publicidad_disenos')
      .select('id, titulo, tipo, archivo_resultante_url, thumbnail_url, created_at')
      .eq('usuario_id', usuarioId)
      .eq('origen', 'equipo_mkt')
      .order('created_at', { ascending: false });
    setDisenosAgente(data ?? []);
    setCargandoDisenos(false);
  }

  async function subirDisenoSemanal(file: File) {
    if (!seleccionado || !usuario) return;
    setSubiendoDiseno(true);
    setErrorDiseno('');
    setAvisoDiseno('');
    try {
      const tipo: 'imagen' | 'video' = file.type.startsWith('video/') ? 'video' : 'imagen';
      const timestamp = Date.now();
      const path = `equipo-mkt/${seleccionado.id}/${timestamp}-${file.name}`;

      const { error: upErr } = await supabase.storage.from('publicidad-disenos').upload(path, file);
      if (upErr) throw upErr;

      const { data: { publicUrl } } = supabase.storage.from('publicidad-disenos').getPublicUrl(path);

      let thumbnailUrl: string | null = tipo === 'imagen' ? publicUrl : null;

      if (tipo === 'video') {
        try {
          const thumbBlob = await generarThumbnailVideo(file);
          const thumbPath = `equipo-mkt/${seleccionado.id}/${timestamp}-thumb.jpg`;
          const { error: thumbErr } = await supabase.storage.from('publicidad-disenos').upload(thumbPath, thumbBlob);
          if (thumbErr) throw thumbErr;
          thumbnailUrl = supabase.storage.from('publicidad-disenos').getPublicUrl(thumbPath).data.publicUrl;
        } catch (thumbErr: any) {
          console.warn('[MarketingPremiumAdmin] No se pudo generar miniatura del video:', thumbErr);
          setAvisoDiseno(`El video se subió, pero no se pudo generar su miniatura (${thumbErr?.message || thumbErr}).`);
        }
      }

      const { error: insErr } = await supabase.from('publicidad_disenos').insert({
        usuario_id: seleccionado.id,
        origen: 'equipo_mkt',
        titulo: tituloNuevoDiseno.trim() || null,
        tipo,
        archivo_resultante_url: publicUrl,
        thumbnail_url: thumbnailUrl,
        creado_por: usuario.id,
      });
      if (insErr) throw insErr;

      setTituloNuevoDiseno('');
      cargarDisenosAgente(seleccionado.id);
    } catch (err: any) {
      setErrorDiseno(err.message || 'No se pudo subir el contenido');
    } finally {
      setSubiendoDiseno(false);
    }
  }

  async function eliminarDisenoAgente(id: string) {
    if (!confirm('¿Eliminar este contenido? El agente ya no podrá verlo.')) return;
    const { error } = await supabase.from('publicidad_disenos').delete().eq('id', id);
    if (error) {
      alert(`No se pudo eliminar: ${error.message}`);
      return;
    }
    setDisenosAgente(prev => prev.filter(d => d.id !== id));
  }

  async function subirFotoPerfil(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !seleccionado) return;
    const ext = file.name.split('.').pop();
    const filePath = `${seleccionado.id}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('avatars').upload(filePath, file);
    if (upErr) { alert('No se pudo subir la foto: ' + upErr.message); return; }
    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
    const publicUrl = urlData.publicUrl;
    await supabase.from('usuarios').update({ imagen_perfil_url: publicUrl, updated_at: new Date().toISOString() }).eq('id', seleccionado.id);
    const actualizado = { ...seleccionado, imagen_perfil_url: publicUrl };
    setSeleccionado(actualizado);
    setAgentes(prev => prev.map(a => a.id === seleccionado.id ? actualizado : a));
  }

  // La lista de eventos ya no vive aquí: sale de `mkt_premium_eventos`, donde
  // cada fila declara qué observa. Antes esta función tenía los cuatro escritos
  // adentro, así que un evento creado desde la pantalla nunca se disparaba.
  async function detectarEventosPremium(antes: Agente, despues: Agente): Promise<string[]> {
    const { data } = await supabase
      .from('mkt_premium_eventos')
      .select('key, disparador_tipo, campos_observados')
      .eq('activo', true)
      .order('orden');
    return eventosDisparados(
      (data ?? []) as EventoPremium[],
      antes as unknown as EstadoPremium,
      despues as unknown as EstadoPremium,
    );
  }

  async function dispararReglasPremium(eventos: string[], agente: Agente) {
    if (!usuario || eventos.length === 0) return;
    const creados: { folio: string; tipoLabel: string }[] = [];
    const omitidos: { folio: string; tipoLabel: string }[] = [];
    for (const eventoKey of eventos) {
      const res = await dispararTriggersPremium({
        eventoKey,
        agente: { id: agente.id, nombre: agente.nombre, apellidos: agente.apellidos, oficina: agente.oficina, folio: agente.mkt_premium_folio },
        form: contextoFormDe(agente),
        usuarioId: usuario.id,
        usuarioNombre: `${usuario.nombre} ${usuario.apellidos}`.trim(),
      });
      creados.push(...res.creados);
      omitidos.push(...res.omitidos);
    }
    if (creados.length === 0 && omitidos.length === 0) return;
    const partes: string[] = [];
    if (creados.length > 0)
      partes.push(`Trámite${creados.length > 1 ? 's' : ''} nuevo${creados.length > 1 ? 's' : ''}: ${creados.map(c => `${c.tipoLabel} (${c.folio})`).join(', ')}`);
    if (omitidos.length > 0)
      partes.push(`Ya existía${omitidos.length > 1 ? 'n' : ''}: ${omitidos.map(o => `${o.tipoLabel} (${o.folio})`).join(', ')}`);
    setTriggerToast({ message: partes.join(' · '), type: omitidos.length > 0 && creados.length === 0 ? 'info' : 'success' });
    setTimeout(() => setTriggerToast(null), 6000);
  }

  async function guardar() {
    if (!seleccionado) return;

    // Validar que si se activa premium, tenga fechas de inicio y pago
    if (form.plan_mkt_premium && !needsMigration) {
      if (!form.mkt_premium_fecha_inicio || !form.mkt_premium_fecha_pago) {
        setErrorValidacion('Para activar el premium debes seleccionar la fecha de inicio y la fecha de pago.');
        return;
      }
    }
    setErrorValidacion('');

    // Si las columnas de detalle no existen, solo actualizar plan_mkt_premium
    const payload: Record<string, unknown> = {
      plan_mkt_premium: form.plan_mkt_premium,
      updated_at: new Date().toISOString(),
    };
    if (!needsMigration) {
      payload.mkt_premium_plan = form.mkt_premium_plan || null;
      payload.mkt_premium_metodo_pago = form.mkt_premium_metodo_pago || null;
      payload.mkt_premium_fecha_inicio = form.mkt_premium_fecha_inicio || null;
      payload.mkt_premium_fecha_pago = form.mkt_premium_fecha_pago || null;
      // El mensual son 12; el anual solo se difiere si se descuenta a comisiones.
      payload.mkt_premium_parcialidades = form.plan_mkt_premium && form.mkt_premium_plan
        ? cobrosDelPlan(form.mkt_premium_plan, form.mkt_premium_metodo_pago === 'comisiones' ? Number(form.mkt_premium_parcialidades) : null)
        : null;
      payload.mkt_premium_frecuencia_pago = form.mkt_premium_frecuencia_pago || null;

      // El folio nace con la contratación, igual que el folio_oc de un pedido de
      // Store: se genera al activar y lo comparten todos los trámites de ese
      // periodo. Al desactivar se suelta — si lo vuelven a activar, es otra
      // contratación y le toca folio nuevo.
      if (form.plan_mkt_premium && !seleccionado.mkt_premium_folio) {
        const { data: folioNuevo, error: folioError } = await supabase.rpc('generar_folio_premium', { p_usuario_id: seleccionado.id });
        if (folioError) console.error('[MKT] generar_folio_premium:', folioError);
        else payload.mkt_premium_folio = folioNuevo;
      } else if (!form.plan_mkt_premium) {
        payload.mkt_premium_folio = null;
      }
    }

    // Qué trámites levantaría este guardado, ANTES de guardarlo. Antes se
    // creaban solos y el admin se enteraba por el toast, con el trámite ya
    // notificado; ahora la acción se detiene hasta que lo confirma. Como la
    // pregunta va antes del UPDATE, cancelar no deja nada a medias.
    const despues = { ...seleccionado, ...payload } as unknown as Agente;
    const eventos = await detectarEventosPremium(seleccionado, despues);
    const items = await previsualizarTramites(eventos);
    if (items.length > 0) {
      setConfirmAuto({ payload, eventos, items });
      return;
    }

    await aplicarGuardado(payload, eventos);
  }

  /** Qué reglas dispararian estos eventos, sin crear nada. */
  async function previsualizarTramites(eventos: string[]): Promise<TramiteAutoPreview[]> {
    const items: TramiteAutoPreview[] = [];
    for (const eventoKey of eventos) {
      const aplicables = await triggersAplicablesPremium({
        eventoKey,
        metodoPago: form.mkt_premium_metodo_pago,
        plan: form.mkt_premium_plan,
      });
      if (!aplicables) continue;
      for (const t of aplicables.triggers) {
        items.push({
          id: `${eventoKey}:${t.id}`,
          nombre: t.nombre,
          tipoLabel: t.ticket_tipos.label,
          disparador: `Evento: ${aplicables.eventoNombre}`,
        });
      }
    }
    return items;
  }

  async function aplicarGuardado(payload: Record<string, unknown>, eventos: string[]) {
    if (!seleccionado) return;

    setGuardando(true);
    setGuardado(false);

    const selectCols = needsMigration
      ? 'id, nombre, apellidos, puesto, imagen_perfil_url, plan_mkt_premium, oficinas:oficina_id(nombre)'
      : 'id, nombre, apellidos, puesto, imagen_perfil_url, plan_mkt_premium, mkt_premium_fecha_inicio, mkt_premium_fecha_pago, mkt_premium_plan, mkt_premium_metodo_pago, mkt_premium_parcialidades, mkt_premium_folio, mkt_premium_frecuencia_pago, oficinas:oficina_id(nombre)';

    const { data, error } = await supabase
      .from('usuarios')
      .update(payload)
      .eq('id', seleccionado.id)
      .select(selectCols)
      .single();

    setGuardando(false);
    setConfirmAuto(null);

    if (error || !data) {
      setErrorValidacion(error?.message || 'No se pudo guardar — no tienes permiso para modificar a este agente.');
      return;
    }

    const actualizado: Agente = {
      ...(data as any),
      oficina: Array.isArray((data as any).oficinas) ? (data as any).oficinas[0] ?? null : (data as any).oficinas ?? null,
    };
    setSeleccionado(actualizado);
    setAgentes(prev => prev.map(a => a.id === actualizado.id ? actualizado : a));

    // Los eventos ya se calcularon antes de guardar: son los mismos que se
    // mostraron en la advertencia, para que no se cree nada que no se enseñó.
    await dispararReglasPremium(eventos, actualizado);
    if (eventos.length > 0) cargarTramitesAgente(actualizado.id);

    setGuardado(true);
    setTimeout(() => setGuardado(false), 3000);
  }

  const agenesFiltrados = agentes.filter(a => {
    const coincide = busqueda === '' ||
      norm(`${a.nombre} ${a.apellidos}`).includes(norm(busqueda)) ||
      norm(a.oficina?.nombre ?? '').includes(norm(busqueda));
    return coincide && (!soloConPremium || a.plan_mkt_premium);
  });

  // Estadísticas
  const totalPremium = agentes.filter(a => a.plan_mkt_premium).length;
  const mensuales = agentes.filter(a => a.plan_mkt_premium && a.mkt_premium_plan === 'mensual').length;
  const anuales = agentes.filter(a => a.plan_mkt_premium && a.mkt_premium_plan === 'anual').length;
  const ingresoEstimado = mensuales * 200 + anuales * (2000 / 12);

  const MIGRATION_SQL = `-- Ejecuta esto en Supabase Dashboard → SQL Editor
ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS mkt_premium_fecha_inicio date,
  ADD COLUMN IF NOT EXISTS mkt_premium_fecha_pago date,
  ADD COLUMN IF NOT EXISTS mkt_premium_plan text CHECK (mkt_premium_plan IN ('mensual', 'anual')),
  ADD COLUMN IF NOT EXISTS mkt_premium_metodo_pago text CHECK (mkt_premium_metodo_pago IN ('deposito_jiro', 'bono_anual', 'comisiones')),
  ADD COLUMN IF NOT EXISTS mkt_premium_parcialidades integer CHECK (mkt_premium_parcialidades IS NULL OR mkt_premium_parcialidades BETWEEN 1 AND 12);`;

  function copiarSQL() {
    navigator.clipboard.writeText(MIGRATION_SQL);
    setSqlCopiado(true);
    setTimeout(() => setSqlCopiado(false), 2500);
  }

  async function crearAgente() {
    if (!nuevoAgente.nombre.trim() || !nuevoAgente.apellidos.trim() || !nuevoAgente.email_laboral.trim()) {
      setErrorNuevoAgente('Nombre, apellidos y correo laboral son obligatorios.');
      return;
    }
    setCreandoAgente(true);
    setErrorNuevoAgente('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${supabaseUrl}/functions/v1/create-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          userData: {
            nombre: nuevoAgente.nombre.trim(),
            apellidos: nuevoAgente.apellidos.trim(),
            email_laboral: nuevoAgente.email_laboral.trim(),
            celular_laboral: nuevoAgente.celular_laboral.trim(),
            rol: 'Agente',
          },
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Error al crear el agente');

      setMostrarNuevoAgente(false);
      setNuevoAgente({ nombre: '', apellidos: '', email_laboral: '', celular_laboral: '' });
      await cargarAgentes();
    } catch (e) {
      setErrorNuevoAgente(e instanceof Error ? e.message : 'Error al crear el agente');
    } finally {
      setCreandoAgente(false);
    }
  }

  if (verificandoAcceso) return null;
  if (!tieneAcceso) return null;

  return (
    <>
    {confirmAuto && seleccionado && (
      <ConfirmarTramitesAutoModal
        accion={`Plan Premium de ${seleccionado.nombre} ${seleccionado.apellidos}`}
        items={confirmAuto.items}
        usuarioNombre={usuario ? `${usuario.nombre} ${usuario.apellidos}`.trim() : null}
        confirmando={guardando}
        onConfirm={() => aplicarGuardado(confirmAuto.payload, confirmAuto.eventos)}
        onCancel={() => setConfirmAuto(null)}
      />
    )}
    <div className="space-y-5">
      {!embedded && (
        <PageHeader
          title="Marketing Premium — Gestión"
          description="Administra suscripciones, planes y métodos de pago de los agentes"
          icon={Sparkles}
        />
      )}

      {/* Banner de migración pendiente */}
      {needsMigration && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-amber-800">Migración de base de datos pendiente</p>
              <p className="text-xs text-amber-700 mt-0.5">
                Las columnas de detalle del plan premium no existen aún. Los agentes se muestran, pero no podrás editar plan, método de pago ni fechas hasta aplicar el siguiente SQL en{' '}
                <strong>Supabase Dashboard → SQL Editor</strong>.
              </p>
            </div>
          </div>
          <div className="relative">
            <pre className="text-xs bg-amber-100 border border-amber-200 rounded-xl p-3 overflow-x-auto text-amber-900 whitespace-pre-wrap">
              {MIGRATION_SQL}
            </pre>
            <button
              onClick={copiarSQL}
              className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-card border border-amber-300 text-xs text-amber-800 hover:bg-amber-50 transition"
            >
              <Copy className="w-3 h-3" />
              {sqlCopiado ? 'Copiado ✓' : 'Copiar'}
            </button>
          </div>
          <button
            onClick={() => { setNeedsMigration(false); cargarAgentes(); }}
            className="text-xs text-amber-700 underline"
          >
            Ya apliqué la migración — recargar
          </button>
        </div>
      )}

      {/* Tabs: agentes / reglas de tickets */}
      <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-white/8">
        {([
          { key: 'agentes' as const, label: 'Agentes' },
          { key: 'triggers' as const, label: 'Reglas de tickets' },
          { key: 'eventos' as const, label: 'Eventos' },
        ]).map(t => (
          <button
            key={t.key}
            onClick={() => setVista(t.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition ${
              vista === t.key
                ? 'border-purple-600 text-purple-700 dark:text-purple-400'
                : 'border-transparent text-neutral-500 dark:text-white/50 hover:text-neutral-700 dark:hover:text-white/70'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {vista === 'eventos' ? (
        <EventosPremiumPanel />
      ) : vista === 'triggers' ? (
        <TriggersPanel config={CONFIG_TRIGGERS_PREMIUM} />
      ) : (
        <>
          {/* Estadísticas */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { icon: Users, label: 'Con Premium', value: totalPremium, color: 'text-purple-600', bg: 'bg-purple-50 dark:bg-purple-900/20' },
              { icon: TrendingUp, label: 'Plan mensual', value: mensuales, color: 'text-accent-ink', bg: 'bg-blue-50 dark:bg-blue-900/20' },
              { icon: Calendar, label: 'Plan anual', value: anuales, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
              { icon: DollarSign, label: 'Ingreso/mes est.', value: `$${Math.round(ingresoEstimado).toLocaleString()}`, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20' },
            ].map(stat => (
              <div key={stat.label} className={`rounded-2xl border border-neutral-200 dark:border-white/8 ${stat.bg} p-4 flex items-center gap-3`}>
                <div className={`w-9 h-9 rounded-xl bg-white dark:bg-black/20 flex items-center justify-center shrink-0`}>
                  <stat.icon className={`w-5 h-5 ${stat.color}`} />
                </div>
                <div>
                  <p className="text-xs text-neutral-500 dark:text-white/50">{stat.label}</p>
                  <p className="text-xl font-bold text-neutral-800 dark:text-white">{stat.value}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5 items-start">
            {/* ── Lista de agentes ── */}
            <div className="rounded-2xl border border-soft dark:border-white/8 bg-surface-card dark:bg-white/3 overflow-hidden">
              <div className="p-4 border-b border-neutral-100 dark:border-white/8 space-y-3">
                <button
                  onClick={() => setMostrarNuevoAgente(true)}
                  className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-xl bg-accent/10 text-accent-ink text-sm font-medium hover:bg-accent/20 transition"
                >
                  <UserPlus className="w-4 h-4" />
                  Nuevo agente
                </button>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
                  <input
                    type="text"
                    placeholder="Buscar agente…"
                    value={busqueda}
                    onChange={e => setBusqueda(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/5 text-neutral-800 dark:text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={soloConPremium}
                    onChange={e => setSoloConPremium(e.target.checked)}
                    className="accent-purple-600 w-4 h-4"
                  />
                  <span className="text-xs text-neutral-600 dark:text-white/60">Solo con Premium activo</span>
                </label>
              </div>

              <div className="overflow-y-auto max-h-[65vh]">
                {loading ? (
                  <LoadingState text="Cargando agentes…" compact />
                ) : agenesFiltrados.length === 0 ? (
                  <p className="text-sm text-neutral-500 text-center py-8">Sin resultados</p>
                ) : (
                  agenesFiltrados.map(agente => {
                    const activo = seleccionado?.id === agente.id;
                    return (
                      <button
                        key={agente.id}
                        onClick={() => seleccionar(agente)}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-left transition border-b border-neutral-100 dark:border-white/5 last:border-0 ${
                          activo ? 'bg-purple-50 dark:bg-purple-900/20' : 'hover:bg-neutral-50 dark:hover:bg-white/4'
                        }`}
                      >
                        {agente.imagen_perfil_url ? (
                          <img
                            src={resolveImageUrl(agente.imagen_perfil_url, 'avatars')}
                            alt=""
                            className="w-9 h-9 rounded-full object-cover shrink-0"
                            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-white/10 flex items-center justify-center shrink-0">
                            <User className="w-4 h-4 text-neutral-500" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-neutral-800 dark:text-white truncate">
                            {agente.nombre} {agente.apellidos}
                          </p>
                          <p className="text-xs text-neutral-500 truncate">{agente.oficina?.nombre ?? '—'}</p>
                        </div>
                        {agente.plan_mkt_premium && (
                          <CheckCircle className="w-4 h-4 text-purple-500 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── Panel de edición ── */}
            {!seleccionado ? (
              <div className="rounded-2xl border border-soft dark:border-white/8 bg-surface-card dark:bg-white/3">
                <EmptyState
                  icon={Sparkles}
                  title="Selecciona un agente"
                  description="Elige un agente de la lista para gestionar su suscripción de Marketing Premium."
                  compact
                />
              </div>
            ) : (
              <div className="rounded-2xl border border-soft dark:border-white/8 bg-surface-card dark:bg-white/3 overflow-hidden">
                {/* Cabecera */}
                <div className="flex items-center gap-3 px-5 py-4 border-b border-neutral-100 dark:border-white/8">
                  <label className="relative group cursor-pointer shrink-0">
                    {seleccionado.imagen_perfil_url ? (
                      <img
                        src={resolveImageUrl(seleccionado.imagen_perfil_url, 'avatars')}
                        alt=""
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-white/10 flex items-center justify-center">
                        <User className="w-5 h-5 text-neutral-500" />
                      </div>
                    )}
                    <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                      <Upload className="w-3.5 h-3.5 text-white" />
                    </div>
                    <input type="file" accept="image/*" className="hidden" onChange={subirFotoPerfil} />
                  </label>
                  <div>
                    <p className="font-semibold text-neutral-800 dark:text-white">
                      {seleccionado.nombre} {seleccionado.apellidos}
                    </p>
                    <p className="text-xs text-neutral-500">{seleccionado.oficina?.nombre ?? '—'} · {seleccionado.puesto}</p>
                    {seleccionado.mkt_premium_folio && (
                      <p className="text-xs font-mono text-purple-600 dark:text-purple-300 mt-0.5">
                        {seleccionado.mkt_premium_folio}
                      </p>
                    )}
                  </div>
                </div>

                <div className="p-5 space-y-6">
                  {/* Toggle premium */}
                  <div className="flex items-center justify-between p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/3">
                    <div>
                      <p className="text-sm font-semibold text-neutral-800 dark:text-white">Plan MKT Premium</p>
                      <p className="text-xs text-neutral-500 mt-0.5">Activa o desactiva el acceso premium</p>
                    </div>
                    <button
                      onClick={() => { setForm(f => ({ ...f, plan_mkt_premium: !f.plan_mkt_premium })); setErrorValidacion(''); }}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                        form.plan_mkt_premium ? 'bg-purple-600' : 'bg-neutral-300 dark:bg-white/20'
                      }`}
                    >
                      <span className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                        form.plan_mkt_premium ? 'translate-x-6' : 'translate-x-0'
                      }`} />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Plan */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-neutral-500 dark:text-white/50 uppercase tracking-wide">
                        Tipo de plan
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {PLANES.map(plan => (
                          <button
                            key={plan.value}
                            onClick={() => setForm(f => ({ ...f, mkt_premium_plan: plan.value }))}
                            className={`p-3 rounded-xl border-2 text-left transition ${
                              form.mkt_premium_plan === plan.value
                                ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20'
                                : 'border-neutral-200 dark:border-white/10 hover:border-purple-300'
                            }`}
                          >
                            <p className="text-sm font-semibold text-neutral-800 dark:text-white">{plan.label}</p>
                            <p className="text-xs text-neutral-500 dark:text-white/50">{plan.precio}</p>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Método de pago */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-neutral-500 dark:text-white/50 uppercase tracking-wide">
                        Método de pago
                      </label>
                      <div className="space-y-2">
                        {METODOS.map((metodo, i) => (
                          <button
                            key={metodo.value}
                            onClick={() => setForm(f => ({ ...f, mkt_premium_metodo_pago: metodo.value }))}
                            className={`w-full flex items-center gap-3 p-3 rounded-xl border-2 text-left transition ${
                              form.mkt_premium_metodo_pago === metodo.value
                                ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20'
                                : 'border-neutral-200 dark:border-white/10 hover:border-purple-300'
                            }`}
                          >
                            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              form.mkt_premium_metodo_pago === metodo.value
                                ? 'bg-purple-600 text-white'
                                : 'bg-neutral-200 dark:bg-white/15 text-neutral-500 dark:text-white/50'
                            }`}>
                              {i + 1}
                            </span>
                            <span className="text-sm text-neutral-700 dark:text-white/80">{metodo.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Parcialidades — solo el plan ANUAL descontado a comisiones se difiere. */}
                    {form.plan_mkt_premium && form.mkt_premium_plan === 'anual' && form.mkt_premium_metodo_pago === 'comisiones' && (
                      <div className="space-y-2 sm:col-span-2">
                        <label htmlFor="mkt-parcialidades" className="text-xs font-medium text-neutral-500 dark:text-white/50 uppercase tracking-wide">
                          Número de parcialidades
                        </label>
                        <select
                          id="mkt-parcialidades"
                          value={form.mkt_premium_parcialidades || '1'}
                          onChange={e => setForm(f => ({ ...f, mkt_premium_parcialidades: e.target.value }))}
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-neutral-900 text-neutral-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                        >
                          {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
                            <option key={n} value={n}>{n === 1 ? '1 (un solo pago)' : n}</option>
                          ))}
                        </select>
                        <p className="text-xs text-neutral-400">En cuántas comisiones se difieren los $2,000 del plan anual.</p>
                      </div>
                    )}

                    {/* En los demás casos lo decide el plan, no se captura. */}
                    {form.plan_mkt_premium && form.mkt_premium_plan && !(form.mkt_premium_plan === 'anual' && form.mkt_premium_metodo_pago === 'comisiones') && (
                      <div className="space-y-2 sm:col-span-2">
                        <label className="text-xs font-medium text-neutral-500 dark:text-white/50 uppercase tracking-wide">
                          Número de cobros
                        </label>
                        <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-100 dark:bg-white/5">
                          <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                          <span className="text-sm text-neutral-700 dark:text-white/80">
                            {form.mkt_premium_plan === 'anual'
                              ? 'Un solo pago de $2,000'
                              : '12 mensualidades de $200 — total $2,400'}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500">
                          Lo determina el plan contratado. Así aparece en la Orden de Compra.
                        </p>
                      </div>
                    )}

                    {/* Cada cuándo se descuenta — mismo catálogo que MOVI Store */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-neutral-500 dark:text-white/50 uppercase tracking-wide">
                        Frecuencia del descuento
                      </label>
                      <select
                        value={form.mkt_premium_frecuencia_pago}
                        onChange={e => setForm(f => ({ ...f, mkt_premium_frecuencia_pago: e.target.value }))}
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/5 text-neutral-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                      >
                        <option value="">La del plan ({form.mkt_premium_plan === 'anual' ? 'anual' : 'mensual'})</option>
                        {frecuenciasPago.map(f => (
                          <option key={f.id} value={f.nombre}>{f.nombre}</option>
                        ))}
                      </select>
                      <p className="text-xs text-neutral-500">Cada cuándo se aplica el cargo. Aparece así en la Orden de Compra.</p>
                    </div>

                    {/* Fecha inicio */}
                    <div className="space-y-2">
                      <label className={`text-xs font-medium uppercase tracking-wide ${
                        form.plan_mkt_premium && !form.mkt_premium_fecha_inicio
                          ? 'text-red-500'
                          : 'text-neutral-500 dark:text-white/50'
                      }`}>
                        Fecha de inicio {form.plan_mkt_premium && !form.mkt_premium_fecha_inicio && '— requerida'}
                      </label>
                      <input
                        type="date"
                        value={form.mkt_premium_fecha_inicio}
                        onChange={e => { setForm(f => ({ ...f, mkt_premium_fecha_inicio: e.target.value })); setErrorValidacion(''); }}
                        className={`w-full px-3 py-2.5 text-sm rounded-xl border bg-neutral-50 dark:bg-white/5 text-neutral-800 dark:text-white focus:outline-none focus:ring-2 ${
                          form.plan_mkt_premium && !form.mkt_premium_fecha_inicio
                            ? 'border-red-400 focus:ring-red-400'
                            : 'border-neutral-200 dark:border-white/10 focus:ring-purple-400'
                        }`}
                      />
                      {seleccionado.mkt_premium_fecha_inicio && (
                        <p className="text-xs text-neutral-500">Actual: {formatFecha(seleccionado.mkt_premium_fecha_inicio)}</p>
                      )}
                    </div>

                    {/* Fecha de pago */}
                    <div className="space-y-2">
                      <label className={`text-xs font-medium uppercase tracking-wide ${
                        form.plan_mkt_premium && !form.mkt_premium_fecha_pago
                          ? 'text-red-500'
                          : 'text-neutral-500 dark:text-white/50'
                      }`}>
                        Fecha de pago / renovación {form.plan_mkt_premium && !form.mkt_premium_fecha_pago && '— requerida'}
                      </label>
                      <input
                        type="date"
                        value={form.mkt_premium_fecha_pago}
                        onChange={e => { setForm(f => ({ ...f, mkt_premium_fecha_pago: e.target.value })); setErrorValidacion(''); }}
                        className={`w-full px-3 py-2.5 text-sm rounded-xl border bg-neutral-50 dark:bg-white/5 text-neutral-800 dark:text-white focus:outline-none focus:ring-2 ${
                          form.plan_mkt_premium && !form.mkt_premium_fecha_pago
                            ? 'border-red-400 focus:ring-red-400'
                            : 'border-neutral-200 dark:border-white/10 focus:ring-purple-400'
                        }`}
                      />
                      {seleccionado.mkt_premium_fecha_pago && (
                        <p className="text-xs text-neutral-500">Actual: {formatFecha(seleccionado.mkt_premium_fecha_pago)}</p>
                      )}
                    </div>
                  </div>

                  {/* Pagos — debajo de la configuración del plan, que es lo que
                      define cuánto se espera cobrar. El id es el destino del
                      enlace que trae la bitácora. */}
                  <div id="panel-pagos-premium" />
                  <PagosPremiumPanel
                    usuarioId={seleccionado.id}
                    plan={(seleccionado.mkt_premium_plan ?? null) as PlanPremium | null}
                    puedeEditar={tieneAcceso}
                  />

                  {/* Guardar */}
                  <div className="space-y-2 pt-2">
                    {errorValidacion && (
                      <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {errorValidacion}
                      </p>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        onClick={guardar}
                        disabled={guardando}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold transition disabled:opacity-60"
                      >
                        <Save className="w-4 h-4" />
                        {guardando ? 'Guardando…' : 'Guardar cambios'}
                      </button>
                      {guardado && (
                        <span className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400 font-medium">
                          <CheckCircle className="w-4 h-4" /> Guardado
                        </span>
                      )}
                    </div>
                    {triggerToast && (
                      <div className={`mt-2 px-3 py-2 rounded-lg text-sm font-medium ${
                        triggerToast.type === 'success'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'
                          : 'bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300'
                      }`}>
                        {triggerToast.message}
                      </div>
                    )}
                  </div>

                  {/* Historial de Trámites de cargo */}
                  <div className="pt-6 border-t border-neutral-200 dark:border-white/8 space-y-3">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-purple-600" />
                      <p className="text-sm font-semibold text-neutral-800 dark:text-white flex-1">Historial de Trámites</p>
                      <button
                        onClick={generarTramiteManual}
                        disabled={generandoTramite}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition disabled:opacity-60"
                      >
                        {generandoTramite ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        {generandoTramite ? 'Generando…' : 'Generar trámite'}
                      </button>
                    </div>
                    {cargandoTramites ? (
                      <p className="text-xs text-neutral-500">Cargando…</p>
                    ) : tramitesAgente.length === 0 ? (
                      <p className="text-xs text-neutral-500">Sin trámites generados para este agente.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {tramitesAgente.map(t => (
                          <div
                            key={t.id}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-white/10"
                          >
                            <button
                              onClick={() => navigate(`/tramites/${t.id}`)}
                              className="min-w-0 flex-1 text-left hover:opacity-75 transition"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-purple-600 dark:text-purple-400">{t.folio}</span>
                                <span className="text-xs text-neutral-500 dark:text-white/50 truncate">{t.tipo_label}</span>
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-xs text-neutral-500">{formatFecha(t.fecha_creacion)}</span>
                                {t.custom_estatus_label && (
                                  <span className="text-xs px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-white/10 text-neutral-600 dark:text-white/60">{t.custom_estatus_label}</span>
                                )}
                              </div>
                            </button>
                            <button
                              onClick={() => descargarPDFTramitePremium(t, seleccionado!)}
                              title="Descargar PDF"
                              className="p-1.5 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-900/20 text-neutral-500 hover:text-purple-600 transition shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => adjuntarPDFATramite(t)}
                              title="Adjuntar comprobante PDF a archivos"
                              disabled={adjuntandoPdfId === t.id}
                              className="p-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20 text-neutral-500 hover:text-emerald-600 transition shrink-0 disabled:opacity-50"
                            >
                              {adjuntandoPdfId === t.id
                                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                : <Paperclip className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() => navigate(`/tramites/${t.id}`)}
                              title="Abrir trámite"
                              className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 hover:text-neutral-600 transition shrink-0"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => eliminarTramite(t.id)}
                              title="Eliminar trámite"
                              className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-neutral-500 hover:text-red-500 transition shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Logo personal */}
                  <div className="pt-6 border-t border-neutral-200 dark:border-white/8 space-y-3">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-purple-600" />
                      <p className="text-sm font-semibold text-neutral-800 dark:text-white">Logo personal</p>
                    </div>
                    <p className="text-xs text-neutral-500">
                      Mismo logo que el asesor ve en Mi Marca → Mi Logotipo. Se usa en PDFs y materiales.
                    </p>
                    {errorLogo && (
                      <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" /> {errorLogo}
                      </p>
                    )}
                    <div className="flex items-center gap-4">
                      <div className="w-20 h-20 rounded-xl border-2 border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/5 flex items-center justify-center overflow-hidden shrink-0">
                        {seleccionado.mi_logotipo_url ? (
                          <img src={seleccionado.mi_logotipo_url} alt="Logo" className="w-full h-full object-contain" />
                        ) : (
                          <ImageIcon className="w-8 h-8 text-neutral-200 dark:text-white/15" />
                        )}
                      </div>
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={() => logoFileInputRef.current?.click()}
                          disabled={accionLogo !== null}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-soft dark:border-white/10 text-xs font-medium text-neutral-700 dark:text-white/70 hover:border-accent hover:text-accent-ink disabled:opacity-50 transition-colors bg-surface-card dark:bg-white/5"
                        >
                          {accionLogo === 'subiendo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                          {seleccionado.mi_logotipo_url ? 'Cambiar logo' : 'Subir logo'}
                        </button>
                        {seleccionado.mi_logotipo_url && (
                          <button
                            onClick={handleEliminarLogo}
                            disabled={accionLogo !== null}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-soft dark:border-white/10 text-xs font-medium text-neutral-500 hover:border-red-300 hover:text-red-500 disabled:opacity-50 transition-colors bg-surface-card dark:bg-white/5"
                          >
                            {accionLogo === 'eliminando' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>
                    <input ref={logoFileInputRef} type="file" accept="image/png,image/jpeg,image/jpg" className="hidden" onChange={handleSubirLogo} />
                  </div>

                  {/* Fotos de estudio */}
                  <div className="pt-6 border-t border-neutral-200 dark:border-white/8 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Camera className="w-4 h-4 text-purple-600" />
                        <p className="text-sm font-semibold text-neutral-800 dark:text-white">
                          Fotos de estudio {fotosEstudio.length > 0 && <span className="text-neutral-500 font-normal">({fotosEstudio.length})</span>}
                        </p>
                      </div>
                      <button
                        onClick={() => fotosFileInputRef.current?.click()}
                        disabled={subiendoFoto}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-medium transition disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {subiendoFoto ? 'Subiendo…' : 'Subir fotos'}
                      </button>
                      <input ref={fotosFileInputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleUploadFoto} />
                    </div>
                    {errorFotos && <p className="text-sm text-red-500">{errorFotos}</p>}
                    {loadingFotos ? (
                      <p className="text-xs text-neutral-500 py-2">Cargando fotos…</p>
                    ) : fotosEstudio.length === 0 ? (
                      <p className="text-xs text-neutral-500 text-center py-3">Sin fotos de estudio para este asesor</p>
                    ) : (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {fotosEstudio.map(foto => (
                          <div key={foto.name} className="group relative aspect-square rounded-lg overflow-hidden bg-neutral-100 dark:bg-white/5 border border-neutral-200 dark:border-white/8">
                            <img src={foto.url} alt={foto.name} className="w-full h-full object-cover transition group-hover:scale-105" />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100">
                              <button onClick={() => setFotoAmpliada(foto)} className="w-7 h-7 rounded-full bg-white/90 flex items-center justify-center hover:bg-white transition">
                                <ZoomIn className="w-3.5 h-3.5 text-neutral-800" />
                              </button>
                              <button onClick={() => handleEliminarFoto(foto)} disabled={eliminandoFoto === foto.name} className="w-7 h-7 rounded-full bg-red-500/90 flex items-center justify-center hover:bg-red-600 transition disabled:opacity-60">
                                <Trash2 className="w-3.5 h-3.5 text-white" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Contenido semanal de Publicidad */}
                  <div className="pt-6 border-t border-neutral-200 dark:border-white/8 space-y-3">
                    <div className="flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-purple-600" />
                      <p className="text-sm font-semibold text-neutral-800 dark:text-white">Contenido semanal (Publicidad)</p>
                    </div>
                    <p className="text-xs text-neutral-500">
                      Sube el diseño de esta semana para {seleccionado.nombre}. Aparecerá en su pestaña "Mis Diseños" de Publicidad.
                    </p>

                    <input
                      type="text"
                      value={tituloNuevoDiseno}
                      onChange={e => setTituloNuevoDiseno(e.target.value)}
                      placeholder="Título (opcional, ej. Semana del 4 de agosto)"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/5 text-neutral-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />

                    {archivoPendiente && previewPendienteUrl ? (
                      <div className="rounded-xl border-2 border-purple-300 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-900/10 p-3 space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-16 h-16 rounded-lg overflow-hidden bg-neutral-200 dark:bg-white/10 shrink-0 flex items-center justify-center">
                            {archivoPendiente.type.startsWith('video/') ? (
                              <video src={previewPendienteUrl} className="w-full h-full object-cover" muted />
                            ) : (
                              <img src={previewPendienteUrl} alt="" className="w-full h-full object-cover" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-neutral-800 dark:text-white truncate">{archivoPendiente.name}</p>
                            <p className="text-xs text-neutral-500">{(archivoPendiente.size / 1024 / 1024).toFixed(1)} MB · confirma para subirlo</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={confirmarSubidaPendiente}
                            disabled={subiendoDiseno}
                            className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold transition disabled:opacity-60"
                          >
                            {subiendoDiseno ? (
                              <><Loader2 className="w-4 h-4 animate-spin" /> Subiendo...</>
                            ) : (
                              <><CheckCircle className="w-4 h-4" /> Confirmar subida</>
                            )}
                          </button>
                          <button
                            onClick={cancelarArchivoPendiente}
                            disabled={subiendoDiseno}
                            className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-white/10 text-sm text-neutral-600 dark:text-white/60 hover:bg-neutral-100 dark:hover:bg-white/5 transition disabled:opacity-60"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <label
                        onDragOver={e => { e.preventDefault(); setArrastrandoDiseno(true); }}
                        onDragLeave={e => { e.preventDefault(); setArrastrandoDiseno(false); }}
                        onDrop={e => {
                          e.preventDefault();
                          setArrastrandoDiseno(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) seleccionarArchivoPendiente(file);
                        }}
                        className={`flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-xl border-2 border-dashed cursor-pointer text-sm font-medium transition ${
                          arrastrandoDiseno
                            ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20 text-purple-700'
                            : 'border-purple-300 dark:border-purple-800 text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-900/10'
                        }`}
                      >
                        <Upload className="w-4 h-4" /> {arrastrandoDiseno ? 'Suelta aquí' : 'Subir imagen o video (o arrástralo aquí)'}
                        <input
                          type="file"
                          accept="image/*,video/*"
                          className="hidden"
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) seleccionarArchivoPendiente(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    )}

                    {errorDiseno && (
                      <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {errorDiseno}
                      </p>
                    )}
                    {avisoDiseno && (
                      <p className="flex items-center gap-2 text-sm text-amber-600 dark:text-amber-400 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {avisoDiseno}
                      </p>
                    )}

                    {cargandoDisenos ? (
                      <LoadingState text="Cargando contenido..." compact />
                    ) : disenosAgente.length === 0 ? (
                      <p className="text-xs text-neutral-500 text-center py-3">Aún no se ha subido contenido para este agente</p>
                    ) : (
                      <div className="space-y-2">
                        {disenosAgente.map(d => (
                          <div key={d.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-neutral-200 dark:border-white/10">
                            <div className="w-11 h-11 rounded-lg bg-neutral-100 dark:bg-white/5 overflow-hidden shrink-0 flex items-center justify-center">
                              {d.tipo === 'video' ? (
                                <VideoIcon className="w-4 h-4 text-neutral-500" />
                              ) : d.thumbnail_url ? (
                                <img src={d.thumbnail_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-neutral-500" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-neutral-700 dark:text-white/80 truncate">{d.titulo || 'Sin título'}</p>
                              <p className="text-xs text-neutral-500">{formatFecha(d.created_at)}</p>
                            </div>
                            <button
                              onClick={() => eliminarDisenoAgente(d.id)}
                              className="p-2 text-neutral-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-all shrink-0"
                              title="Eliminar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>

    {mostrarNuevoAgente && (
      <UserModal
        user={null}
        lockRoleToAgente
        onClose={() => setMostrarNuevoAgente(false)}
        onSave={() => { setMostrarNuevoAgente(false); cargarAgentes(); }}
      />
    )}

    {fotoAmpliada && (
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        onClick={() => setFotoAmpliada(null)}
      >
        <button
          className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
          onClick={() => setFotoAmpliada(null)}
        >
          <X className="w-5 h-5 text-white" />
        </button>
        <img
          src={fotoAmpliada.url}
          alt={fotoAmpliada.name}
          className="max-h-[90vh] max-w-[90vw] rounded-xl object-contain"
          onClick={e => e.stopPropagation()}
        />
      </div>
    )}
    </>
  );
}





