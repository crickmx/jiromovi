import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`
   ───────────────────────────────────────────────────────────────────────────
   REGLA DE ESTE ARCHIVO: aquí sólo entra lo que EXISTE en producción.

   Todo el contenido está verificado contra el producto, no contra el marketing
   anterior:
     · `store/movi/ficha.md` — la ficha oficial de tienda (App Store / Play), con
       el texto aprobado y la lista real de funciones.
     · Las rutas reales de la app (`src/pages/MoviFullRoutes.tsx`).
     · Las pantallas reales que se ven en `store/movi/capturas/`, que son las que
       se publicaron en las tiendas. Esas capturas se extrajeron del marco
       promocional y se guardan en `public/capturas/movi/*.webp` (53–62 kB).

   NO se inventan módulos, funciones, cifras ni nombres: los datos que se leen en
   las maquetas (folios TK…, «Póliza emitida», $48,230.50, GNP/AXA/Quálitas/
   Seguros Monterrey, «78% de tu meta anual») son los que muestran las capturas
   oficiales de la app.

   Reglas del sitio que no se tocan: una sola píldora y con un hecho real, sin
   rótulos en mayúsculas sobre cada titular, sin palabra de color en el titular,
   sin rejillas de tarjetas iguales con icono arriba, y los logos oficiales sin
   redibujar ni recolorear.

   Color: la clase `accent` de Tailwind NO sirve (resuelve a #164281). El azul
   MOVI va literal (#0E23E2) y su tinte (#EDF0FF) para las bandas.

   Tailwind: clases literales. Nada armado por interpolación en runtime, porque el
   escáner lee el texto fuente y no lo genera.

   Movimiento: transform/opacity; con `prefers-reduced-motion` se apagan
   carrusel, marquesinas, auroras, retícula, latidos, flotantes y foco. El
   contenido no depende de JS para verse: la clase `landing-anim` la pone JS al
   montar y hay red de seguridad por tiempo.
   ═══════════════════════════════════════════════════════════════════════════ */

const ANIO = new Date().getFullYear();

const RETICULA = {
  backgroundImage:
    'linear-gradient(to right, rgba(14,35,226,0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(14,35,226,0.055) 1px, transparent 1px)',
  backgroundSize: '56px 56px',
} as const;

const GRANO = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23g)' opacity='0.4'/%3E%3C/svg%3E\")",
  backgroundSize: '160px 160px',
} as const;

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#0E23E2]';

const PILL = `inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white shadow-[0_1px_2px_rgba(11,15,26,0.06),0_14px_34px_-14px_rgba(14,35,226,0.75)] transition-[background-color,box-shadow] duration-200 hover:bg-[#0A1AB8] hover:shadow-[0_1px_2px_rgba(11,15,26,0.06),0_20px_44px_-14px_rgba(14,35,226,0.9)] ${FOCUS}`;

const PILL_FANTASMA = `inline-flex items-center justify-center gap-2.5 rounded-full border border-[#E0E0DA] bg-white px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-[#0B0F1A] shadow-[0_1px_2px_rgba(11,15,26,0.04)] transition-[border-color,background-color] duration-200 hover:border-[#C9C9C1] hover:bg-[#FAFAF8] ${FOCUS}`;

const QUILL = `inline-flex items-center gap-2 text-[15px] font-medium text-[#0E23E2] transition-colors duration-200 hover:text-[#0A1AB8] ${FOCUS}`;

const NAV_LINK = `relative py-3 text-[14.5px] text-[#4A5060] transition-colors duration-200 hover:text-[#0B0F1A] ${FOCUS}`;

const WRAP = 'mx-auto w-full max-w-[1200px] px-[clamp(20px,5vw,64px)]';
const SECCION = 'py-[clamp(72px,9vw,124px)]';
const IDX = 'text-[15px] tabular-nums text-[#6C7280]';
const H2 =
  'font-display text-[clamp(1.9rem,4vw,3.3rem)] font-medium leading-[1.04] tracking-[-0.035em] text-balance max-w-[20ch] text-[#0B0F1A]';
const H3 = 'font-display font-medium tracking-[-0.024em] text-[#0B0F1A]';
const LEAD = 'text-[clamp(1.05rem,1.4vw,1.2rem)] leading-[1.55] text-[#4A5060] max-w-[58ch]';
const ENT = 'max-w-[62ch] text-[#4A5060]';

const EASE: [number, number, number, number] = [0.2, 0.7, 0.3, 1];

const LOGO_SEGUWALLET = '/seguwallet-logo.png';
const LOGO_EDUCATION = '/movirecurso_11.png';

/* ── Las pantallas REALES de la app (capturas oficiales de tienda) ────────── */

const PANTALLAS = [
  {
    clave: 'oficina',
    src: '/capturas/movi/oficina.webp',
    alt: 'Pantalla de inicio de MOVI Digital: producción, metas y convención del agente',
    titulo: 'Tu oficina, en el bolsillo',
    bajada: 'Producción, metas y convención de un vistazo.',
  },
  {
    clave: 'tramites',
    src: '/capturas/movi/tramites.webp',
    alt: 'Pantalla de Trámites de MOVI Digital con folios y estatus',
    titulo: 'Todos tus trámites, en tiempo real',
    bajada: 'Emisiones, endosos y renovaciones con seguimiento.',
  },
  {
    clave: 'colaboracion',
    src: '/capturas/movi/colaboracion.webp',
    alt: 'Detalle de un trámite con comentarios, archivos y menciones',
    titulo: 'Colabora con Mesa de Control',
    bajada: 'Comentarios, archivos y menciones en cada trámite.',
  },
  {
    clave: 'comisiones',
    src: '/capturas/movi/comisiones.webp',
    alt: 'Pantalla de comisiones por aseguradora y por póliza',
    titulo: 'Tus comisiones, claras y a tiempo',
    bajada: 'Detalle por aseguradora y por póliza.',
  },
  {
    clave: 'cotizador',
    src: '/capturas/movi/cotizador.webp',
    alt: 'Multicotizador comparando aseguradoras para un seguro de auto',
    titulo: 'Cotiza y comparte en minutos',
    bajada: 'Compara aseguradoras y envía el comparativo a tu cliente.',
  },
];

/** Módulos reales, cada uno con su pantalla real (mismo índice que PANTALLAS). */
const MODULOS = [
  {
    t: 'Trámites con seguimiento',
    d: 'Levanta emisiones, endosos, renovaciones y cobranza en segundos. Ve el estatus, quién lo atiende y la fecha promesa.',
    pantalla: 1,
    dato: 'TK4A92F · Emisión de póliza de auto · Póliza emitida',
  },
  {
    t: 'Colabora en cada trámite',
    d: 'Comenta, menciona a tu equipo y adjunta documentos o fotos desde la cámara, todo dentro del trámite.',
    pantalla: 2,
    dato: 'TK7C11B · Cotización Gastos Médicos · En revisión',
  },
  {
    t: 'Tus comisiones, claras',
    d: 'Detalle por aseguradora y por póliza, con tu estado de cuenta en PDF.',
    pantalla: 3,
    dato: 'Total a pagar $48,230.50 · depósito 15 de noviembre',
  },
  {
    t: 'Cotiza y comparte',
    d: 'Compara aseguradoras para el mismo riesgo y envía el comparativo a tu cliente por WhatsApp.',
    pantalla: 4,
    dato: 'Quálitas $11,840 · GNP $12,390 · AXA $12,960 · HDI $13,105',
  },
  {
    t: 'Tu producción y tu convención',
    d: 'Tu avance contra la meta, tu nivel de convención y lo que te falta para el siguiente.',
    pantalla: 0,
    dato: '78% de tu meta anual · faltan $356,000 · Nivel Oro',
  },
];

