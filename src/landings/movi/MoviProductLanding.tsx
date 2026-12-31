import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`
   ───────────────────────────────────────────────────────────────────────────
   CONTENIDO: tomado de `https://movi.digital/` en vivo. Los titulares, los
   módulos con sus descripciones, el FAQ con sus respuestas y el pie son los del
   sitio publicado — no se inventó ni se reescribió nada. Única corrección: los
   enlaces de acceso apuntan a `movi.digital/login`, que es el dominio canónico
   (app.movi.digital sólo hace 301).

   DISEÑO: sigue la línea del mockup aprobado —hero en degradado azul marino con
   ola de transición, titular con la última frase resaltada en una pastilla,
   rejilla de tarjetas redondeadas con tinte suave, banda azul para la página
   web, tarjetas de ecosistema en cian y lavanda, acordeón de preguntas y pie en
   azul marino—. El personaje NO se incluye; el resto de la línea de diseño sí.

   Lo que sí es real y se conserva: las capturas oficiales de la app
   (`public/capturas/movi/*.webp`), salidas de las imágenes que se publicaron en
   App Store y Google Play, y las capturas de los sitios reales de Seguwallet,
   Seguros Education y la página de ejemplo de un asesor.

   Los 11 módulos de la rejilla existen en el producto: cada uno tiene su ruta
   (/tramites, /contactos, /produccion, /comisiones, /comunicados, /chava,
   /mercadotecnia/publicidad, /mercadotecnia/mi-pagina-web, /store, /espacio-jiro).

   Tailwind: clases literales, nada armado por interpolación (el escáner lee el
   texto fuente y no lo generaría). El azul de marca va literal (#0E23E2); la
   clase `accent` de Tailwind resuelve a #164281 y no aplica aquí.

   Movimiento: transform/opacity; con `prefers-reduced-motion` se apagan ola,
   marquesinas, auroras, flotantes, barridos y foco. El contenido nunca depende de
   JS para verse: la clase `landing-anim` la pone JS al montar, con red de
   seguridad por tiempo.
   ═══════════════════════════════════════════════════════════════════════════ */

const ANIO = new Date().getFullYear();

const DEGRADADO_HERO = 'linear-gradient(158deg,#04103F 0%,#0A1E86 42%,#0E23E2 78%,#1B4BFF 100%)';
const DEGRADADO_BOTON = 'linear-gradient(100deg,#0E23E2 0%,#2F6BFF 55%,#35D6F0 100%)';

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#35D6F0]';

const PILL_GRADIENTE = `inline-flex items-center justify-center gap-2.5 rounded-full px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white shadow-[0_10px_30px_-10px_rgba(14,35,226,0.9)] transition-[filter,transform] duration-200 hover:brightness-110 active:scale-[0.97] ${FOCUS}`;

const PILL_BLANCO = `inline-flex items-center justify-center gap-2.5 rounded-full border border-white/35 bg-white/10 px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/60 hover:bg-white/20 ${FOCUS}`;

const PILL_AZUL = `inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white shadow-[0_10px_30px_-12px_rgba(14,35,226,0.9)] transition-colors duration-200 hover:bg-[#0A1AB8] active:scale-[0.97] ${FOCUS}`;

const NAV_LINK = `relative py-3 text-[14.5px] font-medium text-white/80 transition-colors duration-200 hover:text-white ${FOCUS}`;

const WRAP = 'mx-auto w-full max-w-[1200px] px-[clamp(20px,5vw,64px)]';
const SECCION = 'py-[clamp(64px,8vw,112px)]';
const H2 =
  'font-display text-[clamp(1.8rem,3.6vw,2.9rem)] font-medium leading-[1.06] tracking-[-0.03em] text-balance text-[#0B0F1A]';
const H3 = 'font-display font-medium tracking-[-0.022em] text-[#0B0F1A]';
const CUERPO = 'text-[15.5px] leading-[1.6] text-[#4A5060]';

const EASE: [number, number, number, number] = [0.2, 0.7, 0.3, 1];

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
    document.body.style.backgroundColor = '#FBFBFD';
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

/* ── Piezas de movimiento ─────────────────────────────────────────────────── */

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
  estilo,
}: {
  children: ReactNode;
  href: string;
  className: string;
  externo?: boolean;
  estilo?: CSSProperties;
}) {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  const y = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  const style: CSSProperties | undefined = reduce ? estilo : { ...estilo, x, y };
  return (
    <motion.a
      href={href}
      {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={className}
      style={style}
      onPointerMove={
        reduce
          ? undefined
          : (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              x.set(((e.clientX - (r.left + r.width / 2)) / r.width) * 12);
              y.set(((e.clientY - (r.top + r.height / 2)) / r.height) * 9);
            }
      }
      onPointerLeave={reduce ? undefined : () => { x.set(0); y.set(0); }}
    >
      {children}
    </motion.a>
  );
}

function Flecha() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2 7h9M7.5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function FlechaSalida() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 10L10 2M10 2H4M10 2v6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Iconos de los módulos: trazo sencillo, como la línea del mockup. */
function Icono({ tipo, className = 'h-6 w-6' }: { tipo: string; className?: string }) {
  const p = (d: string, extra?: string) => (
    <path d={d} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...(extra ? {} : {})} />
  );
  switch (tipo) {
    case 'tramites':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4.5" y="3.5" width="15" height="17" rx="3" stroke="currentColor" strokeWidth="1.6" />
          {p('M8 9h8')}
          {p('M8 13h5')}
          {p('M8 17h3')}
        </svg>
      );
    case 'whatsapp':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5a8.5 8.5 0 00-7.3 12.9L3.5 20.5l4.2-1.1A8.5 8.5 0 1012 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          {p('M9 9.4c0 3 2.4 5.4 5.4 5.4l.9-1.5-1.9-.9-.9.8c-.8-.4-1.5-1.1-1.9-1.9l.8-.9-.9-1.9-1.5.9z')}
        </svg>
      );
    case 'crm':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9" cy="8.5" r="3.2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16 7.2a2.8 2.8 0 010 5.4M17.5 14.4c1.6.6 2.8 2 3.2 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'produccion':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 20h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M7 20v-6M11.5 20V8M16 20v-9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'web':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3.5 9h17" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="6.4" cy="7" r="1" fill="currentColor" />
          <circle cx="9.4" cy="7" r="1" fill="currentColor" />
        </svg>
      );
    case 'comunicados':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 10.5l11-5v13l-11-5v-3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M15 8.5h3.5a2.5 2.5 0 010 5H15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M7 13.5V19" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'ia':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5l1.7 4.3 4.3 1.7-4.3 1.7L12 15.5l-1.7-4.3L6 9.5l4.3-1.7L12 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M18 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    case 'publicidad':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 9l12-4.5v15L4 15V9z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M7 15v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M18.5 10.5a3 3 0 010 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'tareas':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4.5" y="4.5" width="15" height="15" rx="4" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8.5 12.2l2.4 2.4 4.6-4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'espacio':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="3" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="16.5" cy="10.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3.5 19.5c.5-2.9 2.6-4.5 5.5-4.5 2.6 0 4.6 1.4 5.3 3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M17 15.4c1.7.4 2.9 1.6 3.4 3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3.5 5h2.2l2 10.5h10.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6.6 7.5h13.2l-1.4 6.2H7.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9.2" cy="19" r="1.4" fill="currentColor" />
          <circle cx="17" cy="19" r="1.4" fill="currentColor" />
        </svg>
      );
  }
}

