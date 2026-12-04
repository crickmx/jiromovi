import { useState, useEffect } from 'react';
import { supabase, supabaseUrl } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { PaymentFields } from './PaymentFields';
import { BaseModal } from './BaseModal';
import { ImageUploader } from './ImageUploader';
import { ExpedienteSection } from './ExpedienteSection';
import { User, Mail, Phone, Building2, Image, FileText, Calendar, Smartphone, Laptop, Palette, Shield, Send, CheckCircle, MapPin, Link2, Search, X, Loader2, TriangleAlert, Fingerprint } from 'lucide-react';
import type { Database } from '../lib/database.types';
import { quienOcupaCorreo, liberarCorreoOcupado, dejarSolicitudAlta, nombreDeOcupante } from '../lib/correoOcupado';
import UbicacionPicker, { type UbicacionValue } from './ubicacion/UbicacionPicker';
import { useRoles } from '../hooks/useRoles';
import AgentTramiteTeamsSection from './tramites/AgentTramiteTeamsSection';
import PerfilAsistenciaTab from './asistencia/PerfilAsistenciaTab';
import {
  searchSicasVendors,
  getSicasVendorByVendId,
  parseSicasVendorName,
  computeSicasSlug,
  matchOficinaId,
  vincularAgenteDelCatalogo,
  agenteDelCatalogoDeUsuario,
  type SicasVendorOption,
} from '../lib/sicasVendorLink';
import { syncUserTramiteTeamAssignments, puedeTenerEquiposTramite } from '../lib/tramiteTeamAssignments';
import { obtenerDatosPrivados, USUARIO_COLUMNAS } from '../lib/usuarioColumnas';

type Usuario = Database['public']['Tables']['usuarios']['Row'];
type Oficina = Database['public']['Tables']['oficinas']['Row'];

type UsuarioModal = Usuario & {
  rol_id?: string | null;
  seguros_express_habilitado?: boolean | null;
  es_desarrollador?: boolean | null;
  ubicacion_lat?: number | null;
  ubicacion_lng?: number | null;
  ubicacion_direccion_manual?: string | null;
  ubicacion_metodo?: string | null;
  id_sicas?: string | null;
  nombre_sicas?: string | null;
};

interface ModuloSistema {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  categoria: string | null;
  activo: boolean;
  orden: number;
}

interface PermisoAdicional {
  modulo_id: string;
  modulo_codigo: string;
}

interface UserModalProps {
  user: Usuario | null;
  onClose: () => void;
  onSave: () => void;
  /** Si es true, el modal solo permite crear/asignar el rol "Agente" (usado desde Marketing Admin). */
  lockRoleToAgente?: boolean;
}

type TabType = 'general' | 'contact' | 'images' | 'payment' | 'other';

