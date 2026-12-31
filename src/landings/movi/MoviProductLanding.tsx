import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`
   ───────────────────────────────────────────────────────────────────────────
   La landing es una superficie de MARKETING y tiene su propia identidad, aparte
   del lenguaje de la app: lienzo neutro cálido, tipografía de display grande y
   apretada, un solo acento y estructura resuelta con líneas finas.

   Reglas que se respetan aquí (feedback del usuario; no reintroducir):
     · sin píldora de «eyebrow» sobre cada titular ni rótulos en mayúsculas
       espaciadas: el índice de sección es un número en caja baja;
     · sin una palabra de color dentro del titular: el azul vive en la acción;
     · sin rejillas de tarjetas del mismo peso con icono arriba: los módulos son
       una lista con jerarquía real;
     · logos oficiales servidos por el sitio, sin redibujar ni crear variantes.

   Color: la clase `accent` de Tailwind NO sirve aquí — resuelve a
   `--movi-accent-rgb`, que en `:root` vale #164281 (el de la interfaz, y en la
   landing no hay sesión que lo reescriba). La landing fija el azul MOVI, que es
   el default de `oficinas.accent_color`.

   Tipografía: Sora (display) + Manrope (contenido), las de la plataforma desde
   el rediseño 2026-10. La landing deja atrás su import ad hoc de Inter para no
   cargar una cuarta familia. Si se prefiere Gotham (la del logotipo), basta con
   cambiar `font-display`/`font-sans` por `font-gotham` en este archivo.

   ⚠️ Las clases se escriben literales: Tailwind no genera nada que se arme por
   interpolación en runtime (el escáner lee el texto fuente).
   ═══════════════════════════════════════════════════════════════════════════ */

/** El año se calcula una vez, fuera del render: `new Date()` en render lo marca
 *  `react-hooks/purity` (reglas del React Compiler que aplica el lint del repo). */
const ANIO = new Date().getFullYear();

/** Grano sutil (SVG en línea, sin dependencias ni peticiones extra). */
const GRANO = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23g)' opacity='0.35'/%3E%3C/svg%3E\")",
  backgroundSize: '160px 160px',
} as const;

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#0E23E2]';

const PILL = `inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white transition-colors duration-150 hover:bg-[#0A1AB8] active:scale-[0.96] ${FOCUS}`;

const PILL_CLARO = `inline-flex items-center justify-center gap-2.5 rounded-full bg-white px-7 py-[17px] text-[14.5px] font-medium leading-none text-[#070C1C] transition-colors duration-150 hover:bg-white/85 active:scale-[0.96] ${FOCUS}`;

const QUILL = `inline-flex items-center gap-2 border-b border-[#E9E9E5] pb-0.5 text-[15px] font-medium text-[#0B0F1A] transition-colors duration-150 hover:border-[#0E23E2] hover:text-[#0E23E2] ${FOCUS}`;

const NAV_LINK = `py-3 text-[14.5px] text-[#4A5060] transition-colors duration-150 hover:text-[#0B0F1A] ${FOCUS}`;

const FOOT_LINK = `text-[15px] text-[#4A5060] transition-colors duration-150 hover:text-[#0E23E2] ${FOCUS}`;

const WRAP = 'mx-auto w-full max-w-[1200px] px-[clamp(20px,5vw,64px)]';
const SECCION = 'py-[clamp(72px,9vw,124px)]';
const IDX = 'text-[15px] tabular-nums text-[#6C7280]';
const H2 =
  'font-display text-[clamp(1.75rem,3.4vw,2.9rem)] font-medium leading-[1.08] tracking-[-0.032em] text-balance max-w-[20ch] text-[#0B0F1A]';
const H3 = 'font-display font-medium tracking-[-0.024em] text-[#0B0F1A]';
const LEAD = 'text-[clamp(1.05rem,1.4vw,1.2rem)] leading-[1.55] text-[#4A5060] max-w-[62ch]';
const ENT = 'max-w-[60ch] text-[#4A5060]';

const LOGO_SEGUWALLET = '/seguwallet-logo.png';

export function MoviOfficialLogo({ className = 'h-10 w-auto', fondoOscuro = false }: { className?: string; fondoOscuro?: boolean }) {
  return (
    <img
      src={fondoOscuro ? '/movirecurso_2.png' : '/movirecurso_1.png'}
      alt="movi.digital"
      className={`${className} object-contain`}
    />
  );
}

export function GrupoJiroLogo({ className = 'h-8 w-auto' }: { className?: string }) {
  return <img src="/logojiro.png" alt="JIRO y Asociados" className={`${className} object-contain`} />;
}

/** Entrada al cargar: el momento expresivo de la página.
 *
 *  🔑 La visibilidad la lleva el CSS (`.landing-reveal` → `.is-in`), no un
 *  `initial={{opacity:0}}` de la librería de animación: si el observador no
 *  dispara —pestaña en segundo plano, prerender, navegador sin
 *  IntersectionObserver— un `initial` deja la página EN BLANCO. Aquí hay una red
 *  de seguridad por tiempo, así que el contenido nunca se queda oculto. */
function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducir || typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-in');
      return;
    }

    const io = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
    );
    io.observe(el);

    const red = setTimeout(() => el.classList.add('is-in'), 1600);
    return () => {
      io.disconnect();
      clearTimeout(red);
    };
  }, []);

  return (
    <div ref={ref} className={`landing-reveal ${className ?? ''}`} style={{ transitionDelay: `${delay}s` }}>
      {children}
    </div>
  );
}