const PILARES = [
  { t: 'Trámites con seguimiento en tiempo real', d: 'Estatus, responsable y fecha promesa de cada trámite.' },
  { t: 'Tus comisiones claras', d: 'Por aseguradora y por póliza, con estado de cuenta en PDF.' },
  { t: 'Cotiza y comparte', d: 'Compara aseguradoras y manda el comparativo por WhatsApp.' },
  { t: 'CRM y cartera', d: 'Clientes, prospectos y pólizas, con recordatorios de renovación.' },
];

const ECOSISTEMA = [
  'Mi CRM y cartera',
  'Agenda',
  'Comunicados',
  'Aula Virtual',
  'MOVI Store',
  'Asistente Chava',
  'Mi página web',
  'Centro digital: correo, WhatsApp y chat',
];

/** Flujo real: lo que se ve en el cotizador, en trámites y en comisiones. */
const FLUJO = [
  { t: 'Cotizas en el multicotizador', d: 'Comparas aseguradoras para el mismo riesgo.', icono: 'cotiza' },
  { t: 'Se levanta el trámite', d: 'Con estatus, responsable y fecha promesa.', icono: 'tramite' },
  { t: 'Colaboras en el trámite', d: 'Comentarios, menciones y documentos adjuntos.', icono: 'colabora' },
  { t: 'Cae tu comisión', d: 'Por aseguradora y por póliza, con estado de cuenta en PDF.', icono: 'comision' },
];

/** Aseguradoras cuyos logos ya están en el sitio, y que el cotizador compara. */
const ASEGURADORAS = [
  { src: '/gnp-seguros.png', alt: 'GNP Seguros' },
  { src: '/qualitas-compania-de-seguros-logo-png_seeklogo-329374-2.png', alt: 'Quálitas' },
  { src: '/mapfre-seguros-logo-png_seeklogo-225013.png', alt: 'Mapfre' },
  { src: '/chubb-logo-png_seeklogo-299281.png', alt: 'Chubb' },
  { src: '/inbursa-logo-png_seeklogo-403106.png', alt: 'Inbursa' },
  { src: '/zurich-logo-png_seeklogo-156664.png', alt: 'Zurich' },
  { src: '/logo_anaseguros.png', alt: 'ANA Seguros' },
  { src: '/plan-seguro-logo.png', alt: 'Plan Seguro' },
  { src: '/seguros-atlas-logo-png_seeklogo-251455.png', alt: 'Seguros Atlas' },
  { src: '/afirme-logo-png_seeklogo-4173.png', alt: 'Afirme' },
  { src: '/allianz-seguros-logo-png_seeklogo-179147.png', alt: 'Allianz' },
];

/** Comisiones por aseguradora: los importes que muestra la captura oficial. */
const COMISIONES: [string, number, string][] = [
  ['GNP Seguros', 19840, '#0E23E2'],
  ['AXA Seguros', 14210, '#7A5AF8'],
  ['Quálitas', 9630, '#12A150'],
  ['Seguros Monterrey', 4550, '#C2760A'],
];

const PREGUNTAS: { q: string; a: string; conEnlace?: boolean }[] = [
  {
    q: '¿Cómo accedo a MOVI Digital?',
    a: 'Con la cuenta que te asigna Grupo JIRO o tu oficina. Si ya eres agente o colaborador de la red, entra desde',
    conEnlace: true,
  },
  {
    q: '¿Tiene algún costo para los agentes y colaboradores?',
    a: 'No. MOVI Digital es gratuita y sin compras dentro de la app ni anuncios. Cualquier servicio entre Grupo JIRO y sus agentes se factura bajo su contrato comercial, fuera de la app.',
  },
  {
    q: '¿Qué incluye además de trámites y comisiones?',
    a: 'Aula Virtual, comunicados, MOVI Store y el asistente Chava; más agenda, mi página web y el centro digital con correo, WhatsApp y chat, según los permisos de tu cuenta.',
  },
  {
    q: '¿Cómo me llegan los avisos de mis trámites?',
    a: 'Con notificaciones dentro de la app y por los canales que tu oficina tenga habilitados. Cada trámite trae su estatus, su responsable y su fecha promesa, y puedes seguir la conversación ahí mismo.',
  },
];

const NAV = [
  { label: 'Tu oficina', href: '#oficina' },
  { label: 'Módulos', href: '#modulos' },
  { label: 'Cotizador', href: '#cotizador' },
  { label: 'Ecosistema', href: '#ecosistema' },
];

/* ── Ambiente ─────────────────────────────────────────────────────────────── */

function useRevelar() {
  useEffect(() => {
    const raiz = document.documentElement;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver === 'undefined') return;
    raiz.classList.add('landing-anim');
    const pendientes = new Set<Element>(document.querySelectorAll('.landing-reveal, .landing-linea'));
    const mostrar = (el: Element) => el.classList.add('is-in');
    const io = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((e) => {
          if (!e.isIntersecting) return;
          mostrar(e.target);
          pendientes.delete(e.target);
          io.unobserve(e.target);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
    );
    pendientes.forEach((el) => io.observe(el));
    const red = setTimeout(() => pendientes.forEach(mostrar), 1800);
    const alVolver = () => {
      if (document.visibilityState === 'visible') setTimeout(() => pendientes.forEach(mostrar), 800);
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      io.disconnect();
      clearTimeout(red);
      document.removeEventListener('visibilitychange', alVolver);
      raiz.classList.remove('landing-anim');
    };
  }, []);
}

/** `#root` es height:100vh/overflow:hidden: sin `public-page` la página NO se
 *  desplaza. En movi.digital la pone PublicPageClass; la landing también se monta
 *  en beta y en las vistas de diseño, así que lo asegura ella misma. */
function useEntornoLanding() {
  useEffect(() => {
    const raiz = document.getElementById('root');
    const teniaClase = raiz?.classList.contains('public-page') ?? false;
    raiz?.classList.add('public-page');
    const fondoPrevio = document.body.style.backgroundColor;
    document.body.style.backgroundColor = '#F7F7F5';
    return () => {
      if (!teniaClase) raiz?.classList.remove('public-page');
      document.body.style.backgroundColor = fondoPrevio;
    };
  }, []);
}

function useFocoCursor() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(hover: none)').matches) return;
    const raiz = document.documentElement;
    let raf = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.3;
    const pintar = () => {
      raf = 0;
      raiz.style.setProperty('--foco-x', `${x}px`);
      raiz.style.setProperty('--foco-y', `${y}px`);
    };
    const mover = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!raf) raf = requestAnimationFrame(pintar);
    };
    window.addEventListener('pointermove', mover, { passive: true });
    pintar();
    return () => {
      window.removeEventListener('pointermove', mover);
      if (raf) cancelAnimationFrame(raf);
      raiz.style.removeProperty('--foco-x');
      raiz.style.removeProperty('--foco-y');
    };
  }, []);
}