export function UserModal({ user, onClose, onSave, lockRoleToAgente = false }: UserModalProps) {
  const { usuario: currentUser } = useAuth();
  const { isImpersonating } = useImpersonation();
  const isGerente = currentUser?.rol === 'Gerente';
  const isAdmin = currentUser?.rol === 'Administrador';
  const isSaveBlocked = isImpersonating;
  const { roles: catalogoRoles } = useRoles();
  const editableUser = user as UsuarioModal | null;

  const [activeTab, setActiveTab] = useState<TabType>('general');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);

  const [formData, setFormData] = useState({
    nombre: '',
    apellidos: '',
    rol: (lockRoleToAgente ? 'Agente' : 'Empleado') as 'Administrador' | 'Gerente' | 'Empleado' | 'Agente',
    rol_id: '' as string,
    puesto: '',
    oficina_id: '',
    web_slug: '',
    fecha_nacimiento: '',
    fecha_ingreso: '',
    celular_personal: '',
    email_personal: '',
    celular_laboral: '',
    email_laboral: '',
    extension_telefonica: '',
    regimen_fiscal_id: '',
    banco: '',
    clabe: '',
    dias_vacaciones_disponibles: 0,
    equipo_computo: '',
    equipo_celular: '',
    plan_mkt_premium: false,
    seguros_express_habilitado: false,
    es_desarrollador: false,
  });
  const [ubic, setUbic] = useState<UbicacionValue>({ lat: null, lng: null, direccion_manual: null, metodo: null });
  const [oficinas, setOficinas] = useState<Oficina[]>([]);
  const [modulosSistema, setModulosSistema] = useState<ModuloSistema[]>([]);
  const [permisosAdicionales, setPermisosAdicionales] = useState<string[]>([]);
  const [oficinasAdicionales, setOficinasAdicionales] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sendingAccess, setSendingAccess] = useState(false);
  const [accessSent, setAccessSent] = useState(false);
  const [tramiteTeamIds, setTramiteTeamIds] = useState<string[]>([]);
  const [tramiteTeamState, setTramiteTeamState] = useState<{ ready: boolean; valid: boolean; missingCategories: string[]; hidratado?: boolean }>({
    ready: false,
    valid: false,
    missingCategories: [],
  });

  // Datos bancarios del usuario que se edita. No vienen en la lista del Directorio
  // (desde el 23/10 se leen aparte, ver usuarioColumnas.ts). Hasta saber si se
  // pudieron leer, NO se mandan al guardar: antes el formulario los mandaba vacíos
  // y borraba el banco y la CLABE de cualquiera que se editara desde el Directorio.
  const [datosBancariosCargados, setDatosBancariosCargados] = useState(false);

  // El modal ESCRIBE 16 columnas que la lista que lo abre no le pasa (el
  // `.select()` del Directorio trae 18 de las 28 que se guardan). Mientras no
  // se confirme que el perfil completo se pudo leer, esas columnas NO se
  // mandan: `undefined` se cae del JSON y la edge function lo ignora, mientras
  // que el `|| null` de un campo vacío SÍ se escribe y borra el dato.
  // Es el mismo candado que arriba, por la misma razón.
  const [perfilCompletoCargado, setPerfilCompletoCargado] = useState(false);

  // Enlace con "usuario SICAS" (catálogo de vendedores)
  const canLinkSicas = isAdmin || isGerente;
  const [sicasLink, setSicasLink] = useState<SicasVendorOption | null>(null);
  const [sicasTouched, setSicasTouched] = useState(false);
  const [sicasSearch, setSicasSearch] = useState('');
  const [sicasResults, setSicasResults] = useState<SicasVendorOption[]>([]);
  const [sicasSearching, setSicasSearching] = useState(false);
  const [sicasOpen, setSicasOpen] = useState(false);

  const DRAFT_KEY = 'userModal_new_draft';

  // Cargar borrador al abrir (solo al crear, no al editar)
  useEffect(() => {
    if (!user) {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        try { setFormData(prev => ({ ...prev, ...JSON.parse(saved) })); } catch {}
      }
    }
  }, []);

  // Guardar borrador en cada cambio (solo al crear)
  useEffect(() => {
    if (!user) localStorage.setItem(DRAFT_KEY, JSON.stringify(formData));
  }, [formData, user]);

  useEffect(() => {
    if (isGerente && currentUser?.oficina_id) {
      setFormData(prev => ({ ...prev, oficina_id: currentUser.oficina_id || '' }));
    }
  }, [isGerente, currentUser]);

  useEffect(() => {
    let cancelado = false;
    loadOficinas();
    loadModulosSistema();
    if (editableUser) {
      setFormData({
        nombre: editableUser.nombre,
        apellidos: editableUser.apellidos,
        rol: lockRoleToAgente ? 'Agente' : editableUser.rol,
        rol_id: lockRoleToAgente ? '' : (editableUser.rol_id ?? ''),
        puesto: editableUser.puesto,
        oficina_id: editableUser.oficina_id || '',
        web_slug: editableUser.web_slug || '',
        fecha_nacimiento: editableUser.fecha_nacimiento || '',
        fecha_ingreso: editableUser.fecha_ingreso || '',
        celular_personal: editableUser.celular_personal,
        email_personal: editableUser.email_personal,
        celular_laboral: editableUser.celular_laboral,
        email_laboral: editableUser.email_laboral,
        extension_telefonica: editableUser.extension_telefonica,
        regimen_fiscal_id: editableUser.regimen_fiscal_id || '',
        banco: editableUser.banco || '',
        clabe: editableUser.clabe || '',
        dias_vacaciones_disponibles: editableUser.dias_vacaciones_disponibles || 0,
        equipo_computo: editableUser.equipo_computo || '',
        equipo_celular: editableUser.equipo_celular || '',
        plan_mkt_premium: editableUser.plan_mkt_premium || false,
        seguros_express_habilitado: editableUser.seguros_express_habilitado || false,
        es_desarrollador: editableUser.es_desarrollador || false,
      });
      setUbic({
        lat: editableUser.ubicacion_lat ?? null,
        lng: editableUser.ubicacion_lng ?? null,
        direccion_manual: editableUser.ubicacion_direccion_manual ?? null,
        metodo: editableUser.ubicacion_metodo ?? null,
      });
      loadPermisosAdicionales(editableUser.id);
      loadOficinasAdicionales(editableUser.id);

      setDatosBancariosCargados(false);
      obtenerDatosPrivados([editableUser.id]).then((mapa) => {
        const privados = mapa.get(editableUser.id);
        if (!privados) return;
        setFormData(prev => ({ ...prev, banco: privados.banco || '', clabe: privados.clabe || '' }));
        setDatosBancariosCargados(true);
      });

      // El perfil completo, de la tabla y no de la lista. La lista que abre
      // este modal manda solo las columnas que ELLA necesita para pintar sus
      // renglones, y el modal guarda muchas más: sin esto, fecha de nacimiento,
      // fecha de ingreso, régimen fiscal, días de vacaciones, extensión, equipo
      // asignado y la ubicación salían vacíos y se iban en NULL al guardar.
      // Se pide por la lista canónica (`USUARIO_COLUMNAS`) y no con `*`, porque
      // un `*` sobre `usuarios` truena: los datos bancarios no tienen grant.
      setPerfilCompletoCargado(false);
      supabase
        .from('usuarios')
        .select(USUARIO_COLUMNAS)
        .eq('id', editableUser.id)
        .maybeSingle()
        .then(({ data: perfil, error: perfilError }) => {
          // Si el modal ya se cerró o pasó a OTRO usuario, esta respuesta es de
          // alguien más: aplicarla pondría la fecha de nacimiento de A en el
          // formulario de B, y el siguiente Guardar la escribiría.
          if (cancelado || !perfil) {
            if (perfilError) console.error('[UserModal] No se pudo leer el perfil completo:', perfilError.message);
            return;
          }
          const u = perfil as unknown as UsuarioModal;
          setFormData(prev => ({
            ...prev,
            fecha_nacimiento: u.fecha_nacimiento || '',
            fecha_ingreso: u.fecha_ingreso || '',
            extension_telefonica: u.extension_telefonica || '',
            regimen_fiscal_id: u.regimen_fiscal_id || '',
            dias_vacaciones_disponibles: u.dias_vacaciones_disponibles || 0,
            equipo_computo: u.equipo_computo || '',
            equipo_celular: u.equipo_celular || '',
            plan_mkt_premium: u.plan_mkt_premium || false,
            seguros_express_habilitado: u.seguros_express_habilitado || false,
            es_desarrollador: u.es_desarrollador || false,
          }));
          setUbic({
            lat: u.ubicacion_lat ?? null,
            lng: u.ubicacion_lng ?? null,
            direccion_manual: u.ubicacion_direccion_manual ?? null,
            metodo: u.ubicacion_metodo ?? null,
          });
          setPerfilCompletoCargado(true);
        });

      // Prellenar el chip de enlace SICAS si el usuario ya tiene id_sicas.
      const existingIdSicas = editableUser.id_sicas;
      if (existingIdSicas && String(existingIdSicas).trim()) {
        const vendId = String(existingIdSicas).trim();
        getSicasVendorByVendId(vendId).then((v) => {
          setSicasLink(
            v ?? {
              id: '',
              vend_id: vendId,
              vend_nombre: editableUser.nombre_sicas || vendId,
              desp_nombre: null,
              movi_user_id: editableUser.id,
              status: 'active',
            }
          );
        });
      } else {
        setSicasLink(null);
        setTramiteTeamIds([]);
        setTramiteTeamState({ ready: false, valid: false, missingCategories: [] });
        // Sin ID de SICAS todavía puede estar mapeado a un agente del catálogo
        // del Excel. Sin esto el modal diría "sin enlace" sobre un usuario que
        // sí lo tiene, y alguien lo volvería a enlazar.
        if (editableUser.id) {
          agenteDelCatalogoDeUsuario(editableUser.id).then(v => { if (v) setSicasLink(v); });
        }
      }
      setSicasTouched(false);
    }
    return () => { cancelado = true; };
  }, [editableUser]);

  // Búsqueda de vendedores SICAS (con debounce) mientras el buscador está abierto.
  useEffect(() => {
    if (!canLinkSicas || !sicasOpen) return;
    let cancelled = false;
    setSicasSearching(true);
    const handle = setTimeout(async () => {
      const results = await searchSicasVendors(sicasSearch);
      if (!cancelled) {
        setSicasResults(results);
        setSicasSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [sicasSearch, sicasOpen, canLinkSicas]);

  const loadOficinas = async () => {
    const { data } = await supabase
      .from('oficinas')
      .select('*')
      .eq('activa', true)
      .order('nombre');
    if (data) setOficinas(data);
  };

  const loadModulosSistema = async () => {
    const { data } = await supabase
      .from('modulos_sistema')
      .select('*')
      .eq('activo', true)
      .order('orden, nombre');
    if (data) setModulosSistema(data);
  };

  const loadPermisosAdicionales = async (userId: string) => {
    const { data } = await supabase
      .from('permisos_adicionales_gerente')
      .select('modulo_id')
      .eq('usuario_id', userId);
    if (data) {
      setPermisosAdicionales(data.map(p => p.modulo_id));
    }
  };

  const togglePermisoModulo = (moduloId: string) => {
    setPermisosAdicionales(prev => {
      if (prev.includes(moduloId)) {
        return prev.filter(id => id !== moduloId);
      } else {
        return [...prev, moduloId];
      }
    });
  };

  const loadOficinasAdicionales = async (userId: string) => {
    const { data } = await supabase
      .from('usuario_oficinas_adicionales')
      .select('oficina_id')
      .eq('usuario_id', userId);
    if (data) {
      setOficinasAdicionales(data.map(o => o.oficina_id));
    }
  };

  const toggleOficinaAdicional = (oficinaId: string) => {
    setOficinasAdicionales(prev =>
      prev.includes(oficinaId) ? prev.filter(id => id !== oficinaId) : [...prev, oficinaId]
    );
  };

  const saveOficinasAdicionales = async (userId: string) => {
    try {
      await supabase
        .from('usuario_oficinas_adicionales')
        .delete()
        .eq('usuario_id', userId);

      if (oficinasAdicionales.length > 0) {
        const { error: insertError } = await supabase
          .from('usuario_oficinas_adicionales')
          .insert(oficinasAdicionales.map(oficina_id => ({
            usuario_id: userId,
            oficina_id,
            created_by: currentUser?.id,
          })));
        if (insertError) throw insertError;
      }
    } catch (err) {
      console.error('Error saving additional oficinas:', err);
      throw err;
    }
  };

  const savePermisosAdicionales = async (userId: string) => {
    try {
      // Primero eliminar permisos existentes
      await supabase
        .from('permisos_adicionales_gerente')
        .delete()
        .eq('usuario_id', userId);

      // Luego insertar los nuevos permisos
      if (permisosAdicionales.length > 0) {
        const permisosToInsert = permisosAdicionales.map(moduloId => ({
          usuario_id: userId,
          modulo_id: moduloId,
          asignado_por: currentUser?.id,
        }));

        const { error: insertError } = await supabase
          .from('permisos_adicionales_gerente')
          .insert(permisosToInsert);

        if (insertError) throw insertError;
      }
    } catch (err) {
      console.error('Error saving additional permissions:', err);
      throw err;
    }
  };

  const handleSelectSicasVendor = (vendor: SicasVendorOption) => {
    setSicasLink(vendor);
    setSicasTouched(true);
    setSicasOpen(false);
    setSicasSearch('');
    setSicasResults([]);

    // Enlazar NO es reescribir al usuario. Antes esto pisaba nombre, apellidos,
    // rol, puesto, oficina y slug con lo que dijera SICAS — y SICAS trae erratas
    // ("ARON" por "AARON"), así que enlazar a alguien le estropeaba la ficha.
    // Solo se llena lo que esté vacío, que es la única parte útil del autollenado:
    // dar de alta a un agente nuevo sin teclear sus datos dos veces.
    const parsed = parseSicasVendorName(vendor.vend_nombre);
    const slug = computeSicasSlug(parsed);
    const oficinaMatch = isGerente ? '' : matchOficinaId(vendor.desp_nombre, oficinas);
    const siVacio = (actual: string | undefined, propuesto: string) =>
      (actual ?? '').trim() ? (actual as string) : propuesto;

    setFormData((prev) => ({
      ...prev,
      nombre: siVacio(prev.nombre, parsed.nombre),
      apellidos: siVacio(prev.apellidos, parsed.apellidos),
      rol: (prev.rol ?? '').trim() ? prev.rol : 'Agente',
      puesto: siVacio(prev.puesto, 'Agente'),
      web_slug: siVacio(prev.web_slug, slug),
      oficina_id: siVacio(prev.oficina_id, oficinaMatch || ''),
    }));
  };

  const handleRemoveSicasLink = () => {
    setSicasLink(null);
    setSicasTouched(true);
    setSicasOpen(false);
    setSicasSearch('');
    setSicasResults([]);
  };

  // Marca el vendedor SICAS como vinculado al usuario (o desvinculado si se removió).
  const persistSicasLink = async (userId: string) => {
    if (!sicasTouched) return;
    try {
      if (sicasLink && sicasLink.id) {
        // Vendedor con contraparte en SICAS: el RPC escribe su lado y un trigger
        // crea el mapeo de trámites (`maestro_usuario_agente`) — el mismo que
        // edita Admin › Base de Datos › "Mapeo MOVI ↔ Agente".
        const { error: rpcError } = await supabase.rpc('link_vendor_to_user', {
          p_vendor_id: sicasLink.id,
          p_movi_user_id: userId,
          p_linked_by: currentUser?.id ?? null,
        });
        if (rpcError) throw rpcError;
      } else if (sicasLink?.agente_id) {
        // Solo existe en el catálogo del Excel: no hay RPC de SICAS que llamar,
        // se escribe directo el mapeo de trámites.
        const res = await vincularAgenteDelCatalogo(sicasLink.agente_id, userId);
        if (!res.success) throw new Error(res.error);
      } else {
        // Se desvinculó
        await supabase.rpc('unlink_vendor_from_user', {
          p_vendor_id: null,
          p_movi_user_id: userId,
        });
        // El RPC solo conoce el lado de SICAS; un agente del Excel no pasa por ahí.
        await supabase.from('maestro_usuario_agente').delete().eq('user_id', userId);
      }
    } catch (err) {
      console.error('Error sincronizando enlace SICAS del usuario:', err);
    }
  };

  const validateSlug = (slug: string): boolean => {
    if (!slug) return true;
    const slugRegex = /^[a-z0-9-]+$/;
    return slugRegex.test(slug);
  };

  const canManageTramiteTeams = isAdmin;
  const puedeAsignarEquiposTramite = canManageTramiteTeams && puedeTenerEquiposTramite(formData.rol);
  // Cubrir TODAS las categorías solo se le exige al Agente: obligar lo mismo a un
  // Administrador bloquearía editarlo por algo que no se le había pedido nunca.
  const mustValidateTramiteTeams = canManageTramiteTeams && formData.rol === 'Agente';
  // Faltarle equipos ya NO impide guardar: impide ACTIVARLO. Antes bloqueaba el
  // botón entero, así que corregirle el teléfono a un agente sin equipos era
  // imposible — y la única salida era asignarle equipos que quizá no le tocan.
  const faltanEquiposTramite =
    mustValidateTramiteTeams && tramiteTeamState.ready && !tramiteTeamState.valid;

  const uploadImage = async (file: File, bucket: string, userId: string): Promise<string | null> => {
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${userId}-${Date.now()}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(filePath, file, { upsert: true });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from(bucket)
        .getPublicUrl(filePath);

      return publicUrl;
    } catch (err) {
      console.error(`Error uploading to ${bucket}:`, err);
      return null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveBlocked) {
      setError('No puedes modificar datos en modo de visualizacion.');
      return;
    }
    setLoading(true);
    setError('');

    try {
      // Validar campos obligatorios
      if (!formData.email_laboral) {
        setError('El email laboral es obligatorio');
        setLoading(false);
        return;
      }

      if (!formData.celular_laboral) {
        setError('El celular laboral es obligatorio');
        setLoading(false);
        return;
      }

      if (!formData.oficina_id) {
        setError('La oficina es obligatoria');
        setLoading(false);
        return;
      }

      if (formData.web_slug && !validateSlug(formData.web_slug)) {
        setError('El slug solo puede contener letras minúsculas, números y guiones');
        setLoading(false);
        return;
      }

      if (formData.web_slug) {
        const { data: existingSlug } = await supabase
          .from('usuarios')
          .select('id')
          .eq('web_slug', formData.web_slug)
          .maybeSingle();

        if (existingSlug && (!user || existingSlug.id !== user.id)) {
          setError(`El slug "${formData.web_slug}" ya está en uso. Por favor elige otro.`);
          setLoading(false);
          return;
        }
      }

      // Un usuario nuevo nace ACTIVO (`create-user` lo inserta así), y un agente
      // activo sí necesita sus equipos. Editar a uno que ya existe no se bloquea:
      // ahí lo que se impide es activarlo, desde el botón del directorio.
      if (!user && faltanEquiposTramite) {
        setError(`Para dar de alta a un agente hace falta un equipo en cada categoría. Faltan: ${tramiteTeamState.missingCategories.join(', ')}`);
        setLoading(false);
        return;
      }

      if (user) {
        // Editar usuario existente
        let avatarUrl = user.imagen_perfil_url;
        let logoUrl = user.mi_logotipo_url;

        // Subir avatar si hay uno nuevo
        if (avatarFile) {
          const url = await uploadImage(avatarFile, 'avatars', user.id);
          if (url) avatarUrl = url;
        }

        // Subir logo si hay uno nuevo
        if (logoFile) {
          const url = await uploadImage(logoFile, 'usuarios-logos', user.id);
          if (url) logoUrl = url;
        }

        const updateData: Partial<UsuarioModal> = {
          nombre: formData.nombre,
          apellidos: formData.apellidos,
          rol: formData.rol,
          puesto: formData.puesto,
          oficina_id: formData.oficina_id || null,
          web_slug: formData.web_slug || null,
          ...(formData.rol_id ? { rol_id: formData.rol_id } : {}),
          celular_personal: formData.celular_personal,
          email_personal: formData.email_personal,
          celular_laboral: formData.celular_laboral,
          email_laboral: formData.email_laboral,
          // Solo si se pudieron leer: si no, se mandarían vacíos y se borrarían.
          banco: datosBancariosCargados ? formData.banco : undefined,
          clabe: datosBancariosCargados ? formData.clabe : undefined,
          imagen_perfil_url: avatarUrl,
          mi_logotipo_url: logoUrl,
          updated_at: new Date().toISOString(),
        };

        // Todo lo que NO viene en la lista que abre este modal, sino del perfil
        // completo. Si esa lectura falló, no se manda nada de esto: mandarlo
        // vacío es borrarlo. `undefined` se cae del JSON y update-user lo
        // ignora (`if (userData.x !== undefined)`); un `null` sí se escribe.
        if (perfilCompletoCargado) {
          updateData.fecha_nacimiento = formData.fecha_nacimiento || null;
          updateData.fecha_ingreso = formData.fecha_ingreso || null;
          updateData.extension_telefonica = formData.extension_telefonica;
          updateData.regimen_fiscal_id = formData.regimen_fiscal_id || null;
          updateData.dias_vacaciones_disponibles = formData.dias_vacaciones_disponibles;
          updateData.equipo_computo = formData.equipo_computo || null;
          updateData.equipo_celular = formData.equipo_celular || null;
          updateData.plan_mkt_premium = formData.plan_mkt_premium;
          updateData.seguros_express_habilitado = formData.seguros_express_habilitado;
          updateData.es_desarrollador = formData.es_desarrollador;
          updateData.ubicacion_lat = ubic.lat;
          updateData.ubicacion_lng = ubic.lng;
          updateData.ubicacion_direccion_manual = ubic.direccion_manual;
          updateData.ubicacion_metodo = ubic.metodo;
        }
        const ubicCambio =
          (editableUser?.ubicacion_lat ?? null) !== ubic.lat ||
          (editableUser?.ubicacion_lng ?? null) !== ubic.lng ||
          (editableUser?.ubicacion_direccion_manual ?? null) !== ubic.direccion_manual ||
          (editableUser?.ubicacion_metodo ?? null) !== ubic.metodo;
        if (ubicCambio) updateData.ubicacion_updated_at = new Date().toISOString();

        // Edición server-side con service role para evitar bloqueos de RLS.
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          setError('No hay sesión activa');
          setLoading(false);
          return;
        }

        const updateRequest = {
          userId: user.id,
          userData: {
            ...updateData,
            ...(sicasTouched ? {
              id_sicas: sicasLink?.vend_id ?? null,
              nombre_sicas: sicasLink?.vend_nombre ?? null,
            } : {}),
          },
        };

        const response = await fetch(
          `${supabaseUrl}/functions/v1/update-user`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`,
            },
            body: JSON.stringify(updateRequest),
          }
        );

        const result = await response.json();

        if (!response.ok) {
          const errorMessage = result.error || 'Error al actualizar el usuario';
          const detailsMessage = result.details ? ` (${result.details})` : '';
          throw new Error(errorMessage + detailsMessage);
        }

        await persistSicasLink(user.id);

        // Guardar permisos y oficinas adicionales si es Gerente
        if (formData.rol === 'Gerente' && isAdmin) {
          await savePermisosAdicionales(user.id);
          await saveOficinasAdicionales(user.id);
        }

        // ⚠️ Guardar los equipos con la lista vacía NO es "no guardar nada":
        // `planearReglasDeEquipo` manda a `desactivar` TODA regla que no venga
        // en la selección. Si el selector todavía no había leído los equipos
        // actuales —o su lectura falló— guardar aquí se los BORRA, sin ningún
        // error y con el modal cerrándose como si todo hubiera salido bien.
        //
        // Y nadie lo detiene: la exigencia de cubrir todas las categorías es
        // solo del Agente (`mustValidateTramiteTeams`), así que a un
        // Administrador o a un Empleado se le va en silencio. Lo señaló
        // Ricardo el 23/11.
        //
        // Con `hidratado` en false no se toca nada: es el mismo candado que
        // `perfilCompletoCargado` y `datosBancariosCargados`, y por lo mismo.
        if (puedeAsignarEquiposTramite && tramiteTeamState.hidratado) {
          await syncUserTramiteTeamAssignments(user.id, tramiteTeamIds, formData.rol);
        }
      } else {
        // Crear usuario nuevo
        if (!formData.email_laboral) {
          setError('E-mail laboral es requerido para crear un usuario');
          setLoading(false);
          return;
        }

        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          setError('No hay sesión activa');
          setLoading(false);
          return;
        }

        const requestBody = {
          userData: {
            nombre: formData.nombre,
            apellidos: formData.apellidos,
            rol: formData.rol,
            email_laboral: formData.email_laboral,
            puesto: formData.puesto,
            oficina_id: formData.oficina_id || null,
            fecha_nacimiento: formData.fecha_nacimiento || null,
            fecha_ingreso: formData.fecha_ingreso || null,
            celular_personal: formData.celular_personal,
            email_personal: formData.email_personal,
            celular_laboral: formData.celular_laboral,
            extension_telefonica: formData.extension_telefonica,
            web_slug: formData.web_slug,
            regimen_fiscal_id: formData.regimen_fiscal_id || null,
            banco: formData.banco,
            clabe: formData.clabe,
            dias_vacaciones_disponibles: formData.dias_vacaciones_disponibles,
            equipo_computo: formData.equipo_computo || null,
            equipo_celular: formData.equipo_celular || null,
            plan_mkt_premium: formData.plan_mkt_premium,
            seguros_express_habilitado: formData.seguros_express_habilitado,
            es_desarrollador: formData.es_desarrollador,
            ubicacion_lat: ubic.lat,
            ubicacion_lng: ubic.lng,
            ubicacion_direccion_manual: ubic.direccion_manual,
            ubicacion_metodo: ubic.metodo,
            tramite_group_ids: mustValidateTramiteTeams ? tramiteTeamIds : undefined,
          },
        };

        // El correo puede estar ocupado por alguien que NO se ve en MOVI: un
        // usuario dado de baja o una cuenta huérfana sin ficha. Antes el alta
        // moría aquí con el mensaje crudo de Supabase ("already registered") y
        // no había forma de seguir ni de saber quién lo tenía.
        const ocupante = await quienOcupaCorreo(formData.email_laboral);
        if (ocupante) {
          const quien = nombreDeOcupante(ocupante);

          // Quien no es Administrador no puede quitarle el correo a nadie, pero
          // tampoco tiene por qué perder lo que ya capturó.
          if (!isAdmin) {
            const res = await dejarSolicitudAlta({
              datos: requestBody.userData as unknown as Record<string, unknown>,
              emailSolicitado: formData.email_laboral,
              solicitadoPor: currentUser?.id ?? '',
              ocupadoPor: ocupante.motivo === 'huerfano_auth' ? null : ocupante.user_id,
            });
            setLoading(false);
            if (!res.success) {
              setError(`Ese correo ya está ocupado y no se pudo dejar la solicitud: ${res.error ?? ''}`);
              return;
            }
            alert(
              `El correo ${formData.email_laboral} ya está ocupado por ${quien}.

` +
              'El usuario NO se creó todavía: la solicitud quedó guardada con todos los datos que capturaste ' +
              'y un Administrador tiene que autorizarla.'
            );
            onSave();
            onClose();
            return;
          }

          const aviso = ocupante.visible
            ? `⚠ El correo ${formData.email_laboral} lo usa ${quien} (${ocupante.rol ?? 'sin rol'}), que SÍ aparece en MOVI.

` +
              'Si continúas, esa persona se queda SIN PODER INICIAR SESIÓN hasta que se le ponga otro correo.'
            : `El correo ${formData.email_laboral} lo tiene ${quien}, que ya no aparece en MOVI.

` +
              'Liberarlo no afecta a nadie: su historial se conserva igual.';

          if (!confirm(`${aviso}

¿Liberarlo y usarlo para este usuario?`)) {
            setLoading(false);
            return;
          }

          const liberado = await liberarCorreoOcupado(formData.email_laboral, ocupante.visible);
          if (!liberado.success) {
            setError(liberado.error ?? 'No se pudo liberar el correo');
            setLoading(false);
            return;
          }
        }

        const response = await fetch(
          `${supabaseUrl}/functions/v1/create-user`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`,
            },
            body: JSON.stringify(requestBody),
          }
        );

        const result = await response.json();

        if (!response.ok) {
          const errorMessage = result.error || 'Error al crear el usuario';
          const detailsMessage = result.details ? ` (${result.details})` : '';
          throw new Error(errorMessage + detailsMessage);
        }

        // Equipos de trámite al dar de alta: los del Agente los valida y guarda la
        // edge function (exige cubrir todas las categorías); los de cualquier otro
        // rol se guardan aquí, por la misma ruta que usa el admin al editar.
        if (result.userId && puedeAsignarEquiposTramite && !mustValidateTramiteTeams && tramiteTeamIds.length > 0) {
          await syncUserTramiteTeamAssignments(result.userId, tramiteTeamIds, formData.rol);
        }

        // Si se creó el usuario y hay imágenes, subirlas ahora
        let avatarUrl: string | null = null;
        let logoUrl: string | null = null;
        if (result.userId && (avatarFile || logoFile)) {
          const userId = result.userId;

          if (avatarFile) {
            avatarUrl = await uploadImage(avatarFile, 'avatars', userId);
          }

          if (logoFile) {
            logoUrl = await uploadImage(logoFile, 'usuarios-logos', userId);
          }
        }

        // Asignar el rol del catálogo (rol_id). La edge function crea con `rol` (base);
        // aquí fijamos el rol específico elegido (que el trigger de BD solo pone por defecto).
        if (result.userId) {
          const postCreateUpdate: Record<string, unknown> = {};
          if (formData.rol_id) postCreateUpdate.rol_id = formData.rol_id;
          if (avatarUrl) postCreateUpdate.imagen_perfil_url = avatarUrl;
          if (logoUrl) postCreateUpdate.mi_logotipo_url = logoUrl;
          if (sicasTouched) {
            postCreateUpdate.id_sicas = sicasLink?.vend_id ?? null;
            postCreateUpdate.nombre_sicas = sicasLink?.vend_nombre ?? null;
          }

          if (Object.keys(postCreateUpdate).length > 0) {
            const { data: { session: postCreateSession } } = await supabase.auth.getSession();
            if (!postCreateSession) {
              throw new Error('No hay sesión activa');
            }

            const updateResponse = await fetch(`${supabaseUrl}/functions/v1/update-user`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${postCreateSession.access_token}`,
              },
              body: JSON.stringify({
                userId: result.userId,
                userData: postCreateUpdate,
              }),
            });

            const updateResult = await updateResponse.json();
            if (!updateResponse.ok) {
              const errorMessage = updateResult.error || 'Error al completar el guardado del usuario';
              const detailsMessage = updateResult.details ? ` (${updateResult.details})` : '';
              throw new Error(errorMessage + detailsMessage);
            }
          }

          // Guardar permisos y oficinas adicionales si es Gerente
          if (formData.rol === 'Gerente' && isAdmin) {
            await savePermisosAdicionales(result.userId);
            await saveOficinasAdicionales(result.userId);
          }

          // Enlace SICAS del usuario recién creado
          if (sicasTouched && sicasLink) {
            await persistSicasLink(result.userId);
          }
        }
      }

      localStorage.removeItem(DRAFT_KEY);
      onSave();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al guardar usuario');
      setLoading(false);
    }
  };

  const handleSendAccess = async () => {
    if (!user?.email_laboral || sendingAccess) return;
    setSendingAccess(true);
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/send-login-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}` },
        body: JSON.stringify({ email: user.email_laboral, platform: 'movi' }),
      });
      if (res.ok || res.status === 429) {
        setAccessSent(true);
        setTimeout(() => setAccessSent(false), 5000);
      }
    } catch {
      // silent
    } finally {
      setSendingAccess(false);
    }
  };

  const tabs = [
    { id: 'general' as TabType, label: 'General', icon: User },
    { id: 'contact' as TabType, label: 'Contacto', icon: Phone },
    { id: 'images' as TabType, label: 'Imágenes', icon: Image },
    { id: 'payment' as TabType, label: 'Pago', icon: FileText },
    ...(isAdmin ? [{ id: 'other' as TabType, label: 'Otros', icon: Calendar }] : []),
  ];

  const footer = (
    <>
      <button
        type="button"
        onClick={() => { localStorage.removeItem(DRAFT_KEY); onClose(); }}
        className="px-4 py-2 border border-neutral-300 text-neutral-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition"
      >
        Cancelar
      </button>
      {user && (isAdmin || isGerente) && (
        <button
          type="button"
          onClick={handleSendAccess}
          disabled={sendingAccess || accessSent}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition disabled:opacity-60 ${
            accessSent
              ? 'bg-green-100 text-green-700 border border-green-200'
              : 'bg-neutral-100 text-neutral-700 border border-neutral-200 hover:bg-slate-200'
          }`}
          title="Enviar código de acceso al correo y WhatsApp del usuario"
        >
          {accessSent ? <><CheckCircle className="w-4 h-4" /> Acceso enviado</> : sendingAccess ? <><span className="w-4 h-4 border-2 border-slate-400/30 border-t-neutral-500 rounded-full animate-spin" /> Enviando...</> : <><Send className="w-4 h-4" /> Enviar acceso</>}
        </button>
      )}
      <button
        type="submit"
        form="user-form"
        disabled={loading}
        className="px-4 py-2 bg-accent text-accent-foreground rounded-lg text-sm font-medium hover:bg-accent-hover transition disabled:opacity-50"
      >
        {loading ? 'Guardando...' : user ? 'Actualizar Usuario' : 'Crear Usuario'}
      </button>
    </>
  );

  return (
    <BaseModal
      isOpen={true}
      onClose={onClose}
      title={
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center">
            <User className="w-5 h-5 text-accent-ink" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-neutral-900">
              {user ? 'Editar Usuario' : 'Nuevo Usuario'}
            </h2>
            <p className="text-xs text-neutral-500">
              {user ? 'Actualiza la información del usuario' : 'Completa los datos del nuevo usuario'}
            </p>
          </div>
        </div>
      }
      maxWidth="4xl"
      footer={footer}
    >
      {error && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm flex items-start gap-2">
          <span className="text-red-500 text-lg">⚠</span>
          <span>{error}</span>
        </div>
      )}

      {faltanEquiposTramite && user && (
        <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-lg text-sm flex items-start gap-2">
          <span className="text-amber-500 text-lg">⚠</span>
          <span>
            Los cambios sí se guardan, pero <strong>no se podrá activar</strong> a este agente hasta que
            tenga un equipo en cada categoría. Faltan: {tramiteTeamState.missingCategories.join(', ')}.
          </span>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="border-b border-neutral-200 mb-6">
        <nav className="-mb-px flex gap-2 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`
                  flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap
                  ${
                    activeTab === tab.id
                      ? 'border-accent text-accent-ink'
                      : 'border-transparent text-neutral-600 hover:text-slate-800 hover:border-slate-300'
                  }
                `}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      <form id="user-form" onSubmit={handleSubmit}>
        {/* Tab: General */}
        {activeTab === 'general' && (
          <div className="space-y-6">
            {/* Enlazar usuario SICAS */}
            {canLinkSicas && (
              <div className="bg-gradient-to-br from-indigo-50 to-primary-50 border-2 border-indigo-200 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-neutral-900 mb-1 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-indigo-600" />
                  Enlazar usuario SICAS
                </h3>
                <p className="text-xs text-neutral-600 mb-3">
                  Busca al vendedor para dejar el usuario enlazado. Es el <strong>mismo mapeo</strong> de
                  Admin › Base de Datos › "Mapeo MOVI ↔ Agente": enlazar aquí enlaza allá.
                  <br />No cambia los datos que ya tenga el usuario; solo rellena los que estén vacíos.
                </p>

                {sicasLink ? (
                  <div className="bg-surface-card rounded-2xl border border-indigo-200 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-neutral-900 truncate">{sicasLink.vend_nombre}</p>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {sicasLink.vend_id
                            ? <>ID SICAS: <span className="font-mono">{sicasLink.vend_id}</span></>
                            : 'Del catálogo de la base de datos (sin ID de SICAS)'}
                          {sicasLink.desp_nombre ? <> · Despacho: {sicasLink.desp_nombre}</> : null}
                        </p>
                        {sicasLink.movi_user_id && (!user || sicasLink.movi_user_id !== user.id) && (
                          <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                            <TriangleAlert className="w-3 h-3 shrink-0" />
                            Este vendedor ya está vinculado a otro usuario. Al guardar se reasignará a este.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveSicasLink}
                        className="flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" /> Quitar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
                      <input
                        type="text"
                        value={sicasSearch}
                        onChange={(e) => { setSicasSearch(e.target.value); setSicasOpen(true); }}
                        onFocus={() => setSicasOpen(true)}
                        placeholder="Buscar por nombre o ID SICAS..."
                        className="w-full pl-9 pr-3 py-2 text-sm border border-indigo-200 rounded-lg bg-surface-card focus:outline-none focus:ring-2 focus:ring-indigo-400"
                      />
                    </div>
                    {sicasOpen && (
                      <div className="absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-surface-card border border-soft rounded-lg shadow-lg">
                        {sicasSearching ? (
                          <div className="flex items-center gap-2 px-3 py-3 text-sm text-neutral-500">
                            <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
                          </div>
                        ) : sicasResults.length === 0 ? (
                          <p className="px-3 py-3 text-sm text-neutral-500">
                            {sicasSearch ? 'Sin resultados' : 'Escribe para buscar un vendedor'}
                          </p>
                        ) : (
                          sicasResults.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => handleSelectSicasVendor(v)}
                              className="w-full text-left px-3 py-2 hover:bg-indigo-50 transition border-b border-neutral-100 last:border-b-0"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium text-neutral-900 truncate">{v.vend_nombre}</span>
                                <span className="text-[11px] font-mono text-neutral-500 shrink-0">{v.vend_id || 'Sin ID SICAS'}</span>
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                {v.desp_nombre && <span className="text-xs text-neutral-500">{v.desp_nombre}</span>}
                                {v.movi_user_id && (
                                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">Ya vinculado</span>
                                )}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Información Básica */}
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                <User className="w-4 h-4 text-neutral-600" />
                Información Básica
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Nombre *</label>
                  <input
                    type="text"
                    value={formData.nombre}
                    onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                    required
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Ej: Juan"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Apellidos *</label>
                  <input
                    type="text"
                    value={formData.apellidos}
                    onChange={(e) => setFormData({ ...formData, apellidos: e.target.value })}
                    required
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Ej: Pérez García"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Rol *</label>
                  <select
                    value={formData.rol_id || catalogoRoles.find((r) => r.nombre === formData.rol)?.id || ''}
                    onChange={(e) => {
                      const r = catalogoRoles.find((x) => x.id === e.target.value);
                      if (r) setFormData({ ...formData, rol_id: r.id, rol: r.rol_base as 'Administrador' | 'Gerente' | 'Empleado' | 'Agente' });
                    }}
                    required
                    disabled={lockRoleToAgente || (!isAdmin && !isGerente)}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    {catalogoRoles.length === 0 && <option value="">{formData.rol}</option>}
                    {catalogoRoles
                      .filter((r) => {
                        if (lockRoleToAgente) return r.rol_base === 'Agente';
                        if (isAdmin) return true;
                        if (isGerente) return r.rol_base === 'Empleado' || r.rol_base === 'Agente' || r.id === formData.rol_id;
                        return r.id === formData.rol_id;
                      })
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.nombre}{!r.es_sistema ? ` · base ${r.rol_base}` : ''}
                        </option>
                      ))}
                  </select>
                  {lockRoleToAgente ? (
                    <p className="text-xs text-neutral-500 mt-1">
                      Este agente se crea con rol Agente.
                    </p>
                  ) : isGerente && !isAdmin ? (
                    <p className="text-xs text-neutral-500 mt-1">
                      Puedes asignar roles con base Empleado o Agente.
                    </p>
                  ) : (
                    <p className="text-xs text-neutral-500 mt-1">
                      Los roles se administran en Configuración → Roles.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Puesto</label>
                  <input
                    type="text"
                    value={formData.puesto}
                    onChange={(e) => setFormData({ ...formData, puesto: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    placeholder="Ej: Gerente de Ventas"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1 flex items-center gap-1">
                    <Building2 className="w-3 h-3" />
                    Oficina *
                  </label>
                  <select
                    value={formData.oficina_id}
                    onChange={(e) => setFormData({ ...formData, oficina_id: e.target.value })}
                    disabled={isGerente}
                    required
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    <option value="">Seleccionar oficina</option>
                    {oficinas.map((oficina) => (
                      <option key={oficina.id} value={oficina.id}>
                        {oficina.nombre}
                      </option>
                    ))}
                  </select>
                  {isGerente && (
                    <p className="text-xs text-neutral-500 mt-1">
                      Solo puedes asignar usuarios a tu oficina
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Fecha de Nacimiento
                  </label>
                  <input
                    type="date"
                    value={formData.fecha_nacimiento}
                    onChange={(e) => setFormData({ ...formData, fecha_nacimiento: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Fecha de Ingreso
                  </label>
                  <input
                    type="date"
                    value={formData.fecha_ingreso}
                    onChange={(e) => setFormData({ ...formData, fecha_ingreso: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                {isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Slug para Página Web
                    </label>
                    <input
                      type="text"
                      value={formData.web_slug}
                      onChange={(e) => setFormData({ ...formData, web_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                      placeholder="ejemplo: juanperez"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <p className="text-xs text-neutral-500 mt-1">
                      {formData.web_slug ? (
                        <>URL: <a href={`https://agentedeseguros.website/${formData.web_slug}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent-ink hover:underline">agentedeseguros.website/{formData.web_slug}</a></>
                      ) : (
                        'Solo letras minúsculas, números y guiones'
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Oficinas Adicionales - Solo para Gerentes y solo si el usuario actual es Admin */}
            {isAdmin && formData.rol === 'Gerente' && (
              <div className="bg-gradient-to-br from-blue-50 to-primary-50 border-2 border-blue-200 rounded-xl p-6">
                <h3 className="text-sm font-semibold text-neutral-900 mb-2 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-accent-ink" />
                  Oficinas Adicionales
                </h3>
                <p className="text-xs text-neutral-600 mb-4">
                  Además de su oficina principal ({oficinas.find(o => o.id === formData.oficina_id)?.nombre || 'sin asignar'}), este Gerente también verá y gestionará los agentes y trámites de las oficinas que marques aquí.
                </p>

                {oficinas.length === 0 ? (
                  <p className="text-sm text-neutral-500 italic">Cargando oficinas...</p>
                ) : (
                  <div className="bg-surface-card rounded-2xl p-4 border border-soft grid grid-cols-1 md:grid-cols-2 gap-2">
                    {oficinas.filter(o => o.id !== formData.oficina_id).map(oficina => (
                      <label
                        key={oficina.id}
                        className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 cursor-pointer transition"
                      >
                        <input
                          type="checkbox"
                          checked={oficinasAdicionales.includes(oficina.id)}
                          onChange={() => toggleOficinaAdicional(oficina.id)}
                          className="h-4 w-4 text-accent-ink border-neutral-300 rounded focus:ring-2 focus:ring-accent"
                        />
                        <span className="text-sm font-medium text-neutral-900">{oficina.nombre}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Permisos Adicionales - Solo para Gerentes y solo si el usuario actual es Admin */}
            {isAdmin && formData.rol === 'Gerente' && (
              <div className="bg-gradient-to-br from-blue-50 to-primary-50 border-2 border-blue-200 rounded-xl p-6">
                <h3 className="text-sm font-semibold text-neutral-900 mb-2 flex items-center gap-2">
                  <Shield className="w-5 h-5 text-accent-ink" />
                  Permisos Adicionales (Nivel Administrador por Módulo)
                </h3>
                <p className="text-xs text-neutral-600 mb-4">
                  Al activar un módulo, este Gerente tendrá permisos de Administrador únicamente dentro de dicho módulo, sin convertirse en administrador global.
                </p>

                {modulosSistema.length === 0 ? (
                  <p className="text-sm text-neutral-500 italic">Cargando módulos...</p>
                ) : (
                  <div className="space-y-4">
                    {/* Agrupar por categoría */}
                    {Array.from(new Set(modulosSistema.map(m => m.categoria || 'Otros'))).map(categoria => {
                      const modulosCategoria = modulosSistema.filter(m => (m.categoria || 'Otros') === categoria);

                      return (
                        <div key={categoria} className="bg-surface-card rounded-2xl p-4 border border-soft">
                          <h4 className="text-xs font-bold text-neutral-700 uppercase tracking-wide mb-3">
                            {categoria}
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {modulosCategoria.map(modulo => (
                              <label
                                key={modulo.id}
                                className="flex items-start gap-3 p-2 rounded-lg hover:bg-slate-50 cursor-pointer transition"
                              >
                                <input
                                  type="checkbox"
                                  checked={permisosAdicionales.includes(modulo.id)}
                                  onChange={() => togglePermisoModulo(modulo.id)}
                                  className="mt-1 h-4 w-4 text-accent-ink border-neutral-300 rounded focus:ring-2 focus:ring-accent"
                                />
                                <div className="flex-1">
                                  <div className="text-sm font-medium text-neutral-900">
                                    {modulo.nombre}
                                  </div>
                                  {modulo.descripcion && (
                                    <div className="text-xs text-neutral-500 mt-0.5">
                                      {modulo.descripcion}
                                    </div>
                                  )}
                                </div>
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <p className="text-xs text-blue-800">
                    <strong>💡 Nota:</strong> Los módulos seleccionados otorgarán permisos completos de administrador únicamente dentro de ese módulo. El usuario seguirá siendo Gerente en el resto del sistema.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab: Contacto */}
        {activeTab === 'contact' && (
          <div className="space-y-6">
            <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
              <Mail className="w-4 h-4 text-neutral-600" />
              Información de Contacto
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Email Laboral *
                </label>
                <input
                  type="email"
                  value={formData.email_laboral}
                  onChange={(e) => setFormData({ ...formData, email_laboral: e.target.value })}
                  required
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="usuario@empresa.com"
                />
                {!user && (
                  <p className="text-xs text-neutral-500 mt-1">Se usará como usuario de acceso</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Email Personal
                </label>
                <input
                  type="email"
                  value={formData.email_personal}
                  onChange={(e) => setFormData({ ...formData, email_personal: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="usuario@gmail.com"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Celular Laboral *
                </label>
                <input
                  type="tel"
                  value={formData.celular_laboral}
                  onChange={(e) => setFormData({ ...formData, celular_laboral: e.target.value })}
                  required
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="+52 55 1234 5678"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Celular Personal
                </label>
                <input
                  type="tel"
                  value={formData.celular_personal}
                  onChange={(e) => setFormData({ ...formData, celular_personal: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="+52 55 8765 4321"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Extensión Telefónica
                </label>
                <input
                  type="text"
                  value={formData.extension_telefonica}
                  onChange={(e) => setFormData({ ...formData, extension_telefonica: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  placeholder="Ej: 1234"
                />
              </div>
            </div>
          </div>
        )}

        {/* Tab: Imágenes */}
        {activeTab === 'images' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <ImageUploader
                currentImageUrl={user?.imagen_perfil_url}
                onImageChange={setAvatarFile}
                label="Foto de Perfil"
                description="Esta imagen aparecerá en tu perfil y tarjeta de contacto"
                aspectRatio="aspect-square"
                maxSizeMB={2}
              />

              <ImageUploader
                currentImageUrl={user?.mi_logotipo_url}
                onImageChange={setLogoFile}
                label="Logotipo Personal"
                description="Aparecerá en tus PDFs de comisiones y materiales oficiales"
                aspectRatio="aspect-video"
                maxSizeMB={2}
              />
            </div>

            <div className="bg-primary-50 border border-primary-200 rounded-lg p-4">
              <h4 className="text-sm font-medium text-primary-900 mb-2">💡 Recomendaciones</h4>
              <ul className="text-xs text-primary-800 space-y-1">
                <li>• Foto de perfil: formato cuadrado (1:1), mínimo 400x400px</li>
                <li>• Logotipo: formato horizontal (16:9), fondo transparente preferible</li>
                <li>• Formatos: PNG, JPG o GIF. Tamaño máximo: 2MB</li>
                <li>• Si no subes un logotipo, se usará el de tu oficina o el logo JIRO</li>
              </ul>
            </div>
          </div>
        )}

        {/* Tab: Pago */}
        {activeTab === 'payment' && (
          <div>
            <PaymentFields
              regimenFiscalId={formData.regimen_fiscal_id}
              banco={formData.banco}
              clabe={formData.clabe}
              onChange={(field, value) => setFormData({ ...formData, [field]: value })}
              editable={true}
            />
          </div>
        )}

        {/* Tab: Otros (solo admins) */}
        {activeTab === 'other' && isAdmin && (
          <div className="space-y-6">
            {/* Plan MKT Premium - Solo para Agentes */}
            {formData.rol === 'Agente' && (
              <div className="bg-gradient-to-br from-purple-50 to-primary-50 border-2 border-purple-200 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-purple-600" />
                  Plan MKT Premium
                </h3>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="plan_mkt_premium"
                    checked={formData.plan_mkt_premium}
                    onChange={(e) => setFormData({ ...formData, plan_mkt_premium: e.target.checked })}
                    className="mt-1 h-4 w-4 text-accent-ink border-neutral-300 rounded focus:ring-2 focus:ring-accent"
                  />
                  <div className="flex-1">
                    <label htmlFor="plan_mkt_premium" className="text-sm font-medium text-neutral-900 cursor-pointer">
                      Habilitar Plan de MKT Premium
                    </label>
                    <p className="text-xs text-neutral-600 mt-1">
                      Permite al agente acceder a la funcionalidad completa de Personalizar Publicidad (edición de diseños con logo y texto personalizado)
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Perfil Desarrollador — lo activa y lo quita solo un Administrador.
                ⚠️ Antes esto llevaba además `formData.rol !== 'Administrador'`, y
                el 06/11 Froilán pasó a Administrador justamente para que el menú
                le destapara los módulos: la casilla desapareció de su perfil y
                con ella la ÚNICA forma de quitarle la marca desde la pantalla —
                una marca encendida, invisible y sin apagador. Un Administrador
                marcado como desarrollador existe de verdad y hay que poder verlo. */}
            {isAdmin && (
              <div className="bg-gradient-to-br from-violet-50 to-purple-50 border-2 border-violet-200 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="es_desarrollador"
                    checked={formData.es_desarrollador}
                    onChange={(e) => setFormData({ ...formData, es_desarrollador: e.target.checked })}
                    className="mt-1 h-4 w-4 text-violet-600 border-neutral-300 rounded focus:ring-2 focus:ring-violet-400"
                  />
                  <div className="flex-1">
                    <label htmlFor="es_desarrollador" className="text-sm font-medium text-neutral-900 cursor-pointer">
                      Perfil Desarrollador
                    </label>
                    <p className="text-xs text-neutral-600 mt-1">
                      Puede ver y probar todos los módulos como si administrara, y manipular libremente a los usuarios marcados como prueba. No ve ni puede editar datos de usuarios reales fuera de su propio perfil.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* seguros.express — habilitación + ubicación (admin) */}
            <div className="bg-gradient-to-br from-sky-50 to-blue-50 border-2 border-sky-200 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-sky-600" />
                seguros.express
              </h3>
              <div className="flex items-start gap-3 mb-4">
                <input
                  type="checkbox"
                  id="seguros_express_habilitado"
                  checked={formData.seguros_express_habilitado}
                  onChange={(e) => setFormData({ ...formData, seguros_express_habilitado: e.target.checked })}
                  className="mt-1 h-4 w-4 text-accent-ink border-neutral-300 rounded focus:ring-2 focus:ring-accent"
                />
                <div className="flex-1">
                  <label htmlFor="seguros_express_habilitado" className="text-sm font-medium text-neutral-900 cursor-pointer">
                    Habilitar recepción de leads de seguros.express
                  </label>
                  <p className="text-xs text-neutral-600 mt-1">
                    El agente entrará al matching por cercanía y recibirá avisos de leads dentro de su radio.
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-2">
                  Ubicación del agente (para el matching por distancia)
                </label>
                <UbicacionPicker value={ubic} onChange={setUbic} />
              </div>
            </div>

            {/* Vacaciones */}
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-neutral-600" />
                Gestión de Vacaciones
              </h3>
              <div className="max-w-md">
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Días de Vacaciones Disponibles
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={formData.dias_vacaciones_disponibles}
                  onChange={(e) => {
                    const value = parseInt(e.target.value) || 0;
                    const clampedValue = Math.max(0, Math.min(50, value));
                    setFormData({ ...formData, dias_vacaciones_disponibles: clampedValue });
                  }}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <p className="text-xs text-neutral-500 mt-1">
                  Rango permitido: 0 - 50 días
                </p>
              </div>
            </div>

            {/* Control de Asistencia — perfil laboral del usuario.
                Reutiliza el MISMO editor que el expediente (PerfilAsistenciaTab):
                activo/razón social/modalidad/sede/horario/radio/WhatsApp. */}
            <div className="border border-soft rounded-2xl p-4">
              <h3 className="text-sm font-semibold text-neutral-900 mb-1 flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-neutral-600" />
                Control de Asistencia
              </h3>
              <p className="text-xs text-neutral-600 mb-4">
                Activa el módulo para este usuario y define su información laboral: razón social empleadora,
                modalidad, sede, jornada, radio y WhatsApp. Es el mismo perfil que administra el panel de
                Asistencia · RRHH.
              </p>
              {user ? (
                <PerfilAsistenciaTab usuarioId={user.id} />
              ) : (
                <p className="text-sm text-neutral-500 italic">Disponible después de crear el usuario.</p>
              )}
            </div>

            {puedeAsignarEquiposTramite && (
              <div className="bg-surface-card border border-soft rounded-2xl p-4">
                <AgentTramiteTeamsSection
                  userId={user?.id}
                  selectedIds={tramiteTeamIds}
                  onSelectedIdsChange={setTramiteTeamIds}
                  onStateChange={setTramiteTeamState}
                />
              </div>
            )}

            {/* Equipos Asignados - Solo para Administradores */}
            {isAdmin && (
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-neutral-600" />
                  Equipos Asignados
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1 flex items-center gap-1">
                      <Laptop className="w-3 h-3" />
                      Equipo de Cómputo
                    </label>
                    <input
                      type="text"
                      value={formData.equipo_computo}
                      onChange={(e) => setFormData({ ...formData, equipo_computo: e.target.value })}
                      placeholder="Ej: Dell Latitude 5420"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <p className="text-xs text-neutral-500 mt-1">
                      Modelo y detalles del equipo de cómputo asignado
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1 flex items-center gap-1">
                      <Smartphone className="w-3 h-3" />
                      Equipo Celular
                    </label>
                    <input
                      type="text"
                      value={formData.equipo_celular}
                      onChange={(e) => setFormData({ ...formData, equipo_celular: e.target.value })}
                      placeholder="Ej: iPhone 13 Pro"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <p className="text-xs text-neutral-500 mt-1">
                      Modelo y detalles del equipo celular asignado
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Expediente - Solo si el usuario ya existe */}
            {user && (
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 mb-3 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-neutral-600" />
                  Expediente de Documentos
                </h3>
                <ExpedienteSection usuarioId={user.id} canEdit={true} />
              </div>
            )}

            {!user && (
              <div className="bg-primary-50 border border-primary-200 rounded-lg p-4">
                <p className="text-sm text-primary-700">
                  💡 El expediente de documentos estará disponible después de crear el usuario
                </p>
              </div>
            )}
          </div>
        )}
      </form>
    </BaseModal>
  );
}
