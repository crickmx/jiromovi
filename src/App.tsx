import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom';
import { Suspense, lazy, useEffect } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import './index.css';
import { MoviAuthProvider } from './contexts/MoviAuthContext';
import { ImpersonationProvider } from './contexts/ImpersonationContext';
import { LoadingProvider } from './contexts/LoadingContext';
import { LoadingOverlay } from './components/loading/LoadingOverlay';
import MoviFullRoutes from './pages/MoviFullRoutes';
import MoviLogin from './pages/MoviLogin';
import ResetPassword from './pages/ResetPassword';
import { useAppUpdate } from './lib/useAppUpdate';
import { AppUpdateBanner } from './components/AppUpdateBanner';

// ── Landings (lazy) ────────────────────────────────────────────────────────
const LandingsStudio = lazy(() => import('./landings/LandingsStudio'));
const MutuusLanding = lazy(() => import('./landings/mutuus/MutuusLanding'));
const MoviProductLanding = lazy(() => import('./landings/movi/MoviProductLanding'));

// ── Seguwallet pages (lazy) ────────────────────────────────────────────────
import { SeguwalletAuthProvider } from './seguwallet/lib/SeguwalletAuthContext';
import { SeguwalletProvider } from './seguwallet/lib/SeguwalletContext';
import { AgentBrandProvider } from './seguwallet/lib/AgentBrandContext';
import { SeguwalletProtectedRoute } from './seguwallet/components/SeguwalletProtectedRoute';
const SeguwalletProductLanding = lazy(() => import('./seguwallet/pages/SeguwalletProductLanding'));
const SeguwalletLogin     = lazy(() => import('./seguwallet/pages/SeguwalletLogin').then(m => ({ default: m.SeguwalletLogin })));
const SeguwalletDashboard = lazy(() => import('./seguwallet/pages/SeguwalletDashboard').then(m => ({ default: m.SeguwalletDashboard })));
const SeguwalletPolizas   = lazy(() => import('./seguwallet/pages/SeguwalletPolizas').then(m => ({ default: m.SeguwalletPolizas })));
const SeguwalletChava     = lazy(() => import('./seguwallet/pages/SeguwalletChava').then(m => ({ default: m.SeguwalletChava })));
const SeguwalletPerfil    = lazy(() => import('./seguwallet/pages/SeguwalletPerfil').then(m => ({ default: m.SeguwalletPerfil })));
const SeguwalletCotizar   = lazy(() => import('./seguwallet/pages/SeguwalletCotizar').then(m => ({ default: m.SeguwalletCotizar })));
const SeguwalletDescargas = lazy(() => import('./seguwallet/pages/SeguwalletDescargas').then(m => ({ default: m.SeguwalletDescargas })));
const SeguwalletAseguradoras = lazy(() => import('./seguwallet/pages/SeguwalletAseguradoras').then(m => ({ default: m.SeguwalletAseguradoras })));
const SeguwalletCompleteProfile = lazy(() => import('./seguwallet/pages/SeguwalletCompleteProfile').then(m => ({ default: m.SeguwalletCompleteProfile })));

// ── Chava Agente pages (lazy) ──────────────────────────────────────────────
import { ChavaAgenteProvider } from './chava-agente/lib/ChavaAgenteContext';
import { APP_TARGET } from './native/platform';
const ChavaAgenteLanding = lazy(() => import('./chava-agente/pages/ChavaAgenteLanding'));

// ── Public advisor page (lazy, no auth) ───────────────────────────────────
const PaginaPublicaAsesor = lazy(() => import('./pages/PaginaPublicaAsesor'));
const AgendaPublica = lazy(() => import('./pages/AgendaPublica'));

// ── Seguros Education (lazy) ──────────────────────────────────────────────
const SegurosEducationLanding = lazy(() => import('./seguros-education/SegurosEducationLanding'));

// ── Seguros Express (lazy) ────────────────────────────────────────────────
const SegurosExpressLanding = lazy(() => import('./seguros-express/SegurosExpressLanding'));
const SegurosExpressCotizar = lazy(() => import('./seguros-express/CotizarPage'));

// ── MOVI Tienda pública (lazy) ────────────────────────────────────
const TiendaHome     = lazy(() => import('./movistore/TiendaHome').then(m => ({ default: m.TiendaHome })));
const TiendaProducto = lazy(() => import('./movistore/TiendaProducto').then(m => ({ default: m.TiendaProducto })));
const TiendaCatalogo = lazy(() => import('./movistore/TiendaCatalogo').then(m => ({ default: m.TiendaCatalogo })));
const TiendaPedidoPublico = lazy(() => import('./movistore/TiendaPedidoPublico').then(m => ({ default: m.TiendaPedidoPublico })));