/* ── Contenido (tomado del sitio en vivo) ─────────────────────────────────── */

const NAV = [
  { label: 'Inicio', href: '#inicio' },
  { label: 'Módulos', href: '#modulos' },
  { label: 'Beneficios', href: '#beneficios' },
  { label: 'Ecosistema', href: '#ecosistema' },
  { label: 'Ayuda', href: '#ayuda' },
];

const MODULOS: { t: string; d: string; icono: string; tinte: string }[] = [
  {
    t: 'Control de trámites',
    d: 'Monitorea cotizaciones, emisiones, cancelaciones y endosos con asignación directa al equipo de operaciones de Grupo JIRO.',
    icono: 'tramites',
    tinte: 'bg-[#EEF5FC]',
  },
  {
    t: 'Notificaciones por WhatsApp y correo',
    d: 'Avisos automáticos a tus clientes cuando su póliza o su recibo cambia de estado.',
    icono: 'whatsapp',
    tinte: 'bg-[#EAF7EF]',
  },
  {
    t: 'Mi CRM',
    d: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.',
    icono: 'crm',
    tinte: 'bg-[#ECF2FE]',
  },
  {
    t: 'Central de producción y comisiones',
    d: 'Consulta tus comisiones quincenales, recibos cobrados y bonos con total claridad y exactitud.',
    icono: 'produccion',
    tinte: 'bg-[#EDF7F0]',
  },
  {
    t: 'Mi página web',
    d: 'Sitio web profesional con tu nombre y cotizadores integrados que envían los leads directo a tu CRM.',
    icono: 'web',
    tinte: 'bg-[#EEF5FC]',
  },
  {
    t: 'Comunicados JIRO',
    d: 'Circulares oficiales, incentivos y campañas comerciales emitidas directamente por Grupo JIRO.',
    icono: 'comunicados',
    tinte: 'bg-[#F7EFFE]',
  },
  {
    t: 'Inteligencia artificial',
    d: 'Asistentes y herramientas para ser más productivo.',
    icono: 'ia',
    tinte: 'bg-[#F7EFFE]',
  },
  {
    t: 'Publicidad',
    d: 'Materiales y campañas listos para tus redes.',
    icono: 'publicidad',
    tinte: 'bg-[#EEF5FC]',
  },
  {
    t: 'Tareas',
    d: 'Organiza y da seguimiento a tus actividades.',
    icono: 'tareas',
    tinte: 'bg-[#ECF2FE]',
  },
  {
    t: 'Espacio JIRO',
    d: 'Recursos, documentos y material institucional.',
    icono: 'espacio',
    tinte: 'bg-[#ECF2FE]',
  },
  {
    t: 'Store',
    d: 'Plantillas, diseños y herramientas para tu negocio.',
    icono: 'store',
    tinte: 'bg-[#EEF5FC]',
  },
];

