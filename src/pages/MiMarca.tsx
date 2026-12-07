import { useState, useRef, useEffect } from 'react';
import {
  Upload, X, Image as ImageIcon, CircleCheck as CheckCircle2, CircleAlert as AlertCircle,
  User, Save, RotateCcw, Palette, FileText, Mail, Phone, Globe, Sparkles
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { MiLogotipoEditor } from '../components/MiLogotipoEditor';
import { MiFirmaEmail } from '../components/firmas/MiFirmaEmail';
import { getDisplayName } from '../lib/utils';
import { nombrePropio } from '../lib/nombrePropio';
import { trackSettingsOpened, trackBrandingUpdated, trackProfileImageUpdated } from '../lib/activityLogger';
import {
  getUserWebPageBranding,
  saveUserWebPageBranding,
  type UserWebPageBranding
} from '../lib/webPagesUtils';
import { DEFAULT_COLORS, DEFAULT_TEXT } from '../lib/webPagesTypes';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function MiMarca() {
  const { usuario, reloadUsuario: refreshUsuario } = useAuth();

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const defaultDisplayName = getDisplayName({ ...usuario, nombre_publico: null });
  const [nombrePublico, setNombrePublico] = useState<string>(
    usuario?.nombre_publico ?? defaultDisplayName
  );

  const [branding, setBranding] = useState<UserWebPageBranding>({
    primary_color: DEFAULT_COLORS.primary,
    secondary_color: DEFAULT_COLORS.secondary,
    custom_text: DEFAULT_TEXT,
    email_comercial: null,
    whatsapp_comercial: null
  });
  // Instantánea de lo último guardado, para saber si hay cambios pendientes.
  const [snapshot, setSnapshot] = useState<string>('');

  useEffect(() => {
    trackSettingsOpened();
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadBranding() {
      if (!usuario?.id) return;
      try {
        const existing = await getUserWebPageBranding(usuario.id);
        if (cancelled) return;
        if (existing) {
          const loaded: UserWebPageBranding = {
            primary_color: existing.primary_color || DEFAULT_COLORS.primary,
            secondary_color: existing.secondary_color || DEFAULT_COLORS.secondary,
            custom_text: existing.custom_text || DEFAULT_TEXT,
            email_comercial: existing.email_comercial ?? null,
            whatsapp_comercial: existing.whatsapp_comercial ?? null
          };
          setBranding(loaded);
          setSnapshot(JSON.stringify(loaded));
        } else {
          // Sin página aún: hereda los colores de la oficina si existen.
          const { data: office } = await supabase
            .from('usuarios')
            .select('oficinas(accent_color, secondary_color)')
            .eq('id', usuario.id)
            .maybeSingle();
          if (cancelled) return;
          const off = (office as any)?.oficinas;
          setBranding(prev => {
            const next: UserWebPageBranding = {
              ...prev,
              primary_color: off?.accent_color || DEFAULT_COLORS.primary,
              secondary_color: off?.secondary_color || DEFAULT_COLORS.secondary
            };
            setSnapshot(JSON.stringify(next));
            return next;
          });
        }
      } catch (err) {
        console.error('Error al cargar la marca de la página web:', err);
      }
    }
    loadBranding();
    return () => { cancelled = true; };
  }, [usuario?.id]);

  useEffect(() => {
    if (!usuario) return;
    setNombrePublico(usuario.nombre_publico ?? getDisplayName({ ...usuario, nombre_publico: null }));
  }, [usuario?.id, usuario?.nombre_publico, usuario?.nombre_completo, usuario?.nombre, usuario?.apellidos]);

  if (!usuario) return null;

  const isUsingDefaultName = !usuario.nombre_publico || usuario.nombre_publico.trim() === '';
  const nameChanged =
    (nombrePublico ?? '').trim() !== (usuario.nombre_publico ?? defaultDisplayName).trim();
  const brandingChanged = JSON.stringify(branding) !== snapshot;
  const hasChanges = nameChanged || brandingChanged;

  const emailComercial = (branding.email_comercial ?? '').trim();
  const emailInvalido = emailComercial !== '' && !EMAIL_RE.test(emailComercial);

  async function handleSave() {
    if (!usuario?.id) return;
    if (emailInvalido) {
      setMessage({ type: 'error', text: 'El correo comercial no tiene un formato válido.' });
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      // 1) Nombre público (Formato Propio). Vacío o igual al predeterminado => sin override.
      const value = nombrePropio(nombrePublico);
      const valueToStore = value === '' || value === defaultDisplayName ? null : value;
      if ((usuario.nombre_publico ?? null) !== valueToStore) {
        const { error } = await supabase
          .from('usuarios')
          .update({ nombre_publico: valueToStore, updated_at: new Date().toISOString() })
          .eq('id', usuario.id);
        if (error) throw error;
        trackBrandingUpdated('nombre_publico');
        await refreshUsuario();
      }
      setNombrePublico(valueToStore ?? defaultDisplayName);

      // 2) Marca + contacto comercial de la página pública.
      const brandingToSave: UserWebPageBranding = {
        ...branding,
        email_comercial: emailComercial === '' ? null : emailComercial,
        whatsapp_comercial: (branding.whatsapp_comercial ?? '').trim() === ''
          ? null
          : (branding.whatsapp_comercial ?? '').trim()
      };
      await saveUserWebPageBranding(usuario.id, brandingToSave);
      setBranding(brandingToSave);
      setSnapshot(JSON.stringify(brandingToSave));

      setMessage({ type: 'success', text: 'Marca actualizada correctamente' });
      trackBrandingUpdated('pagina_web');
    } catch (err) {
      console.error('Error al guardar la marca:', err);
      setMessage({ type: 'error', text: 'No se pudieron guardar los cambios' });
    } finally {
      setSaving(false);
    }
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setMessage({ type: 'error', text: 'Solo se permiten archivos de imagen' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'La imagen no debe superar 5MB' });
      return;
    }

    setUploading(true);
    setMessage(null);

    const fileExt = file.name.split('.').pop();
    const fileName = `${usuario.id}-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(fileName, file, { upsert: true });

    if (uploadError) {
      setMessage({ type: 'error', text: 'Error al subir la imagen' });
      setUploading(false);
      return;
    }

    const { data: { publicUrl } } = supabase.storage
      .from('avatars')
      .getPublicUrl(fileName);

    const { error: updateError } = await supabase
      .from('usuarios')
      .update({ imagen_perfil_url: publicUrl, updated_at: new Date().toISOString() })
      .eq('id', usuario.id);

    if (updateError) {
      setMessage({ type: 'error', text: 'Error al actualizar el perfil' });
    } else {
      setMessage({ type: 'success', text: 'Foto de perfil actualizada correctamente' });
      trackProfileImageUpdated();
      await refreshUsuario();
    }

    setUploading(false);
    if (avatarInputRef.current) avatarInputRef.current.value = '';
  };

  const handleAvatarRemove = async () => {
    if (!confirm('¿Estás seguro de quitar tu foto de perfil?')) return;

    setUploading(true);
    setMessage(null);

    const { error } = await supabase
      .from('usuarios')
      .update({ imagen_perfil_url: null, updated_at: new Date().toISOString() })
      .eq('id', usuario.id);

    if (error) {
      setMessage({ type: 'error', text: 'Error al eliminar la imagen' });
    } else {
      setMessage({ type: 'success', text: 'Foto de perfil eliminada' });
      await refreshUsuario();
    }

    setUploading(false);
  };

  const card = 'bg-surface-card border border-soft rounded-2xl p-6 shadow-card';
  const input =
    'w-full px-4 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-transparent';

  return (
    <div className="space-y-5">
      {message && (
        <div
          className={`flex items-center gap-2 p-4 rounded-lg border ${
            message.type === 'success'
              ? 'bg-green-50 border-green-200 text-green-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
          )}
          <span className="text-sm">{message.text}</span>
        </div>
      )}

      {/* Intro breve */}
      <div className="flex items-start gap-2.5 text-sm text-neutral-600 dark:text-white/60">
        <Sparkles className="w-4 h-4 mt-0.5 flex-shrink-0 text-accent-ink" />
        <p>
          Tu marca es la identidad que se ve en <strong>tu página web pública</strong>, tus
          cotizaciones en PDF, tu publicidad y tu firma de correo. Edítala aquí; tus datos internos
          de MOVI no se modifican.
        </p>
      </div>

      {/* Identidad: foto + nombre */}
      <div className={card}>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 bg-neutral-100 dark:bg-white/5 rounded-lg">
            <User className="w-5 h-5 text-neutral-600 dark:text-white/60" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">Identidad</h3>
            <p className="text-sm text-neutral-500 dark:text-white/50 mt-0.5">
              Tu foto y el nombre con el que te presentas al público.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-start gap-6">
          <div className="flex-shrink-0 flex flex-col items-center gap-2">
            <div className="w-28 h-28 rounded-full overflow-hidden bg-neutral-100 border-4 border-white shadow-lg ring-1 ring-neutral-200 flex items-center justify-center">
              {usuario.imagen_perfil_url ? (
                <img
                  src={usuario.imagen_perfil_url}
                  alt="Foto de perfil"
                  crossOrigin="anonymous"
                  className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <ImageIcon className="w-10 h-10 text-neutral-500" />
              )}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-accent hover:bg-accent-hover disabled:opacity-60 text-accent-foreground text-xs font-medium rounded-lg transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {usuario.imagen_perfil_url ? 'Cambiar' : 'Subir foto'}
              </button>
              {usuario.imagen_perfil_url && (
                <button
                  type="button"
                  onClick={handleAvatarRemove}
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface-card hover:bg-neutral-50 disabled:opacity-60 text-neutral-700 text-xs font-medium rounded-lg border border-neutral-300 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  Quitar
                </button>
              )}
            </div>
            <p className="text-[11px] text-neutral-400 text-center">PNG, JPG o GIF · máx 5MB</p>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </div>

          <div className="flex-1 w-full space-y-2">
            <label className="block text-xs font-medium text-neutral-700 dark:text-white/70">
              Nombre para mostrar
            </label>
            <input
              type="text"
              value={nombrePublico}
              onChange={(e) => setNombrePublico(e.target.value)}
              onBlur={() => setNombrePublico(prev => nombrePropio(prev))}
              placeholder={defaultDisplayName}
              className={input}
              maxLength={120}
            />
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs text-neutral-500 dark:text-white/50">
                Se escribe con <strong>Mayúsculas y minúsculas</strong> automáticamente.
                {isUsingDefaultName
                  ? <> Predeterminado: <strong>{defaultDisplayName || '—'}</strong>.</>
                  : <> Predeterminado: <strong>{defaultDisplayName || '—'}</strong>.</>}
              </p>
              {!isUsingDefaultName && (
                <button
                  type="button"
                  onClick={() => setNombrePublico(defaultDisplayName)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-700 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Usar predeterminado
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <MiLogotipoEditor
        userId={usuario.id}
        currentLogoUrl={usuario.mi_logotipo_url}
        onLogoChange={() => { refreshUsuario(); }}
      />

      {/* Contacto público */}
      <div className={card}>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 bg-neutral-100 dark:bg-white/5 rounded-lg">
            <Globe className="w-5 h-5 text-neutral-600 dark:text-white/60" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">Contacto público</h3>
            <p className="text-sm text-neutral-500 dark:text-white/50 mt-0.5">
              Es el correo y el WhatsApp que verán tus clientes en tu página web. Déjalos vacíos para
              usar los de siempre.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-white/70 mb-1.5">
              <Mail className="w-3.5 h-3.5" /> Correo comercial
            </label>
            <input
              type="email"
              value={branding.email_comercial ?? ''}
              onChange={(e) => setBranding(prev => ({ ...prev, email_comercial: e.target.value }))}
              placeholder={usuario.email_laboral || 'tucorreo@ejemplo.com'}
              className={`${input} ${emailInvalido ? 'border-red-400 focus:ring-red-300' : ''}`}
            />
            <p className="text-xs text-neutral-500 dark:text-white/50 mt-1.5">
              {usuario.email_laboral
                ? <>Si lo dejas vacío se muestra: <strong>{usuario.email_laboral}</strong></>
                : 'Se mostrará en tu página pública.'}
            </p>
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-white/70 mb-1.5">
              <Phone className="w-3.5 h-3.5" /> WhatsApp comercial
            </label>
            <input
              type="tel"
              value={branding.whatsapp_comercial ?? ''}
              onChange={(e) => setBranding(prev => ({ ...prev, whatsapp_comercial: e.target.value }))}
              placeholder={usuario.celular_laboral || '5512345678'}
              className={input}
            />
            <p className="text-xs text-neutral-500 dark:text-white/50 mt-1.5">
              {usuario.celular_laboral
                ? <>Si lo dejas vacío se muestra: <strong>{usuario.celular_laboral}</strong></>
                : 'Se mostrará en tu página pública.'}
            </p>
          </div>
        </div>

        <p className="mt-3 text-xs text-neutral-400 dark:text-white/40">
          Estos campos solo cambian lo que aparece en tu página pública. Tu correo y celular internos
          de MOVI (trámites, avisos y CRM) no se modifican.
        </p>
      </div>

      {/* Estilo */}
      <div className={card}>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 bg-neutral-100 dark:bg-white/5 rounded-lg">
            <Palette className="w-5 h-5 text-neutral-600 dark:text-white/60" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">Estilo y presentación</h3>
            <p className="text-sm text-neutral-500 dark:text-white/50 mt-0.5">
              Colores y descripción que dan personalidad a tu página y a tus PDFs.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-white/70 mb-1.5">
              Color primario
            </label>
            <div className="flex gap-2">
              <input
                type="color"
                value={branding.primary_color}
                onChange={(e) => setBranding(prev => ({ ...prev, primary_color: e.target.value }))}
                className="w-12 h-10 p-1 border border-neutral-300 rounded-lg cursor-pointer"
              />
              <input
                type="text"
                value={branding.primary_color}
                onChange={(e) => setBranding(prev => ({ ...prev, primary_color: e.target.value }))}
                className={`${input} flex-1`}
                placeholder="#2563eb"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-white/70 mb-1.5">
              Color secundario
            </label>
            <div className="flex gap-2">
              <input
                type="color"
                value={branding.secondary_color}
                onChange={(e) => setBranding(prev => ({ ...prev, secondary_color: e.target.value }))}
                className="w-12 h-10 p-1 border border-neutral-300 rounded-lg cursor-pointer"
              />
              <input
                type="text"
                value={branding.secondary_color}
                onChange={(e) => setBranding(prev => ({ ...prev, secondary_color: e.target.value }))}
                className={`${input} flex-1`}
                placeholder="#7c3aed"
              />
            </div>
          </div>
        </div>

        <div className="mt-4">
          <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-white/70 mb-1.5">
            <FileText className="w-3.5 h-3.5" /> Sobre mí
          </label>
          <textarea
            value={branding.custom_text}
            onChange={(e) => setBranding(prev => ({ ...prev, custom_text: e.target.value }))}
            className="w-full px-4 py-3 border border-neutral-300 rounded-xl min-h-[160px] text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-transparent resize-none"
            placeholder="Cuéntales a tus clientes quién eres y cómo puedes ayudarlos…&#10;&#10;Separa los párrafos con una línea vacía."
          />
        </div>
      </div>

      <MiFirmaEmail />

      {/* Guardar (una sola acción para toda la marca) */}
      <div className="sticky bottom-0 z-10 -mx-1 px-1 pt-3 pb-4 bg-gradient-to-t from-surface-card via-surface-card to-transparent">
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-neutral-500 dark:text-white/50">
            {hasChanges ? 'Tienes cambios sin guardar' : 'Sin cambios pendientes'}
          </span>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !hasChanges}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-accent-foreground text-sm font-semibold rounded-lg transition-colors shadow-card"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  );
}