// ── Domain detection ──────────────────────────────────────────────────────
const HOST = typeof window !== 'undefined' ? window.location.hostname : '';
const isMutuusSite    = HOST === 'mutuus.mx' || HOST.endsWith('.mutuus.mx')
  || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('site') === 'mutuus');
const isAgenteSite    = HOST === 'agentedeseguros.website' || HOST.endsWith('.agentedeseguros.website');
const isChavaSite     = HOST === 'agentedeseguros.ai'      || HOST.endsWith('.agentedeseguros.ai');
const isSeguwalletSite = HOST === 'seguwallet.mx' || HOST.endsWith('.seguwallet.mx');
const isEducationSite  = HOST === 'seguros.education' || HOST.endsWith('.seguros.education');
const isExpressSite    = HOST === 'seguros.express'
  || HOST.endsWith('.seguros.express')
  || (import.meta.env.DEV && new URLSearchParams(window.location.search).get('site') === 'express');
const isLandingsSite   = HOST === 'landings.movi.digital'
  || HOST.endsWith('.landings.movi.digital')
  || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('site') === 'landings');
const isTiendaSite     = HOST === 'tienda.movi.digital'
  || HOST.endsWith('.tienda.movi.digital')
  || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('site') === 'tienda');
const isMoviMainSite   = HOST === 'movi.digital' || HOST === 'www.movi.digital'
  || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('site') === 'movi');
// Todo lo demás (beta.movi.digital, localhost, vistas previas) es la app MOVI.
// `app.movi.digital` ya NO llega aquí: hace 301 a movi.digital en el servidor,
// en todas las rutas, y ahí monta `MoviMainSiteApp` (sitio + app completa).

// ── Redirect helper for landings.movi.digital/mutuus -> mutuus.mx ──────────
function RedirectToMutuusMx() {
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.location.replace('https://mutuus.mx/');
    }
  }, []);
  return null;
}

// ── Redirect to grupojiro.com for bare agentedeseguros.website root ────────
function AgenteRootRedirect() {
  const { slug } = useParams<{ slug: string }>();
  if (!slug) {
    if (typeof window !== 'undefined') window.location.replace('https://www.grupojiro.com');
    return null;
  }
  return null;
}

// ── Seguwallet provider stack ─────────────────────────────────────────────
function SeguwalletStack({ children }: { children: React.ReactNode }) {
  return (
    <SeguwalletAuthProvider>
      <SeguwalletProvider>
        <AgentBrandProvider>
          {children}
        </AgentBrandProvider>
      </SeguwalletProvider>
    </SeguwalletAuthProvider>
  );
}

// ── Per-domain apps ───────────────────────────────────────────────────────