const PREGUNTAS: { q: string; a: string; enlace?: string }[] = [
  {
    q: '¿Cómo accedo a MOVI Digital / Mi Oficina Virtual?',
    a: 'Si eres agente activo de Grupo JIRO, tu cuenta ya se encuentra habilitada. Puedes ingresar directamente desde',
    enlace: '/login',
  },
  {
    q: '¿Tiene algún costo para los asesores de Grupo JIRO?',
    a: 'No. MOVI Digital, tu página web personalizada, Seguwallet y Seguros Education son beneficios tecnológicos 100% gratuitos y exclusivos para la fuerza de ventas de Grupo JIRO.',
  },
  {
    q: '¿Cómo obtengo y configuro mi Página Web personalizada?',
    a: 'Dentro de tu Oficina Virtual en MOVI, ingresa a «Mi Marca» y «Mi Página Web». Podrás elegir tu slug personalizado (ej. agentedeseguros.website/tu-nombre) y seleccionar tus ramos.',
  },
  {
    q: '¿Cómo recibo las alertas de prospectos y cambios de trámites?',
    a: 'El sistema está conectado a un Gateway automático de WhatsApp y correo. Cuando un cliente cotiza en tu web o cuando un trámite es emitido, recibes una notificación inmediata.',
  },
];

const PIE_MODULOS: [string, string][] = [
  ['Control de Trámites', '#modulos'],
  ['Mi CRM de Asesor', '#modulos'],
  ['Central de Producción', '#modulos'],
  ['Mi Página Web', '#beneficios'],
];

const PIE_ECOSISTEMA: [string, string][] = [
  ['Ingresar al Portal', '/login'],
  ['Seguwallet', 'https://seguwallet.mx'],
  ['Seguros Education', 'https://seguros.education'],
  ['Grupo JIRO', 'https://www.grupojiro.com'],
];

/* ── Logos oficiales ──────────────────────────────────────────────────────── */

export function MoviOfficialLogo({ className = 'h-10 w-auto', fondoOscuro = false }: { className?: string; fondoOscuro?: boolean }) {
  return <img src={fondoOscuro ? '/movirecurso_2.png' : '/movirecurso_1.png'} alt="movi.digital" className={`${className} object-contain`} />;
}

export function GrupoJiroLogo({ className = 'h-8 w-auto', claro = false }: { className?: string; claro?: boolean }) {
  return (
    <img
      src="/logojiro.png"
      alt="Grupo JIRO"
      className={`${className} object-contain ${claro ? 'brightness-0 invert' : ''}`}
    />
  );
}

/* ── Ola de transición del hero ───────────────────────────────────────────── */

function Ola({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 44c180 46 330 62 520 44 190-18 300-58 470-58s280 40 450 62v28H0V44z" fill="#FBFBFD" />
    </svg>
  );
}

/** Teléfono con una captura real de la app. */
function Telefono({ pantalla, className }: { pantalla: string; className?: string }) {
  const src = `/capturas/movi/${pantalla}.webp`;
  return (
    <div className={`rounded-[2.4rem] border border-white/25 bg-[#0B0F1A] p-[6px] shadow-[0_30px_70px_-30px_rgba(4,16,63,0.75)] ${className ?? ''}`}>
      <div className="relative overflow-hidden rounded-[2rem] bg-white">
        <img src={src} alt={`Pantalla ${pantalla} de MOVI Digital`} width={810} height={1352} className="block h-auto w-full" loading="eager" decoding="async" />
        <span aria-hidden="true" className="landing-barrido pointer-events-none absolute inset-y-0 -left-1/3 w-1/3" style={{ background: 'linear-gradient(100deg,transparent,rgba(255,255,255,0.55),transparent)' }} />
      </div>
    </div>
  );
}