function FlechaSalida() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 10L10 2M10 2H4M10 2v6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function TramiteFila({ t, folio, estado, tono }: { t: string; folio: string; estado: string; tono: string }) {
  return (
    <li className="grid grid-cols-1 gap-y-1 border-t border-[#E9E9E5] px-5 py-[18px] sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-[18px]">
      <div>
        <p className="text-[15px] font-medium tracking-[-0.008em] text-[#0B0F1A]">{t}</p>
        <p className="mt-1 text-[13px] tabular-nums text-[#6C7280]">{folio}</p>
      </div>
      <span className="flex items-center gap-[7px] pt-[3px] text-[12.5px] text-[#4A5060] sm:whitespace-nowrap">
        <i className="block h-1.5 w-1.5 rounded-full" style={{ background: tono }} aria-hidden="true" />
        {estado}
      </span>
    </li>
  );
}

const MODULOS = [
  { t: 'Control de Trámites', d: 'Monitorea cotizaciones, emisiones, cancelaciones y endosos, con asignación directa al equipo de operaciones de Grupo JIRO.' },
  { t: 'Notificaciones en vivo', d: 'Avisos automáticos por WhatsApp y correo a tus clientes cuando su póliza o su recibo cambia de estado.' },
  { t: 'Mi CRM integrado', d: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.' },
  { t: 'Central de Producción', d: 'Tus comisiones quincenales, recibos cobrados y bonos, con claridad y exactitud.' },
  { t: 'Tu propia página web', d: 'Sitio profesional con tu nombre y cotizadores integrados que envían los prospectos directo a tu CRM.' },
  { t: 'Comunicados JIRO', d: 'Circulares oficiales, incentivos y campañas comerciales emitidas directamente por Grupo JIRO.' },
];

const CAPACIDADES = [
  { t: 'Trámites en línea', d: 'Cotizaciones, emisiones y endosos con seguimiento en vivo.' },
  { t: 'Avisos automáticos', d: 'WhatsApp y correo a tus clientes en cada cambio de estado.' },
  { t: 'Cartera 360°', d: 'Prospectos, clientes y vigencias en un solo CRM.' },
  { t: 'Presencia propia', d: 'Tu sitio web con cotizadores que envían los leads a tu CRM.' },
];

const PASOS = [
  ['Elige tu dirección', 'Un slug propio: agentedeseguros.website/tu-nombre.'],
  ['Selecciona tus ramos', 'Auto, hogar, vida, gastos médicos y más.'],
  ['Recibe los prospectos', 'Cada cotización entra a tu CRM con aviso inmediato.'],
];

const RAMOS = ['Seguro de auto', 'Hogar / casa', 'Vida y ahorro'];

const PREGUNTAS: { q: string; a: string; conEnlace?: boolean }[] = [
  {
    q: '¿Cómo accedo a MOVI Digital / Mi Oficina Virtual?',
    a: 'Si eres agente activo de Grupo JIRO, tu cuenta ya está habilitada. Ingresa desde',
    conEnlace: true,
  },
  {
    q: '¿Tiene algún costo para los asesores de Grupo JIRO?',
    a: 'No. MOVI Digital, tu página web personalizada, Seguwallet y Seguros Education son beneficios tecnológicos gratuitos y exclusivos para la fuerza de ventas de Grupo JIRO.',
  },
  {
    q: '¿Cómo obtengo y configuro mi página web personalizada?',
    a: 'Dentro de tu oficina virtual, entra a «Mi Marca» y «Mi Página Web». Ahí eliges tu slug personalizado (por ejemplo agentedeseguros.website/tu-nombre) y seleccionas tus ramos.',
  },
  {
    q: '¿Cómo recibo las alertas de prospectos y cambios de trámites?',
    a: 'El sistema está conectado a un gateway automático de WhatsApp y correo. Cuando un cliente cotiza en tu web o un trámite se emite, recibes la notificación de inmediato.',
  },
];

const NAV = [
  { label: 'Módulos', href: '#modulos' },
  { label: 'Tu página web', href: '#mi-web' },
  { label: 'Herramientas', href: '#herramientas' },
  { label: 'Preguntas', href: '#faq' },
];

export default function MoviProductLanding() {
  return (
    <>
      <Helmet>
        <title>MOVI Digital · Mi Oficina Virtual | Grupo JIRO</title>
        <meta
          name="description"
          content="MOVI Digital es la plataforma exclusiva de gestión para agentes de seguros de Grupo JIRO. Control de trámites, CRM, comisiones, tu web personalizada y notificaciones."
        />
        <meta
          name="keywords"
          content="MOVI Digital, Mi Oficina Virtual, Grupo JIRO, agentes de seguros, CRM para agentes, control de tramites, comisiones seguros, Seguwallet, Seguros Education"
        />
        <link rel="canonical" href="https://movi.digital/" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="MOVI Digital · Mi Oficina Virtual | Grupo JIRO" />
        <meta
          property="og:description"
          content="La plataforma digital concisa y de vanguardia para la red de agentes de Grupo JIRO."
        />
        <meta property="og:url" content="https://movi.digital/" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="MOVI Digital · Mi Oficina Virtual | Grupo JIRO" />
        <meta name="twitter:description" content="Gestión comercial y operativa para agentes de seguros." />
      </Helmet>

      {/* El reveal vive en CSS: el contenido se pinta y sólo se anima; nunca
          depende de JavaScript para ser visible. */}
      <style>{`
        .landing-reveal{opacity:0;transform:translateY(14px);transition:opacity .52s cubic-bezier(.2,.7,.3,1),transform .52s cubic-bezier(.2,.7,.3,1)}
        .landing-reveal.is-in{opacity:1;transform:none}
        @media (prefers-reduced-motion:reduce){.landing-reveal{opacity:1;transform:none;transition:none}}
      `}</style>

      <div
        className="movi-landing min-h-screen overflow-x-hidden bg-[#FBFBFA] font-sans text-[#0B0F1A] antialiased"
        style={
          {
            '--landing-marino': '#070C1C',
          } as CSSProperties
        }
      >
        {/* ── Barra superior ────────────────────────────────────────────── */}
        <header className="sticky top-0 z-40 border-b border-[#E9E9E5] bg-[rgba(251,251,250,0.86)] backdrop-blur-md">
          <div className={`${WRAP} relative flex h-[78px] items-center gap-6 lg:gap-10`}>
            <a href="#inicio" className={`flex items-center gap-3.5 rounded ${FOCUS}`} aria-label="MOVI Digital, inicio">
              <MoviOfficialLogo className="h-[30px] w-auto" />
              <span className="h-5 w-px bg-[#E9E9E5]" aria-hidden="true" />
              <GrupoJiroLogo className="h-[30px] w-auto" />
            </a>

            <nav className="ml-auto hidden items-center gap-[30px] lg:flex" aria-label="Secciones">
              {NAV.map((n) => (
                <a key={n.href} href={n.href} className={NAV_LINK}>
                  {n.label}
                </a>
              ))}
            </nav>

            <a href="https://app.movi.digital/login" className={`ml-auto hidden lg:inline-flex ${PILL}`}>
              Ingresar
            </a>

            {/* Menú móvil: divulgación nativa (sin estado, accesible por teclado) */}
            <details className="group relative ml-auto lg:hidden">
              <summary
                className={`flex cursor-pointer list-none items-center gap-2 rounded-full border border-[#E9E9E5] px-[18px] py-3.5 text-[14.5px] font-medium text-[#0B0F1A] [&::-webkit-details-marker]:hidden ${FOCUS}`}
              >
                Menú
                <span className="relative inline-block h-2 w-3.5" aria-hidden="true">
                  <span className="absolute left-0 top-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:translate-y-[3.2px] group-open:rotate-45" />
                  <span className="absolute bottom-0 left-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:-translate-y-[3.2px] group-open:-rotate-45" />
                </span>
              </summary>
              <nav
                className="absolute left-0 right-0 top-full grid border-t border-[#E9E9E5] bg-[#FBFBFA] px-[clamp(20px,5vw,64px)] pb-[18px] pt-2"
                aria-label="Secciones"
              >
                {NAV.map((n) => (
                  <a
                    key={n.href}
                    href={n.href}
                    className={`border-b border-[#E9E9E5] py-3.5 text-[16px] font-medium text-[#0B0F1A] ${FOCUS}`}
                  >
                    {n.label}
                  </a>
                ))}
                <a href="https://app.movi.digital/login" className={`py-3.5 text-[16px] font-medium text-[#0E23E2] ${FOCUS}`}>
                  Ingresar al portal
                </a>
              </nav>
            </details>
          </div>
        </header>

        <main>
          {/* ── Hero ────────────────────────────────────────────────────── */}
          <section id="inicio" className="relative pb-[clamp(44px,6vw,88px)] pt-[clamp(48px,7vw,104px)]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 mix-blend-multiply"
              style={{ ...GRANO, opacity: 0.5 }}
            />
            <div className={`${WRAP} relative grid items-center gap-[clamp(32px,5vw,84px)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]`}>
              <div>
                <Reveal>
                  <h1 className="max-w-[14ch] font-display text-[clamp(2.6rem,6.2vw,5.1rem)] font-medium leading-[0.98] tracking-[-0.042em] text-balance text-[#0B0F1A]">
                    Toda tu operación de seguros, en un solo lugar.
                  </h1>
                </Reveal>
                <Reveal delay={0.06}>
                  <p className={`mt-[26px] ${LEAD}`}>
                    Controla tus trámites en vivo, atiende prospectos en tu CRM, consulta tus comisiones y haz crecer tu
                    cartera con tu propia página web profesional.
                  </p>
                </Reveal>
                <Reveal delay={0.12}>
                  <div className="mt-[38px] flex flex-wrap items-center gap-x-[30px] gap-y-4">
                    <a href="https://app.movi.digital/login" className={PILL}>
                      Ingresar a mi oficina
                    </a>
                    <a
                      href="https://agentedeseguros.website/ejemplo"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${QUILL} group/quill`}
                    >
                      Ver una página de agente en vivo
                      <span className="transition-transform duration-200 group-hover/quill:translate-x-[3px] group-hover/quill:-translate-y-[3px]">
                        <FlechaSalida />
                      </span>
                    </a>
                  </div>
                </Reveal>
              </div>

              {/* Panel de producto: sombra en capas para la elevación, borde estructural */}
              <Reveal delay={0.08}>
                <div
                  className="overflow-hidden rounded-[22px] border border-[#E9E9E5] bg-white shadow-[0_1px_1px_rgba(11,15,26,0.03),0_6px_14px_-8px_rgba(11,15,26,0.10),0_28px_60px_-34px_rgba(14,35,226,0.28)]"
                  role="img"
                  aria-label="Ejemplo de la Mesa de Control de Trámites en MOVI Digital"
                >
                  <div className="flex items-center gap-[9px] border-b border-[#E9E9E5] px-[18px] py-3.5">
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E3DE]" />
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E3DE]" />
                    <span className="ml-2 hidden text-[12.5px] text-[#6C7280] sm:inline">
                      app.movi.digital · Mi Oficina Virtual
                    </span>
                    <span className="ml-auto flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-[#6C7280]">
                      <i className="block h-1.5 w-1.5 rounded-full bg-[#12A150]" aria-hidden="true" />
                      En vivo
                    </span>
                  </div>
                  <div className="flex items-baseline gap-3 px-5 pb-1.5 pt-5">
                    <p className="text-[16px] font-medium tracking-[-0.01em] text-[#0B0F1A]">Mesa de Control de Trámites</p>
                    <span className="ml-auto text-[13px] tabular-nums text-[#6C7280]">14 en curso</span>
                  </div>
                  <ul className="mt-1.5">
                    <TramiteFila
                      t="Emisión · Auto cobertura amplia"
                      folio="Folio TR-8821 · Plan anual"
                      estado="Póliza emitida"
                      tono="#12A150"
                    />
                    <TramiteFila
                      t="Endoso · Aumento de suma asegurada"
                      folio="Folio TR-8822 · Flotillas"
                      estado="En revisión de operaciones"
                      tono="#C2760A"
                    />
                    <TramiteFila
                      t="Cotización · Gastos médicos mayores"
                      folio="Folio TR-8823 · Plan familiar"
                      estado="Cotización lista"
                      tono="#0E23E2"
                    />
                  </ul>
                  <div className="flex items-center gap-2.5 border-t border-[#E9E9E5] px-5 pb-5 pt-4 text-[12.5px] text-[#6C7280]">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M7 1v12M1 7h12" stroke="#6C7280" strokeWidth="1.3" />
                    </svg>
                    Avisos automáticos por WhatsApp y correo en cada cambio de estado
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          {/* ── Capacidades: agrupadas con espacio, sin líneas ni tarjetas ── */}
          <div className="border-t border-[#E9E9E5] py-[clamp(56px,7vw,88px)]">
            <div className={`${WRAP} grid gap-x-[clamp(20px,4vw,56px)] gap-y-9 sm:grid-cols-2 lg:grid-cols-4`}>
              {CAPACIDADES.map((c, i) => (
                <Reveal key={c.t} delay={i * 0.05}>
                  <p className="text-[14.5px] font-medium tracking-[-0.01em] text-[#0B0F1A]">{c.t}</p>
                  <p className="mt-2 text-[15px] text-[#4A5060]">{c.d}</p>
                </Reveal>
              ))}
            </div>
          </div>

          {/* ── 01 · Módulos ────────────────────────────────────────────── */}
          <section id="modulos" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>01</p>
                  <h2 className={H2}>Todo lo que haces en el día, resuelto en tu oficina virtual</h2>
                </Reveal>
                <Reveal delay={0.06}>
                  <p className={ENT}>
                    La fuerza comercial y operativa de Grupo JIRO concentrada en un solo lugar, sin hojas de cálculo
                    paralelas ni trámites que se pierden en el camino.
                  </p>
                </Reveal>
              </div>

              <div className="border-t border-[#E9E9E5]">
                {MODULOS.map((m, i) => (
                  <Reveal key={m.t}>
                    <article className="grid items-baseline gap-x-[clamp(16px,3vw,44px)] gap-y-1 border-b border-[#E9E9E5] py-[clamp(24px,3vw,34px)] lg:grid-cols-[56px_minmax(0,1fr)_minmax(0,1.1fr)]">
                      <span className={IDX}>{String(i + 1).padStart(2, '0')}</span>
                      <h3 className={`${H3} text-[clamp(1.1rem,1.6vw,1.35rem)] tracking-[-0.022em]`}>{m.t}</h3>
                      <p className="max-w-[58ch] text-[#4A5060]">{m.d}</p>
                    </article>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* ── 02 · Tu página web ──────────────────────────────────────── */}
          <section id="mi-web" className={`${SECCION} border-t border-[#E9E9E5]`}>
            <div className={`${WRAP} grid items-center gap-[clamp(32px,5vw,72px)] lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]`}>
              <div>
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>02</p>
                  <h2 className={H2}>Tu página web conectada al CRM</h2>
                </Reveal>
                <Reveal delay={0.06}>
                  <p className={`mt-6 ${LEAD}`}>
                    Cada asesor de Grupo JIRO cuenta con su propio sitio oficial para captar prospectos y cotizar
                    seguros. Los leads llegan a tu CRM, no a una bandeja perdida.
                  </p>
                </Reveal>
                <Reveal delay={0.1}>
                  <ol className="mt-[34px]">
                    {PASOS.map(([t, d], i) => (
                      <li
                        key={t}
                        className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-4 border-t border-[#E9E9E5] py-[18px] last:border-b"
                      >
                        <span className="pt-0.5 text-[14px] tabular-nums text-[#6C7280]">{i + 1}</span>
                        <div>
                          <b className="block text-[15.5px] font-medium tracking-[-0.012em] text-[#0B0F1A]">{t}</b>
                          <span className="text-[15px] text-[#4A5060]">{d}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </Reveal>
              </div>

              <Reveal delay={0.08}>
                <div
                  className="overflow-hidden rounded-[22px] border border-[#E9E9E5] bg-white shadow-[0_1px_1px_rgba(11,15,26,0.03),0_30px_60px_-38px_rgba(11,15,26,0.35)]"
                  role="img"
                  aria-label="Ejemplo de página web de agente"
                >
                  <div className="flex items-center gap-[9px] border-b border-[#E9E9E5] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E3DE]" />
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E3DE]" />
                    <svg className="ml-1" width="11" height="13" viewBox="0 0 11 13" fill="none" aria-hidden="true">
                      <rect x="1" y="5.4" width="9" height="6.6" rx="1.4" stroke="#6C7280" />
                      <path d="M3.2 5.4V3.6a2.3 2.3 0 014.6 0v1.8" stroke="#6C7280" />
                    </svg>
                    agentedeseguros.website/tu-nombre
                  </div>
                  <div className="p-[clamp(24px,3vw,36px)]">
                    <p className="text-[13px] text-[#6C7280]">Asesor de seguros certificado</p>
                    <h3 className="mt-3 font-display text-[clamp(1.35rem,2.3vw,1.9rem)] font-medium tracking-[-0.034em] text-[#0B0F1A]">
                      Tu nombre, tu despacho
                    </h3>
                    <p className="mt-2.5 max-w-[44ch] text-[15px] text-[#4A5060]">
                      Asesoría en seguros de auto, hogar, vida y gastos médicos, respaldada por Grupo JIRO.
                    </p>
                    <div className="mt-6">
                      {RAMOS.map((ramo) => (
                        <div
                          key={ramo}
                          className="flex items-center justify-between gap-3 border-t border-[#E9E9E5] py-3.5 text-[15px] text-[#0B0F1A]"
                        >
                          <span>{ramo}</span>
                          <span className="text-[13px] text-[#6C7280]">Cotizar</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
                      <a
                        href="https://agentedeseguros.website/ejemplo"
                        target="_blank"
                        rel="noopener noreferrer"
                        className={PILL}
                      >
                        Ver ejemplo en vivo
                      </a>
                      <a href="https://app.movi.digital/login" className={`${QUILL} group/quill2`}>
                        Configurar la mía
                        <span className="transition-transform duration-200 group-hover/quill2:translate-x-[3px] group-hover/quill2:-translate-y-[3px]">
                          <FlechaSalida />
                        </span>
                      </a>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          {/* ── 03 · Herramientas ───────────────────────────────────────── */}
          <section id="herramientas" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>03</p>
                  <h2 className={H2}>Herramientas que acompañan al asesor y a su cliente</h2>
                </Reveal>
                <Reveal delay={0.06}>
                  <p className={ENT}>
                    Tecnología móvil para tus clientes y formación continua para tu desarrollo profesional. Sin costo
                    para la fuerza de ventas de Grupo JIRO.
                  </p>
                </Reveal>
              </div>

              <div className="border-t border-[#E9E9E5]">
                <Reveal>
                  <article className="grid items-center gap-[clamp(20px,4vw,56px)] border-b border-[#E9E9E5] py-[clamp(30px,4vw,46px)] lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]">
                    <div className="flex items-center gap-3">
                      <img src={LOGO_SEGUWALLET} alt="Seguwallet" className="h-[58px] w-auto object-contain" />
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>
                        Seguwallet: la cartera digital de tus clientes
                      </h3>
                      <p className="mt-2.5 max-w-[62ch] text-[#4A5060]">
                        Consultar pólizas, descargar recibos en PDF y reportar siniestros sin contraseñas: acceso con OTP
                        por WhatsApp.
                      </p>
                    </div>
                    <a
                      href="https://seguwallet.mx"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${QUILL} group/quill3 lg:whitespace-nowrap`}
                    >
                      Conocer Seguwallet
                      <span className="transition-transform duration-200 group-hover/quill3:translate-x-[3px] group-hover/quill3:-translate-y-[3px]">
                        <FlechaSalida />
                      </span>
                    </a>
                  </article>
                </Reveal>

                <Reveal>
                  <article className="grid items-center gap-[clamp(20px,4vw,56px)] border-b border-[#E9E9E5] py-[clamp(30px,4vw,46px)] lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]">
                    <div className="flex items-center gap-3">
                      <span
                        className="grid h-9 w-9 place-items-center rounded-[10px] bg-[rgba(14,35,226,0.07)] text-[#0E23E2]"
                        aria-hidden="true"
                      >
                        <svg width="17" height="17" viewBox="0 0 17 17" fill="none">
                          <path d="M8.5 1.4L15.6 14.2H1.4L8.5 1.4z" stroke="currentColor" strokeWidth="1.3" />
                        </svg>
                      </span>
                      <span className="text-[1.15rem] font-medium tracking-[-0.022em] text-[#0B0F1A]">Seguros Education</span>
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>Academia y certificaciones</h3>
                      <p className="mt-2.5 max-w-[62ch] text-[#4A5060]">
                        Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con
                        aseguradoras y diplomados universitarios con UTEL.
                      </p>
                    </div>
                    <a
                      href="https://seguros.education"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${QUILL} group/quill4 lg:whitespace-nowrap`}
                    >
                      Ir a Seguros Education
                      <span className="transition-transform duration-200 group-hover/quill4:translate-x-[3px] group-hover/quill4:-translate-y-[3px]">
                        <FlechaSalida />
                      </span>
                    </a>
                  </article>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── 04 · Preguntas ──────────────────────────────────────────── */}
          <section id="faq" className={`${SECCION} border-t border-[#E9E9E5]`}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>04</p>
                  <h2 className={H2}>Lo que preguntan antes de entrar</h2>
                </Reveal>
                <Reveal delay={0.06}>
                  <p className={ENT}>
                    Si falta algo, la Mesa de Operaciones de Grupo JIRO lo resuelve por los canales oficiales.
                  </p>
                </Reveal>
              </div>

              <div className="border-t border-[#E9E9E5]">
                {PREGUNTAS.map((p, i) => (
                  <Reveal key={p.q}>
                    <details className="group border-b border-[#E9E9E5]" open={i === 0}>
                      <summary
                        className={`flex cursor-pointer list-none items-start gap-6 py-[26px] text-[clamp(1.05rem,1.6vw,1.25rem)] font-medium tracking-[-0.02em] text-[#0B0F1A] transition-colors duration-150 hover:text-[#4A5060] [&::-webkit-details-marker]:hidden ${FOCUS}`}
                      >
                        {p.q}
                        <span className="relative ml-auto h-6 w-6 flex-none text-[#6C7280] transition-colors group-open:text-[#0E23E2]">
                          <span className="absolute left-0 top-[11px] h-[1.5px] w-6 bg-current" aria-hidden="true" />
                          <span
                            className="absolute left-[11px] top-0 h-6 w-[1.5px] bg-current transition-transform duration-200 group-open:scale-y-0"
                            aria-hidden="true"
                          />
                        </span>
                      </summary>
                      <div className="max-w-[68ch] pb-7 text-[#4A5060]">
                        {p.a}
                        {p.conEnlace ? (
                          <>
                            {' '}
                            <a
                              href="https://app.movi.digital/login"
                              className={`text-[#0E23E2] underline decoration-[rgba(14,35,226,0.32)] underline-offset-2 ${FOCUS}`}
                            >
                              app.movi.digital/login
                            </a>{' '}
                            con tu correo y contraseña registrados.
                          </>
                        ) : null}
                      </div>
                    </details>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* ── Banda oscura: el momento expresivo de la página ─────────── */}
          <section className="relative overflow-hidden bg-[#070C1C]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 mix-blend-screen"
              style={{ ...GRANO, opacity: 0.22 }}
            />
            <div className={`${WRAP} relative grid items-end gap-[clamp(28px,5vw,72px)] py-[clamp(80px,10vw,132px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
              <Reveal>
                <MoviOfficialLogo className="mb-[34px] h-[38px] w-auto" fondoOscuro />
                <h2 className="max-w-[22ch] font-display text-[clamp(1.75rem,3.4vw,2.9rem)] font-medium leading-[1.08] tracking-[-0.032em] text-balance text-white">
                  Haz crecer tu despacho con la tecnología de Grupo JIRO
                </h2>
                <p className="mt-[22px] max-w-[56ch] text-white/62">
                  Ingresa hoy a tu oficina virtual y aprovecha todas las herramientas disponibles.
                </p>
              </Reveal>
              <Reveal delay={0.08}>
                <a href="https://app.movi.digital/login" className={PILL_CLARO}>
                  Ingresar
                </a>
              </Reveal>
            </div>
          </section>
        </main>

        {/* ── Pie ───────────────────────────────────────────────────────── */}
        <footer className="border-t border-[#E9E9E5] pb-10 pt-[clamp(52px,7vw,84px)]">
          <div className={WRAP}>
            <div className="grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <div className="flex items-center gap-3.5">
                  <MoviOfficialLogo className="h-[26px] w-auto" />
                  <span className="h-[18px] w-px bg-[#E9E9E5]" aria-hidden="true" />
                  <a
                    href="https://www.grupojiro.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`rounded ${FOCUS}`}
                  >
                    <GrupoJiroLogo className="h-[30px] w-auto" />
                  </a>
                </div>
                <p className="mt-[18px] max-w-[46ch] text-[15px] text-[#4A5060]">
                  <strong className="font-medium text-[#0B0F1A]">MOVI.Digital · Mi Oficina Virtual</strong> es la
                  plataforma de gestión operativa y comercial exclusiva de{' '}
                  <strong className="font-medium text-[#0B0F1A]">Grupo JIRO</strong> para su red de agentes de seguros.
                </p>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium text-[#0B0F1A]">Módulos</h4>
                <ul className="grid gap-[11px]">
                  {[
                    ['Control de Trámites', '#modulos'],
                    ['Mi CRM de Asesor', '#modulos'],
                    ['Central de Producción', '#modulos'],
                    ['Mi Página Web', '#mi-web'],
                  ].map(([t, h]) => (
                    <li key={t}>
                      <a href={h} className={FOOT_LINK}>
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium text-[#0B0F1A]">Ecosistema</h4>
                <ul className="grid gap-[11px]">
                  <li>
                    <a href="https://app.movi.digital/login" className={FOOT_LINK}>
                      Ingresar al portal
                    </a>
                  </li>
                  <li>
                    <a href="https://seguwallet.mx" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>
                      Seguwallet
                    </a>
                  </li>
                  <li>
                    <a href="https://seguros.education" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>
                      Seguros Education
                    </a>
                  </li>
                  <li>
                    <a href="https://www.grupojiro.com" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>
                      Grupo JIRO
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="mt-[clamp(44px,6vw,68px)] flex flex-wrap justify-between gap-3 border-t border-[#E9E9E5] pt-[26px] text-[14px] text-[#6C7280]">
              <p className="m-0">© {ANIO} MOVI Digital · Grupo JIRO. Todos los derechos reservados.</p>
              <p className="m-0">
                Desarrollado por{' '}
                <a
                  href="https://mekate.mx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`font-medium text-[#4A5060] transition-colors duration-150 hover:text-[#0E23E2] ${FOCUS}`}
                >
                  Mekate Studio
                </a>
              </p>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