function MutuusApp() {
  useEffect(() => { 
    document.getElementById('root')?.classList.add('public-page'); 
    return () => {
      document.getElementById('root')?.classList.remove('public-page');
    };
  }, []);

  return (
    <HelmetProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<MutuusLanding />} />
            <Route path="/mutuus" element={<Navigate to="/" replace />} />
            <Route path="/landings/mutuus" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function LandingsApp() {
  useEffect(() => { 
    document.getElementById('root')?.classList.add('public-page'); 
    return () => {
      document.getElementById('root')?.classList.remove('public-page');
    };
  }, []);

  return (
    <HelmetProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* Hermes Landing Studio */}
            <Route path="/" element={<LandingsStudio />} />
            <Route path="/studio" element={<LandingsStudio />} />

            {/* Redirección 301 de mutuus a su propio dominio mutuus.mx */}
            <Route path="/mutuus" element={<RedirectToMutuusMx />} />
            <Route path="/mutuus/*" element={<RedirectToMutuusMx />} />
            <Route path="/landings/mutuus" element={<RedirectToMutuusMx />} />
            <Route path="/landings/mutuus/*" element={<RedirectToMutuusMx />} />

            {/* Landings individuales para acceso y vista previa */}
            <Route path="/movi" element={<MoviProductLanding />} />
            <Route path="/landing" element={<MoviProductLanding />} />
            <Route path="/home" element={<MoviProductLanding />} />
            <Route path="/seguwallet" element={<SeguwalletProductLanding />} />
            <Route path="/seguros-express" element={<SegurosExpressLanding />} />
            <Route path="/seguros-education" element={<SegurosEducationLanding />} />
            <Route path="/chava-agente" element={<ChavaAgenteLanding />} />

            {/* Fallback al Studio */}
            <Route path="/*" element={<LandingsStudio />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function AgenteWebsiteApp() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<RootToGrupoJiro />} />
          <Route path="/:slug/agenda" element={<AgendaPublica />} />
          <Route path="/:slug" element={<PaginaPublicaAsesor />} />
          <Route path="*" element={<RootToGrupoJiro />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

function RootToGrupoJiro() {
  if (typeof window !== 'undefined') window.location.replace('https://www.grupojiro.com');
  return null;
}

function ChavaAIApp() {
  return (
    <BrowserRouter>
      <ChavaAgenteProvider>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/*" element={<ChavaAgenteLanding />} />
          </Routes>
        </Suspense>
      </ChavaAgenteProvider>
    </BrowserRouter>
  );
}

function SeguwalletApp() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <SeguwalletStack>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* En la app nativa no hay página de venta: se entra directo a la cartera. */}
              <Route path="/" element={APP_TARGET === 'seguwallet' ? <Navigate to="/dashboard" replace /> : <SeguwalletProductLanding />} />
              <Route path="/home" element={<SeguwalletProductLanding />} />
              <Route path="/landing" element={<SeguwalletProductLanding />} />
              <Route path="/login" element={<SeguwalletLogin />} />
              <Route path="/completa-perfil" element={
                <SeguwalletProtectedRoute><SeguwalletCompleteProfile /></SeguwalletProtectedRoute>
              } />
              <Route path="/dashboard" element={
                <SeguwalletProtectedRoute><SeguwalletDashboard /></SeguwalletProtectedRoute>
              } />
              <Route path="/polizas" element={
                <SeguwalletProtectedRoute><SeguwalletPolizas /></SeguwalletProtectedRoute>
              } />
              <Route path="/polizas/:id" element={
                <SeguwalletProtectedRoute><SeguwalletPolizas /></SeguwalletProtectedRoute>
              } />
              <Route path="/chava" element={
                <SeguwalletProtectedRoute><SeguwalletChava /></SeguwalletProtectedRoute>
              } />
              <Route path="/perfil" element={
                <SeguwalletProtectedRoute><SeguwalletPerfil /></SeguwalletProtectedRoute>
              } />
              <Route path="/cotizar" element={
                <SeguwalletProtectedRoute><SeguwalletCotizar /></SeguwalletProtectedRoute>
              } />
              <Route path="/descargas" element={
                <SeguwalletProtectedRoute><SeguwalletDescargas /></SeguwalletProtectedRoute>
              } />
              <Route path="/aseguradoras" element={
                <SeguwalletProtectedRoute><SeguwalletAseguradoras /></SeguwalletProtectedRoute>
              } />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </SeguwalletStack>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function SegurosEducationApp() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <ImpersonationProvider>
          <MoviAuthProvider>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/*" element={<SegurosEducationLanding />} />
              </Routes>
            </Suspense>
          </MoviAuthProvider>
        </ImpersonationProvider>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function SegurosExpressApp() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/cotizar" element={<SegurosExpressCotizar />} />
            <Route path="/*" element={<SegurosExpressLanding />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function MoviTiendaApp() {
  useEffect(() => { document.getElementById('root')?.classList.add('public-page'); }, []);
  return (
    <HelmetProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/producto/:id" element={<TiendaProducto />} />
            <Route path="/catalogo/:slug" element={<TiendaCatalogo />} />
            <Route path="/pedido" element={<TiendaPedidoPublico />} />
            <Route path="/*" element={<TiendaHome />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </HelmetProvider>
  );
}

// ── movi.digital / www.movi.digital ───────────────────────────────────────
// El sitio público sigue en "/" y la app completa vive en el MISMO dominio:
// /login, /dashboard, /tramites, los slugs públicos… Antes "/" era la landing
// y cualquier entrada a la app se mandaba a app.movi.digital; ahora la app se
// sirve aquí y app.movi.digital queda como alias con 301 (public/.htaccess).
//
// `public-page` (scroll normal del documento) solo aplica mientras se ve una
// landing: en las pantallas de la app rompería el alto de 100dvh del shell.
// 🔑 Va en LOS DOS apps (MoviMainSiteApp y MoviApp): `#root` es
// `height:100vh; overflow:hidden` por defecto, así que sin esta clase una
// landing montada en beta (o en app.movi.digital) **no se puede desplazar**.

const RUTAS_LANDING = new Set([
  '/',
  '/landing',
  '/home',
  '/movi',
  '/producto',
  '/ecosistema',
  // Landings de producto: también son páginas públicas y necesitan scroll.
  '/seguwallet',
  '/seguwallet/home',
  '/seguwallet-landing',
]);

function PublicPageClass() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.getElementById('root')?.classList.toggle('public-page', RUTAS_LANDING.has(pathname));
    return () => document.getElementById('root')?.classList.remove('public-page');
  }, [pathname]);
  return null;
}

function MoviMainSiteApp() {
  const { updateAvailable } = useAppUpdate();
  return (
    <HelmetProvider>
      <BrowserRouter>
        {updateAvailable && <AppUpdateBanner />}
        <PublicPageClass />
        <ImpersonationProvider>
          <MoviAuthProvider>
            <LoadingProvider>
              <LoadingOverlay />
              <MoviAppRoutes landingEnRaiz />
            </LoadingProvider>
          </MoviAuthProvider>
        </ImpersonationProvider>
      </BrowserRouter>
    </HelmetProvider>
  );
}

function MoviAppRoutes({ landingEnRaiz = false }: { landingEnRaiz?: boolean }) {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* En movi.digital la landing vive en la raíz; en el resto de hosts la
            raíz entra a la app (y sin sesión, a /login). */}
        {landingEnRaiz && <Route path="/" element={<MoviProductLanding />} />}
        <Route path="/login" element={<MoviLogin />} />
                {/* Enlace del correo de recuperación de contraseña. Fuera del
                    área protegida: se llega con la sesión de recuperación del
                    propio enlace y hace falta funcionar aunque no haya sesión. */}
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/restablecer-contrasena" element={<ResetPassword />} />
                <Route path="/mutuus" element={<RedirectToMutuusMx />} />

                {/* Landings públicas de Producto MOVI */}
                <Route path="/landing" element={<MoviProductLanding />} />
                <Route path="/home" element={<MoviProductLanding />} />
                <Route path="/movi" element={<MoviProductLanding />} />
                <Route path="/producto" element={<MoviProductLanding />} />
                <Route path="/ecosistema" element={<MoviProductLanding />} />

                {/* Landing y rutas de Seguwallet */}
                <Route path="/seguwallet" element={<SeguwalletProductLanding />} />
                <Route path="/seguwallet/home" element={<SeguwalletProductLanding />} />
                <Route path="/seguwallet/landing" element={<SeguwalletProductLanding />} />
                <Route path="/seguwallet-landing" element={<SeguwalletProductLanding />} />
                <Route path="/seguwallet/login" element={
                  <SeguwalletStack><SeguwalletLogin /></SeguwalletStack>
                } />
                <Route path="/seguwallet/completa-perfil" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletCompleteProfile /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/dashboard" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletDashboard /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/polizas" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletPolizas /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/polizas/:id" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletPolizas /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/chava" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletChava /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/perfil" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletPerfil /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/cotizar" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletCotizar /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/descargas" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletDescargas /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
                <Route path="/seguwallet/aseguradoras" element={
                  <SeguwalletStack>
                    <SeguwalletProtectedRoute><SeguwalletAseguradoras /></SeguwalletProtectedRoute>
                  </SeguwalletStack>
                } />
        <Route path="/*" element={<MoviFullRoutes landingEnRaiz={landingEnRaiz} />} />
      </Routes>
    </Suspense>
  );
}

function MoviApp() {
  const { updateAvailable } = useAppUpdate();
  return (
    <BrowserRouter>
      {updateAvailable && <AppUpdateBanner />}
      <PublicPageClass />
      <ImpersonationProvider>
        <MoviAuthProvider>
          <LoadingProvider>
            <LoadingOverlay />
            <MoviAppRoutes />
          </LoadingProvider>
        </MoviAuthProvider>
      </ImpersonationProvider>
    </BrowserRouter>
  );
}

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040c1f]">
      <div className="w-10 h-10 border-[3px] border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
    </div>
  );
}

function App() {
  // Dentro de la app nativa el host es "localhost": la build fija qué app es.
  if (APP_TARGET === 'seguwallet') return <SeguwalletApp />;
  if (APP_TARGET === 'movi')       return <MoviApp />;
  if (isMutuusSite)     return <MutuusApp />;
  if (isLandingsSite)   return <LandingsApp />;
  if (isAgenteSite)     return <AgenteWebsiteApp />;
  if (isChavaSite)      return <ChavaAIApp />;
  if (isSeguwalletSite) return <SeguwalletApp />;
  if (isEducationSite)  return <SegurosEducationApp />;
  if (isExpressSite)    return <SegurosExpressApp />;
  if (isTiendaSite)     return <MoviTiendaApp />;
  if (isMoviMainSite)   return <MoviMainSiteApp />;
  return <MoviApp />;
}

export default App;