/* ── Piezas ───────────────────────────────────────────────────────────────── */

function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <div className={`landing-reveal ${className ?? ''}`} style={reduce ? undefined : { transitionDelay: `${delay}s` }}>
      {children}
    </div>
  );
}

function Linea({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <span className="landing-linea block">
      <span className={`landing-linea-int ${className ?? ''}`} style={reduce ? undefined : { transitionDelay: `${delay}s` }}>
        {children}
      </span>
    </span>
  );
}

function Magnetico({
  children,
  href,
  className,
  externo = false,
}: {
  children: ReactNode;
  href: string;
  className: string;
  externo?: boolean;
}) {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  const y = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  const estilo: CSSProperties | undefined = reduce ? undefined : { x, y };
  return (
    <motion.a
      href={href}
      {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={className}
      style={estilo}
      onPointerMove={
        reduce
          ? undefined
          : (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              x.set(((e.clientX - (r.left + r.width / 2)) / r.width) * 14);
              y.set(((e.clientY - (r.top + r.height / 2)) / r.height) * 10);
            }
      }
      onPointerLeave={reduce ? undefined : () => { x.set(0); y.set(0); }}
    >
      {children}
    </motion.a>
  );
}

function FlechaSalida() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 10L10 2M10 2H4M10 2v6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function Flecha() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2 7h9M7.5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Marco de teléfono con la pantalla REAL de la app dentro. */
function Telefono({ pantalla, className, brillo = true }: { pantalla: number; className?: string; brillo?: boolean }) {
  const p = PANTALLAS[pantalla];
  return (
    <div
      className={`relative rounded-[2.6rem] border border-[#E2E2DC] bg-[#0B0F1A] p-[7px] shadow-[0_2px_4px_rgba(11,15,26,0.06),0_40px_80px_-40px_rgba(11,15,26,0.55)] ${className ?? ''}`}
    >
      <div className="relative overflow-hidden rounded-[2.1rem] bg-white">
        <img src={p.src} alt={p.alt} width={810} height={1352} className="block h-auto w-full" loading="lazy" decoding="async" />
        {brillo && (
          <span
            aria-hidden="true"
            className="landing-brillo pointer-events-none absolute inset-y-0 -left-1/3 w-1/3"
            style={{ background: 'linear-gradient(100deg, transparent, rgba(255,255,255,0.5), transparent)' }}
          />
        )}
      </div>
    </div>
  );
}

/** Carrusel de pantallas reales: avanza solo, con barra de progreso y puntos. */
function Carrusel({ activa, setActiva }: { activa: number; setActiva: (n: number) => void }) {
  const reduce = useReducedMotion();
  const [pausado, setPausado] = useState(false);

  useEffect(() => {
    if (reduce || pausado) return;
    const id = setInterval(() => setActiva((activa + 1) % PANTALLAS.length), 4600);
    return () => clearInterval(id);
  }, [activa, pausado, reduce, setActiva]);

  const p = PANTALLAS[activa];

  return (
    <div
      className="grid items-center gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.86fr)]"
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
    >
      <div className="order-2 lg:order-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={p.clave}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.4, ease: EASE }}
          >
            <p className="text-[13px] font-medium text-[#0E23E2]">{String(activa + 1).padStart(2, '0')} / 05</p>
            <h3 className={`mt-3 ${H3} text-[clamp(1.4rem,2.6vw,2.1rem)]`}>{p.titulo}</h3>
            <p className={`mt-3 ${LEAD}`}>{p.bajada}</p>
          </motion.div>
        </AnimatePresence>

        <div className="mt-7 flex items-center gap-2" role="tablist" aria-label="Pantallas de la app">
          {PANTALLAS.map((s, i) => (
            <button
              key={s.clave}
              type="button"
              role="tab"
              aria-selected={i === activa}
              aria-label={s.titulo}
              onClick={() => setActiva(i)}
              className={`h-1.5 rounded-full transition-all duration-500 ${i === activa ? 'w-10 bg-[#0E23E2]' : 'w-4 bg-[#D6DAE6] hover:bg-[#B9C2DA]'} ${FOCUS}`}
            />
          ))}
        </div>
      </div>

      <div className="relative order-1 flex justify-center lg:order-2 [perspective:1500px]">
        <div aria-hidden="true" className="landing-flota absolute -left-2 top-8 hidden h-12 w-12 place-items-center rounded-2xl border border-[#D8DEFA] bg-white/85 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm sm:grid" >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.4" stroke="#0E23E2" strokeWidth="1.4" /><path d="M10 5.8v4.4l3 2" stroke="#0E23E2" strokeWidth="1.4" strokeLinecap="round" /></svg>
        </div>
        <div aria-hidden="true" className="landing-flota-2 absolute -right-1 bottom-10 hidden h-12 w-12 place-items-center rounded-full border border-[#D8DEFA] bg-white/85 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm sm:grid">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M3 12l7-8 7 8v5H3v-5z" stroke="#0E23E2" strokeWidth="1.4" strokeLinejoin="round" /></svg>
        </div>
        <motion.div
          animate={reduce ? undefined : { rotateY: [-5, 5, -5] }}
          transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
          className="w-full max-w-[290px] sm:max-w-[320px]"
        >
          <Telefono pantalla={activa} />
        </motion.div>
      </div>
    </div>
  );
}

/** Marquesina infinita reutilizable. */
function Marquesina({
  items,
  className,
  duracion = 38,
  logos = false,
}: {
  items: { texto?: string; src?: string; alt?: string }[];
  className: string;
  duracion?: number;
  logos?: boolean;
}) {
  return (
    <div className={`landing-marquesina relative overflow-hidden ${className}`}>
      <div className="landing-marquesina-track flex w-max items-center" style={{ animationDuration: `${duracion}s` }}>
        {[0, 1].map((copia) => (
          <div key={copia} className="flex items-center" aria-hidden={copia === 1}>
            {items.map((it, i) => (
              <span key={`${copia}-${i}`} className="flex items-center whitespace-nowrap">
                {logos ? (
                  <img
                    src={it.src}
                    alt={it.alt ?? ''}
                    loading="lazy"
                    className="mx-7 h-8 w-auto max-w-[120px] object-contain opacity-80 transition-opacity duration-300 hover:opacity-100"
                  />
                ) : (
                  <span className="px-6 font-display text-[clamp(1rem,1.9vw,1.5rem)] font-medium tracking-[-0.02em] text-white">
                    {it.texto}
                  </span>
                )}
                <span className={`h-1.5 w-1.5 flex-none rounded-full ${logos ? 'bg-[#D6DAE6]' : 'bg-[rgba(255,255,255,0.55)]'}`} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function GlifoFlujo({ tipo }: { tipo: string }) {
  const c = 'h-6 w-6';
  if (tipo === 'cotiza')
    return (
      <svg className={c} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 6h16M4 12h10M4 18h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="18" cy="17" r="3.2" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    );
  if (tipo === 'tramite')
    return (
      <svg className={c} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="3" width="16" height="18" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  if (tipo === 'colabora')
    return (
      <svg className={c} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 5h13a2 2 0 012 2v7a2 2 0 01-2 2H9l-5 4V7a2 2 0 012-2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M8 10h7M8 13h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg className={c} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 7.5v9M9.5 9.8h4.2M9.5 14.2h4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function FlujoIlustracion() {
  const reduce = useReducedMotion();
  const [paso, setPaso] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => setPaso((p) => (p + 1) % (FLUJO.length + 1)), 1300);
    return () => clearInterval(id);
  }, [reduce]);

  const alcanzados = reduce ? FLUJO.length : paso;

  return (
    <div className="relative">
      <svg
        className="pointer-events-none absolute left-0 right-0 top-[26px] hidden h-2 w-full md:block"
        viewBox="0 0 1000 8"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M24 4H976" stroke="#C9D2FF" strokeWidth="2" strokeDasharray="6 6" />
        <motion.path
          d="M24 4H976"
          stroke="#0E23E2"
          strokeWidth="2"
          strokeLinecap="round"
          initial={false}
          animate={{ pathLength: alcanzados / FLUJO.length }}
          transition={{ duration: 1, ease: EASE }}
        />
      </svg>

      <ol className="relative grid gap-6 md:grid-cols-4 md:gap-5">
        {FLUJO.map((f, i) => (
          <li key={f.t} className="flex gap-4 md:block">
            <span
              className={`relative z-10 grid h-[54px] w-[54px] flex-none place-items-center rounded-full border transition-[background-color,border-color,color,box-shadow] duration-500 ${
                alcanzados > i
                  ? 'border-[#0E23E2] bg-[#0E23E2] text-white shadow-[0_10px_28px_-12px_rgba(14,35,226,0.85)]'
                  : 'border-[#D6DAE6] bg-white text-[#6C7280]'
              }`}
            >
              <GlifoFlujo tipo={f.icono} />
            </span>
            <div className="md:mt-5">
              <p className="text-[15.5px] font-medium tracking-[-0.012em] text-[#0B0F1A]">{f.t}</p>
              <p className="mt-1 text-[14.5px] text-[#4A5060]">{f.d}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ── Contenido ────────────────────────────────────────────────────────────── */

export function MoviOfficialLogo({ className = 'h-10 w-auto', fondoOscuro = false }: { className?: string; fondoOscuro?: boolean }) {
  return <img src={fondoOscuro ? '/movirecurso_2.png' : '/movirecurso_1.png'} alt="movi.digital" className={`${className} object-contain`} />;
}

export function GrupoJiroLogo({ className = 'h-8 w-auto' }: { className?: string }) {
  return <img src="/logojiro.png" alt="JIRO y Asociados" className={`${className} object-contain`} />;
}

const ENLACES_PIE: [string, string][] = [
  ['Ingresar al portal', '/login'],
  ['Seguwallet', 'https://seguwallet.mx'],
  ['Seguros Education', 'https://seguros.education'],
  ['Grupo JIRO', 'https://www.grupojiro.com'],
];

export default function MoviProductLanding() {
  const reduce = useReducedMotion();
  useRevelar();
  useFocoCursor();
  useEntornoLanding();

  const [pantallaCarrusel, setPantallaCarrusel] = useState(0);
  const [moduloActivo, setModuloActivo] = useState(0);

  const { scrollYProgress } = useScroll();
  const progreso = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.3 });

  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceHero } = useScroll({ target: heroRef, offset: ['start end', 'end start'] });
  const tiltX = useTransform(avanceHero, [0, 0.5, 1], [7, 0, -5]);
  const tiltY = useTransform(avanceHero, [0, 0.5, 1], [11, 0, -8]);
  const escala = useTransform(avanceHero, [0, 0.5, 1], [0.97, 1, 0.99]);

  const modulo = MODULOS[moduloActivo];

  return (
    <>
      <Helmet>
        <title>MOVI Digital · Tu oficina virtual de seguros | Grupo JIRO</title>
        <meta
          name="description"
          content="MOVI Digital es la oficina virtual de los agentes y colaboradores de la red Grupo JIRO: trámites con seguimiento, comisiones, cotizador y CRM en un solo lugar."
        />
        <link rel="canonical" href="https://movi.digital/" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="MOVI Digital · Tu oficina virtual de seguros" />
        <meta property="og:description" content="Trámites, comisiones, producción, CRM y cotizaciones de tu oficina de seguros, en tu celular." />
        <meta property="og:url" content="https://movi.digital/" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="MOVI Digital · Tu oficina virtual de seguros" />
        <meta name="twitter:description" content="La oficina virtual de los agentes y colaboradores de la red Grupo JIRO." />
      </Helmet>

      <style>{`
        .landing-anim .landing-reveal{opacity:0;transform:translateY(18px);transition:opacity .6s cubic-bezier(.2,.7,.3,1),transform .6s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-reveal.is-in{opacity:1;transform:none}
        .landing-anim .landing-linea-int{transform:translateY(108%);transition:transform .8s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-linea.is-in .landing-linea-int{transform:none}
        .landing-marquesina-track{animation:landing-marquesina 38s linear infinite}
        .landing-marquesina:hover .landing-marquesina-track{animation-play-state:paused}
        @keyframes landing-marquesina{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .landing-aurora{animation:landing-aurora 30s ease-in-out infinite}
        .landing-aurora-2{animation:landing-aurora 40s ease-in-out infinite reverse}
        @keyframes landing-aurora{0%,100%{transform:translate3d(-4%,0,0) scale(1)}50%{transform:translate3d(6%,-4%,0) scale(1.16)}}
        .landing-reticula{animation:landing-reticula 46s linear infinite}
        @keyframes landing-reticula{from{background-position:0 0}to{background-position:56px 56px}}
        .landing-latido{animation:landing-latido 2.6s ease-in-out infinite}
        @keyframes landing-latido{0%,100%{opacity:.4;transform:scale(1)}50%{opacity:1;transform:scale(1.4)}}
        .landing-flota{animation:landing-flota 7s ease-in-out infinite}
        @keyframes landing-flota{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
        .landing-flota-2{animation:landing-flota 9s ease-in-out infinite reverse}
        .landing-brillo{animation:landing-brillo 6.5s ease-in-out infinite}
        @keyframes landing-brillo{0%,62%{transform:translateX(0);opacity:0}68%{opacity:.9}100%{transform:translateX(520%);opacity:0}}
        .landing-foco{background:radial-gradient(520px circle at var(--foco-x,50%) var(--foco-y,30%),rgba(14,35,226,0.09),transparent 62%)}
        @media (prefers-reduced-motion:reduce){
          .landing-marquesina-track,.landing-aurora,.landing-aurora-2,.landing-reticula,.landing-latido,.landing-flota,.landing-flota-2,.landing-brillo{animation:none}
          .landing-foco{display:none}
        }
      `}</style>

      <div className="movi-landing min-h-screen overflow-x-hidden bg-[#F7F7F5] font-sans text-[#0B0F1A] antialiased">
        <motion.div
          aria-hidden="true"
          className="fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-[#0E23E2]"
          style={reduce ? undefined : { scaleX: progreso }}
        />
        <div aria-hidden="true" className="landing-foco pointer-events-none fixed inset-0 z-0" />

        {/* ── Barra superior ─────────────────────────────────────────────── */}
        <header className="sticky top-0 z-40 border-b border-[#E6E6E1] bg-[rgba(247,247,245,0.82)] backdrop-blur-xl">
          <div className={`${WRAP} flex h-[76px] items-center gap-6 lg:gap-10`}>
            <a href="#inicio" className={`flex items-center gap-3.5 ${FOCUS}`} aria-label="MOVI Digital, inicio">
              <MoviOfficialLogo className="h-[28px] w-auto" />
              <span className="h-4 w-px bg-[#E1E1DB]" aria-hidden="true" />
              <GrupoJiroLogo className="h-[26px] w-auto" />
            </a>
            <nav className="ml-auto hidden items-center gap-[30px] lg:flex" aria-label="Secciones">
              {NAV.map((n) => (
                <a key={n.href} href={n.href} className={NAV_LINK}>
                  {n.label}
                </a>
              ))}
            </nav>
            <a href="/login" className={`ml-auto hidden lg:inline-flex ${PILL} px-[18px] py-3`}>
              Ingresar
            </a>
            <details className="group relative ml-auto lg:hidden">
              <summary
                className={`flex cursor-pointer list-none items-center gap-2 rounded-full border border-[#E0E0DA] bg-white px-[18px] py-3 text-[14.5px] font-medium [&::-webkit-details-marker]:hidden ${FOCUS}`}
              >
                Menú
                <span className="relative inline-block h-2 w-3.5" aria-hidden="true">
                  <span className="absolute left-0 top-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:translate-y-[3.2px] group-open:rotate-45" />
                  <span className="absolute bottom-0 left-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:-translate-y-[3.2px] group-open:-rotate-45" />
                </span>
              </summary>
              <nav className="absolute left-0 right-0 top-full grid border-t border-[#E6E6E1] bg-[#F7F7F5] px-[clamp(20px,5vw,64px)] pb-[18px] pt-2" aria-label="Secciones">
                {NAV.map((n) => (
                  <a key={n.href} href={n.href} className={`border-b border-[#EEEEE9] py-3.5 text-[16px] font-medium ${FOCUS}`}>
                    {n.label}
                  </a>
                ))}
                <a href="/login" className={`py-3.5 text-[16px] font-medium text-[#0E23E2] ${FOCUS}`}>
                  Ingresar al portal
                </a>
              </nav>
            </details>
          </div>
        </header>

        <main className="relative z-10">
          {/* ── Hero: teléfono real + datos reales de la app ─────────────── */}
          <section id="inicio" className="relative overflow-hidden pb-[clamp(56px,7vw,96px)] pt-[clamp(44px,6vw,92px)]">
            <div aria-hidden="true" className="landing-reticula pointer-events-none absolute -inset-24 opacity-80" style={RETICULA} />
            <div aria-hidden="true" className="landing-aurora pointer-events-none absolute -left-40 top-[-16rem] h-[42rem] w-[42rem] rounded-full blur-[120px]" style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.16), transparent 70%)' }} />
            <div aria-hidden="true" className="landing-aurora-2 pointer-events-none absolute -right-32 top-40 h-[34rem] w-[34rem] rounded-full blur-[130px]" style={{ background: 'radial-gradient(closest-side, rgba(123,144,255,0.22), transparent 70%)' }} />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-multiply" style={{ ...GRANO, opacity: 0.28 }} />

            <div className={`${WRAP} relative grid items-center gap-[clamp(36px,5vw,84px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)]`}>
              <div>
                <Reveal>
                  <span className="inline-flex items-center gap-2.5 rounded-full border border-[#D8DEFA] bg-white px-3.5 py-2 text-[13px] font-medium text-[#2A3AA8] shadow-[0_1px_2px_rgba(11,15,26,0.04)]">
                    <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#0E23E2]" aria-hidden="true" />
                    Oficina virtual de la red Grupo JIRO
                  </span>
                </Reveal>

                <h1 className="mt-7 font-display text-[clamp(2.6rem,6.3vw,5rem)] font-medium leading-[0.98] tracking-[-0.045em] text-[#0B0F1A]">
                  <Linea>Toda tu operación</Linea>
                  <Linea delay={0.08}>de seguros,</Linea>
                  <Linea delay={0.16}>en un solo lugar.</Linea>
                </h1>

                <Reveal delay={0.2}>
                  <p className={`mt-[26px] ${LEAD}`}>
                    Trámites, comisiones, producción, CRM y cotizaciones de tu oficina de seguros, ahora en tu celular y
                    con avisos al instante.
                  </p>
                </Reveal>

                <Reveal delay={0.26}>
                  <div className="mt-[38px] flex flex-wrap items-center gap-x-6 gap-y-4">
                    <Magnetico href="/login" className={PILL}>
                      Ingresar a mi oficina <Flecha />
                    </Magnetico>
                    <Magnetico href="#oficina" className={PILL_FANTASMA}>
                      Ver la app por dentro
                    </Magnetico>
                  </div>
                </Reveal>

                <Reveal delay={0.32}>
                  <dl className="mt-10 grid gap-6 border-t border-[#E6E6E1] pt-6 sm:grid-cols-3">
                    <div>
                      <dt className="text-[12.5px] text-[#6C7280]">Mi producción</dt>
                      <dd className="mt-1 font-display text-[1.25rem] font-medium tabular-nums text-[#0B0F1A]">$1,284,500</dd>
                    </div>
                    <div>
                      <dt className="text-[12.5px] text-[#6C7280]">Meta anual</dt>
                      <dd className="mt-1 font-display text-[1.25rem] font-medium tabular-nums text-[#0B0F1A]">78%</dd>
                    </div>
                    <div>
                      <dt className="text-[12.5px] text-[#6C7280]">Trámites activos</dt>
                      <dd className="mt-1 font-display text-[1.25rem] font-medium tabular-nums text-[#0B0F1A]">12</dd>
                    </div>
                  </dl>
                </Reveal>
                <Reveal delay={0.36}>
                  <p className="mt-3 text-[12.5px] text-[#6C7280]">Datos tal como se ven en la app (cuenta de ejemplo).</p>
                </Reveal>
              </div>

              <div ref={heroRef} className="relative [perspective:1500px]">
                <Reveal delay={0.1}>
                  <motion.div style={reduce ? undefined : { rotateX: tiltX, rotateY: tiltY, scale: escala, transformStyle: 'preserve-3d' }} className="mx-auto w-full max-w-[300px]">
                    <Telefono pantalla={0} />
                  </motion.div>
                </Reveal>
                <div aria-hidden="true" className="landing-flota absolute -left-1 top-10 hidden h-14 w-14 place-items-center rounded-2xl border border-[#D8DEFA] bg-white/85 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm sm:grid">
                  <svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M4 7h14M4 11h9M4 15h6" stroke="#0E23E2" strokeWidth="1.4" strokeLinecap="round" /><circle cx="16.5" cy="16" r="3" stroke="#0E23E2" strokeWidth="1.4" /></svg>
                </div>
                <div aria-hidden="true" className="landing-flota-2 absolute -right-2 bottom-14 hidden h-12 w-12 place-items-center rounded-full border border-[#D8DEFA] bg-white/85 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm sm:grid">
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.4" stroke="#0E23E2" strokeWidth="1.4" /><path d="M10 5.8v4.4l3 2" stroke="#0E23E2" strokeWidth="1.4" strokeLinecap="round" /></svg>
                </div>
              </div>
            </div>
          </section>

          {/* ── Marquesina de módulos (banda azul) ───────────────────────── */}
          <Marquesina
            className="border-y border-[#E1E1DB] bg-[#0E23E2] py-5"
            items={[
              'Trámites con seguimiento',
              'Comisiones por aseguradora',
              'Multicotizador',
              'CRM y cartera',
              'Producción y metas',
              'Aula Virtual',
              'MOVI Store',
              'Asistente Chava',
            ].map((t) => ({ texto: t }))}
          />

          {/* ── Pilares reales (ficha de tienda) ─────────────────────────── */}
          <div className="py-[clamp(56px,7vw,88px)]">
            <div className={`${WRAP} grid gap-x-[clamp(20px,4vw,56px)] gap-y-9 sm:grid-cols-2 lg:grid-cols-4`}>
              {PILARES.map((c, i) => (
                <Reveal key={c.t} delay={i * 0.06}>
                  <div className="border-t border-[#E1E1DB] pt-6 transition-colors duration-300 hover:border-[#0E23E2]">
                    <p className="text-[14.5px] font-medium tracking-[-0.01em] text-[#0B0F1A]">{c.t}</p>
                    <p className="mt-2 text-[15px] text-[#4A5060]">{c.d}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          {/* ── La app por dentro: capturas REALES de tienda ─────────────── */}
          <section id="oficina" className="border-y border-[#E1E1DB] bg-[#EDF0FF]">
            <div className={`${WRAP} ${SECCION}`}>
              <div className="mb-[clamp(36px,5vw,60px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <h2 className={H2}>
                    <Linea>Así se ve tu oficina</Linea>
                    <Linea delay={0.08}>en el celular</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    Pantallas de la app publicada en App Store y Google Play. Pasa el cursor sobre el carrusel para
                    detenerlo, o toca los puntos para moverte entre pantallas.
                  </p>
                </Reveal>
              </div>
              <Reveal delay={0.1}>
                <Carrusel activa={pantallaCarrusel} setActiva={setPantallaCarrusel} />
              </Reveal>
            </div>
          </section>

          {/* ── Módulos: al pasar el cursor cambia la pantalla real ──────── */}
          <section id="modulos" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(36px,5vw,60px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>01</p>
                  <h2 className={H2}>
                    <Linea>Lo que resuelves</Linea>
                    <Linea delay={0.08}>todos los días</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    Cada módulo con su pantalla de verdad. Pasa el cursor —o toca— para ver la que corresponde.
                  </p>
                </Reveal>
              </div>

              <div className="grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-start">
                <div className="border-t border-[#E1E1DB]">
                  {MODULOS.map((m, i) => (
                    <Reveal key={m.t} delay={i * 0.04}>
                      <button
                        type="button"
                        onMouseEnter={() => setModuloActivo(i)}
                        onFocus={() => setModuloActivo(i)}
                        onClick={() => setModuloActivo(i)}
                        aria-pressed={moduloActivo === i}
                        className={`grid w-full grid-cols-[44px_minmax(0,1fr)] items-baseline gap-x-4 border-b border-[#E8E8E3] py-[22px] text-left transition-colors duration-300 lg:grid-cols-[56px_minmax(0,1fr)] lg:gap-x-6 ${
                          moduloActivo === i ? 'bg-[#EDF0FF]' : 'hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <span className={`font-display text-[clamp(1.2rem,2vw,1.6rem)] tabular-nums leading-none transition-colors duration-300 ${moduloActivo === i ? 'text-[#0E23E2]' : 'text-[#C9C9C1]'}`}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="block">
                          <span className={`block text-[clamp(1.05rem,1.5vw,1.25rem)] font-medium tracking-[-0.02em] transition-colors duration-300 ${moduloActivo === i ? 'text-[#0E23E2]' : 'text-[#0B0F1A]'}`}>
                            {m.t}
                          </span>
                          <span className="mt-1 block max-w-[52ch] text-[15px] text-[#4A5060]">{m.d}</span>
                        </span>
                      </button>
                    </Reveal>
                  ))}
                </div>

                <div className="lg:sticky lg:top-[104px]">
                  <Reveal delay={0.1}>
                    <div className="relative flex justify-center [perspective:1500px]">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={modulo.pantalla}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.38, ease: EASE }}
                          className="w-full max-w-[286px]"
                        >
                          <Telefono pantalla={modulo.pantalla} />
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </Reveal>
                  <Reveal delay={0.16}>
                    <p className="mt-5 text-center text-[13px] text-[#6C7280]">
                      En la app: <span className="tabular-nums">{modulo.dato}</span>
                    </p>
                  </Reveal>
                </div>
              </div>
            </div>
          </section>

          {/* ── Cómo funciona (flujo real) ───────────────────────────────── */}
          <section className="border-y border-[#E1E1DB] bg-[#EDF0FF]">
            <div className={`${WRAP} ${SECCION}`}>
              <div className="mb-[clamp(36px,5vw,60px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <h2 className={H2}>
                    <Linea>De la cotización</Linea>
                    <Linea delay={0.08}>a tu comisión</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    El comparativo sale del multicotizador, entra como trámite y se sigue ahí mismo: estatus, responsable
                    y fecha promesa. Al cerrarse, la comisión aparece en tu estado de cuenta.
                  </p>
                </Reveal>
              </div>
              <Reveal delay={0.1}>
                <FlujoIlustracion />
              </Reveal>
            </div>
          </section>

          {/* ── Multicotizador: logos reales de aseguradoras ─────────────── */}
          <section id="cotizador" className={SECCION}>
            <div className={WRAP}>
              <div className="grid items-center gap-[clamp(32px,5vw,72px)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)]">
                <div>
                  <Reveal>
                    <p className={`mb-[18px] ${IDX}`}>02</p>
                    <h2 className={H2}>
                      <Linea>Compara aseguradoras</Linea>
                      <Linea delay={0.08}>para el mismo riesgo</Linea>
                    </h2>
                  </Reveal>
                  <Reveal delay={0.08}>
                    <p className="mt-6 max-w-[54ch] text-[15.5px] text-[#4A5060]">
                      El multicotizador arma el comparativo en minutos: coberturas, planes y precios lado a lado. Envías
                      el comparativo a tu cliente por WhatsApp y sigues el trámite desde la app.
                    </p>
                  </Reveal>
                  <Reveal delay={0.14}>
                    <ul className="mt-8 grid gap-3">
                      {[
                        ['Auto', 'Comparativa de coberturas y precios'],
                        ['Gastos médicos', 'Planes familiares y por asegurado'],
                        ['Vida, hogar y más', 'Según los ramos de tu oficina'],
                      ].map(([t, d]) => (
                        <li key={t} className="flex items-baseline gap-3 border-t border-[#E8E8E3] pt-3 text-[15px]">
                          <span className="font-medium text-[#0B0F1A]">{t}</span>
                          <span className="text-[#4A5060]">{d}</span>
                        </li>
                      ))}
                    </ul>
                  </Reveal>
                </div>
                <Reveal delay={0.1}>
                  <div className="flex justify-center [perspective:1500px]">
                    <motion.div
                      animate={reduce ? undefined : { rotateY: [5, -5, 5] }}
                      transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
                      className="w-full max-w-[290px]"
                    >
                      <Telefono pantalla={4} />
                    </motion.div>
                  </div>
                </Reveal>
              </div>
            </div>

            <div className="mt-[clamp(48px,7vw,88px)]">
              <p className={`${WRAP} mb-6 text-[13.5px] text-[#6C7280]`}>
                Algunas de las aseguradoras que el cotizador compara para la red:
              </p>
              <Marquesina
                className="border-y border-[#E1E1DB] bg-white py-6"
                duracion={46}
                logos
                items={ASEGURADORAS}
              />
            </div>
          </section>

          {/* ── Comisiones: la captura real + sus importes ───────────────── */}
          <section className="border-y border-[#E1E1DB] bg-white">
            <div className={`${WRAP} ${SECCION}`}>
              <div className="grid items-center gap-[clamp(32px,5vw,72px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
                <div>
                  <Reveal>
                    <p className={`mb-[18px] ${IDX}`}>03</p>
                    <h2 className={H2}>
                      <Linea>Tus comisiones</Linea>
                      <Linea delay={0.08}>claras y a tiempo</Linea>
                    </h2>
                  </Reveal>
                  <Reveal delay={0.08}>
                    <p className="mt-6 max-w-[54ch] text-[15.5px] text-[#4A5060]">
                      El detalle llega por aseguradora y por póliza, con el total a pagar y la fecha del depósito, y tu
                      estado de cuenta en PDF. Estos importes son los que muestra la app con su cuenta de ejemplo:
                    </p>
                  </Reveal>
                  <Reveal delay={0.12}>
                    <div className="mt-8">
                      {COMISIONES.map(([nombre, monto, color], i) => (
                        <div key={nombre} className="border-t border-[#EEEEE9] py-3.5 first:border-t-0 first:pt-0">
                          <div className="flex items-baseline justify-between gap-3 text-[15px]">
                            <span className="text-[#0B0F1A]">{nombre}</span>
                            <span className="tabular-nums text-[#4A5060]">${monto.toLocaleString('es-MX')}</span>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F1F1EC]">
                            <motion.span
                              className="block h-full rounded-full"
                              style={{ background: color }}
                              initial={false}
                              animate={{ width: `${(monto / 19840) * 100}%` }}
                              transition={{ duration: 0.9, delay: i * 0.08, ease: EASE }}
                            />
                          </div>
                        </div>
                      ))}
                      <p className="mt-4 text-[13.5px] text-[#6C7280]">
                        Total de noviembre: <b className="font-medium tabular-nums text-[#0B0F1A]">$48,230.50</b> ·
                        depósito programado el 15 de noviembre.
                      </p>
                    </div>
                  </Reveal>
                </div>

                <Reveal delay={0.1}>
                  <figure className="mx-auto max-w-[860px] overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white shadow-[0_1px_2px_rgba(11,15,26,0.04),0_34px_70px_-40px_rgba(11,15,26,0.45)]">
                    <img
                      src="/capturas/movi/comisiones.webp"
                      alt="Pantalla de comisiones de MOVI Digital: total a pagar y detalle por aseguradora"
                      width={810}
                      height={1352}
                      className="mx-auto block h-auto w-full max-w-[300px]"
                      loading="lazy"
                      decoding="async"
                    />
                  </figure>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── Mi página web (real: /mercadotecnia/mi-pagina-web) ───────── */}
          <section id="pagina-web" className={SECCION}>
            <div className={`${WRAP} grid items-center gap-[clamp(32px,5vw,72px)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)]`}>
              <div>
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>04</p>
                  <h2 className={H2}>
                    <Linea>Tu página</Linea>
                    <Linea delay={0.08}>de asesor</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className="mt-6 max-w-[54ch] text-[15.5px] text-[#4A5060]">
                    Desde «Mi Marca» y «Mi Página Web», dentro de tu oficina virtual, eliges tu dirección y tus ramos.
                    Tu página pública queda con cotizador y contacto por WhatsApp incluidos.
                  </p>
                </Reveal>
                <Reveal delay={0.14}>
                  <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                    <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL}>
                      Ver una página en vivo <FlechaSalida />
                    </Magnetico>
                    <a href="/login" className={QUILL}>
                      Configurar la mía <FlechaSalida />
                    </a>
                  </div>
                </Reveal>
              </div>

              <Reveal delay={0.1}>
                <figure className="overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white shadow-[0_1px_2px_rgba(11,15,26,0.04),0_34px_70px_-40px_rgba(11,15,26,0.45)]">
                  <div className="flex items-center gap-[9px] border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                    agentedeseguros.website/ejemplo
                  </div>
                  <img
                    src="/capturas/pagina-asesor.webp"
                    alt="Página pública de un asesor de seguros de Grupo JIRO"
                    width={1280}
                    height={900}
                    className="block h-auto w-full"
                    loading="lazy"
                    decoding="async"
                  />
                </figure>
              </Reveal>
            </div>
          </section>

          {/* ── Ecosistema real ──────────────────────────────────────────── */}
          <section id="ecosistema" className="border-y border-[#E1E1DB] bg-[#EDF0FF]">
            <div className={`${WRAP} ${SECCION}`}>
              <div className="mb-[clamp(32px,4vw,52px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <h2 className={H2}>
                    <Linea>Y además,</Linea>
                    <Linea delay={0.08}>tu ecosistema</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    Lo que tu cuenta habilita según tu rol: la ficha de tienda lo resume como Aula Virtual, comunicados,
                    MOVI Store y el asistente Chava.
                  </p>
                </Reveal>
              </div>
              <Reveal delay={0.1}>
                <ul className="grid gap-x-[clamp(20px,4vw,56px)] gap-y-0 sm:grid-cols-2 lg:grid-cols-2">
                  {ECOSISTEMA.map((e) => (
                    <li
                      key={e}
                      className="group/eco flex items-center gap-3 border-t border-[#D8DEFA] py-4 text-[15.5px] text-[#0B0F1A] transition-colors duration-300 hover:text-[#0E23E2]"
                    >
                      <span className="h-1.5 w-1.5 flex-none rounded-full bg-[#0E23E2] transition-transform duration-300 group-hover/eco:scale-150" aria-hidden="true" />
                      {e}
                    </li>
                  ))}
                </ul>
              </Reveal>
            </div>
          </section>

          {/* ── Herramientas: Seguwallet y Seguros Education (sitios reales) ── */}
          <section id="herramientas" className={SECCION}>
            <div className={WRAP}>
              <div className="grid gap-[clamp(28px,4vw,56px)] lg:grid-cols-2">
                <Reveal>
                  <div className="flex h-full flex-col gap-7 rounded-[24px] border border-[#E6E6E1] bg-white p-[clamp(22px,3vw,32px)]">
                    <img src={LOGO_SEGUWALLET} alt="Seguwallet" className="h-[50px] w-auto object-contain" />
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>Seguwallet: la cartera digital de tus clientes</h3>
                      <p className="mt-3 text-[15px] text-[#4A5060]">
                        Todas sus pólizas en un solo lugar: vigencias, documentos y reporte de siniestros. Entran sin
                        contraseñas, con OTP por WhatsApp y correo.
                      </p>
                    </div>
                    <figure className="overflow-hidden rounded-[16px] border border-[#E6E6E1]">
                      <img src="/capturas/seguwallet-sitio.webp" alt="Sitio de Seguwallet" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                    </figure>
                    <div className="mt-auto">
                      <Magnetico href="https://seguwallet.mx" externo className={PILL_FANTASMA}>
                        Conocer Seguwallet <FlechaSalida />
                      </Magnetico>
                    </div>
                  </div>
                </Reveal>

                <Reveal delay={0.08}>
                  <div className="flex h-full flex-col gap-7 rounded-[24px] border border-[#D8DEFA] bg-[#EDF0FF] p-[clamp(22px,3vw,32px)]">
                    <img src={LOGO_EDUCATION} alt="Seguros Education" className="h-[48px] w-auto object-contain" />
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>Seguros Education: capacitación continua</h3>
                      <p className="mt-3 text-[15px] text-[#4A5060]">
                        Cursos On Demand, Aula Virtual y el curso de Cédula A, con capacitación presencial y beneficios
                        académicos para agentes de seguros.
                      </p>
                    </div>
                    <figure className="overflow-hidden rounded-[16px] border border-[#D8DEFA]">
                      <img src="/capturas/education-sitio.webp" alt="Sitio de Seguros Education" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                    </figure>
                    <div className="mt-auto">
                      <Magnetico href="https://seguros.education" externo className={PILL}>
                        Ir a Seguros Education <FlechaSalida />
                      </Magnetico>
                    </div>
                  </div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── Preguntas ────────────────────────────────────────────────── */}
          <section id="faq" className={`${SECCION} border-t border-[#E1E1DB]`}>
            <div className={WRAP}>
              <div className="mb-[clamp(36px,5vw,60px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>05</p>
                  <h2 className={H2}>
                    <Linea>Lo que preguntan</Linea>
                    <Linea delay={0.08}>antes de entrar</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>Si falta algo, la Mesa de Operaciones de Grupo JIRO lo resuelve por los canales oficiales.</p>
                </Reveal>
              </div>

              <div className="border-t border-[#E1E1DB]">
                {PREGUNTAS.map((p, i) => (
                  <Reveal key={p.q}>
                    <details className="group border-b border-[#E8E8E3] transition-colors duration-300 hover:bg-[#FAFAF8]" open={i === 0}>
                      <summary
                        className={`flex cursor-pointer list-none items-start gap-6 py-[26px] text-[clamp(1.05rem,1.6vw,1.25rem)] font-medium tracking-[-0.02em] text-[#0B0F1A] [&::-webkit-details-marker]:hidden ${FOCUS}`}
                      >
                        {p.q}
                        <span className="relative ml-auto h-6 w-6 flex-none text-[#C9C9C1] transition-colors group-open:text-[#0E23E2]">
                          <span className="absolute left-0 top-[11px] h-[1.5px] w-6 bg-current" aria-hidden="true" />
                          <span className="absolute left-[11px] top-0 h-6 w-[1.5px] bg-current transition-transform duration-200 group-open:scale-y-0" aria-hidden="true" />
                        </span>
                      </summary>
                      <div className="max-w-[68ch] pb-7 text-[#4A5060]">
                        {p.a}
                        {p.conEnlace ? (
                          <>
                            {' '}
                            <a href="/login" className={`text-[#0E23E2] underline decoration-[rgba(14,35,226,0.35)] underline-offset-2 ${FOCUS}`}>
                              movi.digital/login
                            </a>{' '}
                            con tu correo y contraseña.
                          </>
                        ) : null}
                      </div>
                    </details>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* ── Cierre ───────────────────────────────────────────────────── */}
          <section className="relative overflow-hidden bg-[#070C1C]">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-40" style={RETICULA} />
            <div aria-hidden="true" className="landing-aurora pointer-events-none absolute left-1/2 top-1/2 h-[38rem] w-[38rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]" style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.55), transparent 70%)' }} />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-screen" style={{ ...GRANO, opacity: 0.14 }} />
            <div className={`${WRAP} relative grid items-end gap-[clamp(28px,5vw,72px)] py-[clamp(88px,11vw,150px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
              <Reveal>
                <MoviOfficialLogo className="mb-[34px] h-[36px] w-auto" fondoOscuro />
                <h2 className="max-w-[24ch] font-display text-[clamp(1.9rem,4vw,3.4rem)] font-medium leading-[1.03] tracking-[-0.035em] text-white">
                  <Linea>Tu oficina de seguros,</Linea>
                  <Linea delay={0.08}>en el bolsillo</Linea>
                </h2>
                <p className="mt-[22px] max-w-[56ch] text-[rgba(244,246,255,0.66)]">
                  Entra con la cuenta que te asignó Grupo JIRO o tu oficina.
                </p>
              </Reveal>
              <Reveal delay={0.1}>
                <Magnetico href="/login" className={`${PILL} bg-white px-7 py-[17px] text-[#070C1C] hover:bg-white/90`}>
                  Ingresar <Flecha />
                </Magnetico>
              </Reveal>
            </div>
          </section>
        </main>

        {/* ── Pie ───────────────────────────────────────────────────────── */}
        <footer className="border-t border-[#E1E1DB] bg-[#F7F7F5] pb-10 pt-[clamp(52px,7vw,84px)]">
          <div className={WRAP}>
            <div className="grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <div className="flex items-center gap-3.5">
                  <MoviOfficialLogo className="h-[24px] w-auto" />
                  <span className="h-4 w-px bg-[#E1E1DB]" aria-hidden="true" />
                  <a href="https://www.grupojiro.com" target="_blank" rel="noopener noreferrer" className={FOCUS}>
                    <GrupoJiroLogo className="h-[26px] w-auto" />
                  </a>
                </div>
                <p className="mt-[18px] max-w-[46ch] text-[15px] text-[#4A5060]">
                  <strong className="font-medium text-[#0B0F1A]">MOVI Digital</strong> es la oficina virtual de los
                  agentes y colaboradores de la red <strong className="font-medium text-[#0B0F1A]">Grupo JIRO</strong>.
                </p>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium text-[#0B0F1A]">Módulos</h4>
                <ul className="grid gap-[11px]">
                  {([['Trámites', '#modulos'], ['Comisiones', '#modulos'], ['Cotizador', '#cotizador'], ['Tu producción', '#modulos']] as [string, string][]).map(([t, h]) => (
                    <li key={t}>
                      <a href={h} className={`text-[15px] text-[#4A5060] transition-colors duration-200 hover:text-[#0E23E2] ${FOCUS}`}>
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium text-[#0B0F1A]">Ecosistema</h4>
                <ul className="grid gap-[11px]">
                  {ENLACES_PIE.map(([t, h]) => (
                    <li key={t}>
                      <a
                        href={h}
                        {...(h.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        className={`text-[15px] text-[#4A5060] transition-colors duration-200 hover:text-[#0E23E2] ${FOCUS}`}
                      >
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-[clamp(44px,6vw,68px)] flex flex-wrap justify-between gap-3 border-t border-[#E8E8E3] pt-[26px] text-[14px] text-[#6C7280]">
              <p className="m-0">© {ANIO} MOVI Digital · Grupo JIRO. Todos los derechos reservados.</p>
              <p className="m-0">
                Desarrollado por{' '}
                <a
                  href="https://mekate.mx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`font-medium text-[#4A5060] transition-colors duration-200 hover:text-[#0E23E2] ${FOCUS}`}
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