/** Tarjeta flotante con el nombre de un módulo, como en el mockup. */
function FichaFlotante({ color, children, className }: { color: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center gap-2 rounded-2xl border border-white/50 bg-white/95 px-3.5 py-2.5 shadow-[0_18px_40px_-20px_rgba(4,16,63,0.6)] backdrop-blur-sm ${className ?? ''}`}>
      <span className="grid h-7 w-7 place-items-center rounded-lg text-white" style={{ background: color }} aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <rect x="1.8" y="2.6" width="11.4" height="9.8" rx="2.4" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4.6 6h5.8M4.6 8.8h3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
      <span className="whitespace-nowrap text-[13px] font-medium text-[#0B0F1A]">{children}</span>
    </div>
  );
}

/** Banda de módulos en movimiento. */
function Marquesina({ items, className, duracion = 40 }: { items: string[]; className?: string; duracion?: number }) {
  return (
    <div className={`landing-marquesina relative overflow-hidden ${className}`}>
      <div className="landing-marquesina-track flex w-max items-center" style={{ animationDuration: `${duracion}s` }}>
        {[0, 1].map((copia) => (
          <div key={copia} className="flex items-center" aria-hidden={copia === 1}>
            {items.map((t, i) => (
              <span key={`${copia}-${i}`} className="flex items-center whitespace-nowrap">
                <span className="px-7 font-display text-[clamp(0.95rem,1.7vw,1.35rem)] font-medium tracking-[-0.02em] text-white">{t}</span>
                <span className="h-1.5 w-1.5 flex-none rounded-full bg-[#35D6F0]" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function MoviProductLanding() {
  const reduce = useReducedMotion();
  useRevelar();
  useFocoCursor();
  useEntornoLanding();

  const { scrollYProgress } = useScroll();
  const progreso = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.3 });

  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceHero } = useScroll({ target: heroRef, offset: ['start end', 'end start'] });
  const sube = useTransform(avanceHero, [0, 1], [40, -40]);
  const gira = useTransform(avanceHero, [0, 0.5, 1], [6, 0, -4]);
  const escala = useTransform(avanceHero, [0, 0.5, 1], [0.97, 1, 0.99]);

  const webRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceWeb } = useScroll({ target: webRef, offset: ['start end', 'end start'] });
  const subeWeb = useTransform(avanceWeb, [0, 1], [30, -30]);

  const [abierta, setAbierta] = useState<number | null>(0);

  return (
    <>
      <Helmet>
        <title>MOVI Digital · Mi Oficina Virtual | Grupo JIRO</title>
        <meta
          name="description"
          content="MOVI Digital es la plataforma de gestión operativa y comercial exclusiva de Grupo JIRO para su red de agentes de seguros: trámites, CRM, comisiones, producción y tu página web."
        />
        <link rel="canonical" href="https://movi.digital/" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="MOVI Digital · Mi Oficina Virtual" />
        <meta property="og:description" content="La plataforma exclusiva de Grupo JIRO para agentes de seguros." />
        <meta property="og:url" content="https://movi.digital/" />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>

      <style>{`
        .landing-anim .landing-reveal{opacity:0;transform:translateY(20px);transition:opacity .62s cubic-bezier(.2,.7,.3,1),transform .62s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-reveal.is-in{opacity:1;transform:none}
        .landing-anim .landing-linea-int{transform:translateY(108%);transition:transform .8s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-linea.is-in .landing-linea-int{transform:none}
        .landing-marquesina-track{animation:landing-marquesina 40s linear infinite}
        .landing-marquesina:hover .landing-marquesina-track{animation-play-state:paused}
        @keyframes landing-marquesina{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .landing-aurora{animation:landing-aurora 28s ease-in-out infinite}
        .landing-aurora-2{animation:landing-aurora 38s ease-in-out infinite reverse}
        @keyframes landing-aurora{0%,100%{transform:translate3d(-5%,0,0) scale(1)}50%{transform:translate3d(7%,-5%,0) scale(1.18)}}
        .landing-latido{animation:landing-latido 2.4s ease-in-out infinite}
        @keyframes landing-latido{0%,100%{opacity:.35;transform:scale(1)}50%{opacity:1;transform:scale(1.35)}}
        .landing-flota{animation:landing-flota 7s ease-in-out infinite}
        @keyframes landing-flota{0%,100%{transform:translateY(0)}50%{transform:translateY(-11px)}}
        .landing-flota-2{animation:landing-flota 9.5s ease-in-out infinite reverse}
        .landing-barrido{animation:landing-barrido 7s ease-in-out infinite}
        @keyframes landing-barrido{0%,60%{transform:translateX(0);opacity:0}68%{opacity:.85}100%{transform:translateX(540%);opacity:0}}
        .landing-ola{animation:landing-ola 14s ease-in-out infinite}
        @keyframes landing-ola{0%,100%{transform:translateX(0)}50%{transform:translateX(-18px)}}
        .landing-pulso{animation:landing-pulso 3.4s ease-in-out infinite}
        @keyframes landing-pulso{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
        .landing-foco{background:radial-gradient(540px circle at var(--foco-x,50%) var(--foco-y,30%),rgba(53,214,240,0.12),transparent 62%)}
        @media (prefers-reduced-motion:reduce){
          .landing-marquesina-track,.landing-aurora,.landing-aurora-2,.landing-latido,.landing-flota,.landing-flota-2,.landing-barrido,.landing-ola,.landing-pulso{animation:none}
          .landing-foco{display:none}
        }
      `}</style>

      <div className="movi-landing min-h-screen overflow-x-hidden bg-[#FBFBFD] font-sans text-[#0B0F1A] antialiased">
        <motion.div
          aria-hidden="true"
          className="fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-[#35D6F0]"
          style={reduce ? undefined : { scaleX: progreso }}
        />
        <div aria-hidden="true" className="landing-foco pointer-events-none fixed inset-0 z-0" />

        {/* ── Hero en degradado con ola ──────────────────────────────────── */}
        <div className="relative overflow-hidden" style={{ background: DEGRADADO_HERO }}>
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute -left-40 -top-40 h-[44rem] w-[44rem] rounded-full blur-[110px]" style={{ background: 'radial-gradient(closest-side,rgba(53,214,240,0.35),transparent 70%)' }} />
          <div aria-hidden="true" className="landing-aurora-2 pointer-events-none absolute -right-32 top-20 h-[36rem] w-[36rem] rounded-full blur-[120px]" style={{ background: 'radial-gradient(closest-side,rgba(47,107,255,0.5),transparent 70%)' }} />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.18]"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.35) 1px, transparent 1px)',
              backgroundSize: '60px 60px',
              maskImage: 'radial-gradient(70% 60% at 70% 30%, black, transparent)',
            }}
          />

          <header className="relative z-30">
            <div className={`${WRAP} flex h-[76px] items-center gap-5 lg:gap-9`}>
              <a href="#inicio" className={`flex items-center gap-3 ${FOCUS}`} aria-label="MOVI Digital, inicio">
                <MoviOfficialLogo className="h-[30px] w-auto" fondoOscuro />
                <span className="h-5 w-px bg-white/25" aria-hidden="true" />
                <GrupoJiroLogo className="h-[24px] w-auto" claro />
              </a>
              <nav className="ml-auto hidden items-center gap-7 lg:flex" aria-label="Secciones">
                {NAV.map((n) => (
                  <a key={n.href} href={n.href} className={NAV_LINK}>
                    {n.label}
                  </a>
                ))}
              </nav>
              <a href="/login" className={`ml-auto hidden lg:inline-flex ${PILL_GRADIENTE} px-[18px] py-3`} style={{ background: DEGRADADO_BOTON }}>
                Ingresar <Flecha />
              </a>
              <details className="group relative ml-auto lg:hidden">
                <summary className={`flex cursor-pointer list-none items-center gap-2 rounded-full border border-white/30 bg-white/10 px-[18px] py-3 text-[14.5px] font-medium text-white [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                  Menú
                  <span className="relative inline-block h-2 w-3.5" aria-hidden="true">
                    <span className="absolute left-0 top-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:translate-y-[3.2px] group-open:rotate-45" />
                    <span className="absolute bottom-0 left-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:-translate-y-[3.2px] group-open:-rotate-45" />
                  </span>
                </summary>
                <nav className="absolute left-0 right-0 top-full grid gap-1 border-t border-white/15 bg-[#04103F] px-[clamp(20px,5vw,64px)] pb-5 pt-3" aria-label="Secciones">
                  {NAV.map((n) => (
                    <a key={n.href} href={n.href} className={`border-b border-white/10 py-3.5 text-[16px] font-medium text-white ${FOCUS}`}>
                      {n.label}
                    </a>
                  ))}
                  <a href="/login" className={`py-3.5 text-[16px] font-medium text-[#35D6F0] ${FOCUS}`}>
                    Ingresar
                  </a>
                </nav>
              </details>
            </div>
          </header>

          <section id="inicio" className={`${WRAP} relative z-20 grid items-center gap-[clamp(36px,5vw,72px)] pb-[clamp(72px,9vw,120px)] pt-[clamp(28px,4vw,56px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]`}>
            <div>
              <Reveal>
                <p className="text-[13.5px] font-medium text-white/70">MOVI Digital</p>
              </Reveal>

              <h1 className="mt-4 font-display text-[clamp(2.4rem,5.6vw,4.4rem)] font-medium leading-[1.02] tracking-[-0.04em] text-white">
                <Linea>Tu oficina virtual.</Linea>
                <Linea delay={0.08}>
                  Todo en un{' '}
                  <span
                    className="relative inline-block rounded-[0.9rem] px-3 py-1 align-middle text-[0.92em] text-[#04103F]"
                    style={{ background: 'linear-gradient(100deg,#35D6F0,#8DE9FA)' }}
                  >
                    solo lugar.
                  </span>
                </Linea>
              </h1>

              <Reveal delay={0.2}>
                <p className="mt-6 max-w-[42ch] text-[clamp(1rem,1.3vw,1.15rem)] leading-[1.55] text-white/75">
                  La plataforma exclusiva de Grupo JIRO para agentes de seguros.
                </p>
              </Reveal>

              <Reveal delay={0.28}>
                <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-3">
                  <Magnetico href="/login" className={PILL_GRADIENTE} estilo={{ background: DEGRADADO_BOTON }}>
                    Ingresar <Flecha />
                  </Magnetico>
                  <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL_BLANCO}>
                    Ver página web de ejemplo <FlechaSalida />
                  </Magnetico>
                </div>
              </Reveal>

              <Reveal delay={0.34}>
                <dl className="mt-10 grid max-w-[30rem] grid-cols-3 gap-5 border-t border-white/15 pt-6">
                  {[
                    ['Módulos', '11'],
                    ['Coste para el agente', '$0'],
                    ['Avisos', 'WhatsApp'],
                  ].map(([t, v]) => (
                    <div key={t}>
                      <dd className="font-display text-[1.15rem] font-medium text-white">{v}</dd>
                      <dt className="mt-0.5 text-[12px] text-white/60">{t}</dt>
                    </div>
                  ))}
                </dl>
              </Reveal>
            </div>

            {/* Maqueta: captura real de la app con fichas flotantes */}
            <div ref={heroRef} className="relative mx-auto w-full max-w-[330px] [perspective:1500px] lg:max-w-[360px]">
              <Reveal delay={0.1}>
                <motion.div style={reduce ? undefined : { y: sube, rotateX: gira, scale: escala, transformStyle: 'preserve-3d' }}>
                  <Telefono pantalla="oficina" />
                </motion.div>
              </Reveal>

              <Reveal delay={0.3} className="absolute -left-8 top-[16%] hidden sm:block lg:-left-32">
                <div className="landing-flota">
                  <FichaFlotante color="#0E23E2">Trámites</FichaFlotante>
                </div>
              </Reveal>
              <Reveal delay={0.4} className="absolute -right-6 top-[34%] hidden sm:block lg:-right-24">
                <div className="landing-flota-2">
                  <FichaFlotante color="#12A150">Notificaciones</FichaFlotante>
                </div>
              </Reveal>
              <Reveal delay={0.5} className="absolute -left-6 bottom-[14%] hidden sm:block lg:-left-28">
                <div className="landing-flota-2">
                  <FichaFlotante color="#2F6BFF">Mi CRM</FichaFlotante>
                </div>
              </Reveal>
              <Reveal delay={0.6} className="absolute -right-4 bottom-[2%] hidden sm:block lg:-right-20">
                <div className="landing-flota">
                  <FichaFlotante color="#35D6F0">Producción</FichaFlotante>
                </div>
              </Reveal>
            </div>
          </section>

          <Ola className="landing-ola relative z-10 -mb-px block w-[104%] max-w-none" />
        </div>

        {/* ── Marquesina ────────────────────────────────────────────────── */}
        <Marquesina
          className="border-y border-white/10 bg-[#04103F] py-4"
          items={['Control de Trámites', 'Notificaciones', 'Mi CRM', 'Producción', 'Comisiones', 'Mi página web', 'Comunicados JIRO', 'Inteligencia artificial', 'Publicidad', 'Tareas', 'Espacio JIRO', 'Store']}
        />

        {/* ── Módulos: la rejilla del mockup ────────────────────────────── */}
        <section id="modulos" className={SECCION}>
          <div className={WRAP}>
            <div className="mb-[clamp(36px,4vw,56px)] grid items-end gap-[clamp(20px,4vw,64px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <Reveal>
                <h2 className={H2}>
                  <Linea>Todo lo que necesitas</Linea>
                  <Linea delay={0.08}>para gestionar tu negocio</Linea>
                </h2>
              </Reveal>
              <Reveal delay={0.08}>
                <p className={CUERPO}>
                  Herramientas integradas que te ayudan a dar seguimiento, vender más y tener el control de tu operación.
                </p>
              </Reveal>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {MODULOS.map((m, i) => (
                <Reveal key={m.t} delay={i * 0.04}>
                  <motion.article
                    className={`group/mod flex h-full flex-col gap-4 rounded-[22px] border border-transparent p-6 transition-[box-shadow,border-color,transform] duration-300 hover:-translate-y-1 hover:border-[#D8E2F5] hover:shadow-[0_24px_50px_-30px_rgba(4,16,63,0.45)] ${m.tinte}`}
                    whileHover={reduce ? undefined : { scale: 1.02 }}
                    transition={{ duration: 0.25, ease: EASE }}
                  >
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-[#0E23E2] shadow-[0_8px_20px_-12px_rgba(4,16,63,0.5)] transition-transform duration-300 group-hover/mod:scale-110">
                      <Icono tipo={m.icono} />
                    </span>
                    <h3 className={`${H3} text-[1.05rem]`}>{m.t}</h3>
                    <p className="text-[14px] leading-[1.55] text-[#4A5060]">{m.d}</p>
                  </motion.article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── Página web conectada al CRM (banda azul con ola) ──────────── */}
        <section id="beneficios" className="relative overflow-hidden" style={{ background: DEGRADADO_HERO }}>
          <svg className="landing-ola absolute -top-px left-0 block w-[104%] max-w-none" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 78c170-30 330-48 520-30s300 44 470 44 280-24 450-46v74H0V78z" fill="#FBFBFD" />
          </svg>
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute -left-24 bottom-0 h-[34rem] w-[34rem] rounded-full blur-[110px]" style={{ background: 'radial-gradient(closest-side,rgba(53,214,240,0.28),transparent 70%)' }} />

          <div className={`${WRAP} relative grid items-center gap-[clamp(36px,5vw,72px)] py-[clamp(96px,10vw,150px)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)]`}>
            <div>
              <Reveal>
                <h2 className="font-display text-[clamp(1.8rem,3.6vw,2.9rem)] font-medium leading-[1.06] tracking-[-0.03em] text-white">
                  <Linea>Tu página web</Linea>
                  <Linea delay={0.08}>
                    conectada al{' '}
                    <span className="relative inline-block rounded-[0.85rem] px-2.5 py-0.5 align-middle text-[0.9em] text-[#04103F]" style={{ background: 'linear-gradient(100deg,#35D6F0,#8DE9FA)' }}>
                      CRM
                    </span>
                  </Linea>
                </h2>
              </Reveal>
              <Reveal delay={0.12}>
                <p className="mt-5 max-w-[46ch] text-[clamp(1rem,1.25vw,1.1rem)] leading-[1.6] text-white/75">
                  Cada asesor de Grupo JIRO cuenta con su propio sitio web oficial para captar prospectos y cotizar seguros.
                </p>
              </Reveal>
              <Reveal delay={0.18}>
                <div className="mt-8">
                  <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL_BLANCO}>
                    Abrir Página Web de Ejemplo <FlechaSalida />
                  </Magnetico>
                </div>
              </Reveal>
            </div>

            <div ref={webRef} className="relative">
              <Reveal delay={0.1}>
                <motion.figure
                  style={reduce ? undefined : { y: subeWeb }}
                  className="overflow-hidden rounded-[22px] border border-white/20 bg-white shadow-[0_40px_90px_-40px_rgba(4,16,63,0.85)]"
                >
                  <div className="flex items-center gap-[9px] border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                    <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                    https://agentedeseguros.website/ejemplo
                  </div>
                  <img
                    src="/capturas/pagina-asesor.webp"
                    alt="Página web oficial de un asesor de seguros de Grupo JIRO"
                    width={1280}
                    height={900}
                    className="block h-auto w-full"
                    loading="lazy"
                    decoding="async"
                  />
                </motion.figure>
              </Reveal>
              <div className="landing-flota absolute -bottom-5 -right-3 hidden rounded-2xl border border-white/50 bg-white/95 px-3.5 py-2.5 shadow-[0_18px_40px_-20px_rgba(4,16,63,0.7)] sm:block">
                <p className="flex items-center gap-2 text-[12.5px] font-medium text-[#0B0F1A]">
                  <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#12A150]" aria-hidden="true" />
                  En línea
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Ecosistema ────────────────────────────────────────────────── */}
        <section id="ecosistema" className={SECCION}>
          <div className={WRAP}>
            <Reveal>
              <h2 className={`${H2} max-w-[24ch]`}>
                <Linea>Un ecosistema</Linea>
                <Linea delay={0.08}>con más valor para ti</Linea>
                <Linea delay={0.16}>y tus clientes</Linea>
              </h2>
            </Reveal>

            <div className="mt-[clamp(32px,4vw,52px)] grid gap-5 lg:grid-cols-2">
              <Reveal>
                <article className="flex h-full flex-col gap-6 rounded-[26px] bg-[#D3F0FC] p-[clamp(22px,3vw,34px)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_30px_60px_-34px_rgba(4,16,63,0.45)]">
                  <div className="flex items-start justify-between gap-4">
                    <img src="/seguwallet-logo.png" alt="Seguwallet" className="h-[52px] w-auto object-contain" />
                    <span className="rounded-full bg-white/70 px-3 py-1 text-[12px] font-medium text-[#0E23E2]">App para clientes</span>
                  </div>
                  <div>
                    <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.45rem)]`}>Seguwallet: La Cartera Digital de tus Clientes</h3>
                    <p className="mt-3 text-[15px] leading-[1.6] text-[#4A5060]">
                      Tus clientes consultan pólizas, descargan recibos en PDF y reportan siniestros directamente sin contraseñas (acceso OTP por WhatsApp).
                    </p>
                  </div>
                  <figure className="overflow-hidden rounded-[16px] border border-white/70">
                    <img src="/capturas/seguwallet-sitio.webp" alt="Sitio de Seguwallet" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                  </figure>
                  <div className="mt-auto">
                    <Magnetico href="https://seguwallet.mx" externo className={PILL_AZUL}>
                      Conocer Seguwallet <FlechaSalida />
                    </Magnetico>
                  </div>
                </article>
              </Reveal>

              <Reveal delay={0.08}>
                <article className="flex h-full flex-col gap-6 rounded-[26px] bg-[#E9E4FE] p-[clamp(22px,3vw,34px)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_30px_60px_-34px_rgba(4,16,63,0.45)]">
                  <div className="flex items-start justify-between gap-4">
                    <img src="/movirecurso_11.png" alt="Seguros Education" className="h-[48px] w-auto object-contain" />
                    <span className="rounded-full bg-white/70 px-3 py-1 text-[12px] font-medium text-[#0E23E2]">Formación continua</span>
                  </div>
                  <div>
                    <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.45rem)]`}>Seguros Education: Academia y Certificaciones</h3>
                    <p className="mt-3 text-[15px] leading-[1.6] text-[#4A5060]">
                      Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con aseguradoras y diplomados universitarios con UTEL.
                    </p>
                  </div>
                  <figure className="overflow-hidden rounded-[16px] border border-white/70">
                    <img src="/capturas/education-sitio.webp" alt="Sitio de Seguros Education" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                  </figure>
                  <div className="mt-auto">
                    <Magnetico href="https://seguros.education" externo className={PILL_AZUL}>
                      Ir a Seguros Education <FlechaSalida />
                    </Magnetico>
                  </div>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ── Preguntas frecuentes ──────────────────────────────────────── */}
        <section id="ayuda" className={`${SECCION} border-t border-[#E7E7EE]`}>
          <div className={`${WRAP} grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)]`}>
            <Reveal>
              <h2 className={`${H2} max-w-[14ch]`}>
                <Linea>Preguntas</Linea>
                <Linea delay={0.08}>frecuentes</Linea>
              </h2>
            </Reveal>

            <div>
              {PREGUNTAS.map((p, i) => {
                const abierto = abierta === i;
                return (
                  <Reveal key={p.q} delay={i * 0.05}>
                    <div className="border-b border-[#E7E7EE]">
                      <h3>
                        <button
                          type="button"
                          aria-expanded={abierto}
                          onClick={() => setAbierta(abierto ? null : i)}
                          className={`flex w-full items-center gap-6 py-[22px] text-left text-[clamp(1rem,1.5vw,1.15rem)] font-medium tracking-[-0.015em] text-[#0B0F1A] transition-colors duration-200 hover:text-[#0E23E2] ${FOCUS}`}
                        >
                          {p.q}
                          <span className={`ml-auto grid h-8 w-8 flex-none place-items-center rounded-full transition-colors duration-300 ${abierto ? 'bg-[#0E23E2] text-white' : 'bg-[#EFF1F7] text-[#6C7280]'}`}>
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className={`transition-transform duration-300 ${abierto ? 'rotate-180' : ''}`}>
                              <path d="M2 4.5L6 8.5l4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        </button>
                      </h3>
                      <AnimatePresence initial={false}>
                        {abierto && (
                          <motion.div
                            key="respuesta"
                            initial={reduce ? false : { height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={reduce ? undefined : { height: 0, opacity: 0 }}
                            transition={{ duration: 0.3, ease: EASE }}
                            className="overflow-hidden"
                          >
                            <p className="max-w-[68ch] pb-6 text-[15px] leading-[1.65] text-[#4A5060]">
                              {p.a}{' '}
                              {p.enlace ? (
                                <a href={p.enlace} className={`text-[#0E23E2] underline decoration-[rgba(14,35,226,0.35)] underline-offset-2 ${FOCUS}`}>
                                  movi.digital/login
                                </a>
                              ) : null}
                              {p.enlace ? ' con tu correo y contraseña registrados.' : ''}
                            </p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Cierre ───────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden" style={{ background: DEGRADADO_HERO }}>
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]" style={{ background: 'radial-gradient(closest-side,rgba(53,214,240,0.32),transparent 70%)' }} />
          <div className={`${WRAP} relative grid items-center gap-[clamp(28px,5vw,72px)] py-[clamp(80px,10vw,132px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
            <Reveal>
              <h2 className="max-w-[24ch] font-display text-[clamp(1.8rem,3.6vw,2.9rem)] font-medium leading-[1.06] tracking-[-0.03em] text-white">
                <Linea>Haz crecer tu despacho</Linea>
                <Linea delay={0.08}>con la tecnología de Grupo JIRO</Linea>
              </h2>
              <p className="mt-5 max-w-[52ch] text-[15.5px] leading-[1.6] text-white/75">
                Ingresa hoy a tu Oficina Virtual y aprovecha todas las herramientas disponibles.
              </p>
            </Reveal>
            <Reveal delay={0.1}>
              <Magnetico href="/login" className={PILL_GRADIENTE} estilo={{ background: DEGRADADO_BOTON }}>
                Ingresar <Flecha />
              </Magnetico>
            </Reveal>
          </div>
        </section>

        {/* ── Pie ───────────────────────────────────────────────────────── */}
        <footer className="relative overflow-hidden bg-[#04103F] pt-[clamp(48px,6vw,72px)]">
          <div className={WRAP}>
            <div className="grid gap-[clamp(28px,4vw,56px)] pb-[clamp(36px,5vw,56px)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <div className="flex flex-wrap items-center gap-4">
                  <GrupoJiroLogo className="h-[26px] w-auto" claro />
                  <span className="hidden h-6 w-px bg-white/20 sm:block" aria-hidden="true" />
                  <div className="flex items-center gap-2">
                    <MoviOfficialLogo className="h-[26px] w-auto" fondoOscuro />
                    <span className="text-[13px] text-white/60">Mi Oficina Virtual</span>
                  </div>
                </div>
                <p className="mt-5 max-w-[46ch] text-[14.5px] leading-[1.6] text-white/65">
                  MOVI.Digital · Mi Oficina Virtual es la plataforma de gestión operativa y comercial exclusiva de Grupo
                  JIRO para su red de agentes de seguros.
                </p>
                <a href="https://www.grupojiro.com" target="_blank" rel="noopener noreferrer" className={`mt-4 inline-flex text-[14.5px] text-[#35D6F0] transition-colors duration-200 hover:text-white ${FOCUS}`}>
                  www.grupojiro.com
                </a>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[14px] font-medium tracking-[0.02em] text-white/50">MÓDULOS</h4>
                <ul className="grid gap-[11px]">
                  {PIE_MODULOS.map(([t, h]) => (
                    <li key={t}>
                      <a href={h} className={`text-[14.5px] text-white/75 transition-colors duration-200 hover:text-white ${FOCUS}`}>
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[14px] font-medium tracking-[0.02em] text-white/50">ECOSISTEMA</h4>
                <ul className="grid gap-[11px]">
                  {PIE_ECOSISTEMA.map(([t, h]) => (
                    <li key={t}>
                      <a
                        href={h}
                        {...(h.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        className={`text-[14.5px] text-white/75 transition-colors duration-200 hover:text-white ${FOCUS}`}
                      >
                        {t}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/12 py-6 text-[13.5px] text-white/55">
              <p className="m-0">© {ANIO} MOVI Digital · Grupo JIRO. Todos los derechos reservados.</p>
              <nav className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label="Legal">
                <a href="/legal/privacidad-movi.html" className={`transition-colors duration-200 hover:text-white ${FOCUS}`}>
                  Aviso de Privacidad
                </a>
                <a href="/legal/soporte.html" className={`transition-colors duration-200 hover:text-white ${FOCUS}`}>
                  Soporte
                </a>
                <a href="https://mekate.mx" target="_blank" rel="noopener noreferrer" className={`transition-colors duration-200 hover:text-white ${FOCUS}`}>
                  Mekate Studio
                </a>
              </nav>
            </div>
          </div>
          <Ola className="landing-ola block w-[104%] max-w-none rotate-180" />
        </footer>
      </div>
    </>
  );
}
