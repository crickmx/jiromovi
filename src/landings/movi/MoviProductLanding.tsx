import { useEffect, useRef, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { animate, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`  (versión dinámica / tech)
   ───────────────────────────────────────────────────────────────────────────
   Mismo copy, mismas ligas y mismos logos oficiales que la versión editorial;
   cambia el registro: fondo oscuro, movimiento constante y capas de
   profundidad, para un sitio que se sienta vivo sin volverse un espectáculo.

   Vocabulario (tomado de la referencia que pidió el usuario — un home oscuro,
   tipografía enorme, marquesina infinita, badge con punto pulsante, elementos
   flotantes y glow — traducido a la marca):

     · fondo casi negro con auroras azules que respiran, retícula en deriva y
       una red de partículas en canvas (se apaga en móvil y con reduced-motion);
     · titular con reveal por máscara de línea y marquesina infinita de módulos;
     · panel de producto con inclinación 3D y parallax ligados al scroll;
     · foco que sigue al cursor, barra de progreso de lectura y botones
       magnéticos;
     · contadores animados y filas que se encienden al pasar el cursor.

   🔴 Reglas que NO se tocan (feedback del usuario):
     · sin píldora de eyebrow sobre cada titular (aquí hay UNA, con un hecho);
     · sin rótulos en mayúsculas espaciadas fuera de la marquesina —que es
       exactamente eso, una banda de texto, no un rótulo de sección—;
     · sin una palabra de color dentro del titular;
     · sin rejillas de tarjetas iguales con icono arriba;
     · logos oficiales sin redibujar ni recolorear. `logojiro.png` sólo existe
       en azul oscuro, así que en el fondo negro va sobre una placa clara: es un
       soporte, no una variante del logo.

   Color: la clase `accent` de Tailwind NO sirve (resuelve a #164281, el de la
   interfaz). Aquí el azul MOVI va literal. Sobre fondo oscuro el acento se usa
   como RELLENO (#0E23E2) y para texto/enlaces hay una variante clara
   (#7B90FF) porque el azul puro no alcanza contraste como texto.

   Tailwind: las clases se escriben literales. Cualquier clase armada por
   interpolación en runtime no la genera el escáner y la página sale sin color.

   Movimiento: todo es transform/opacity; con `prefers-reduced-motion` se apaga
   por completo (incluido el canvas y el foco que sigue al cursor). El contenido
   NUNCA depende de JavaScript para ser visible: la clase `landing-anim` la pone
   JS al montar y hay red de seguridad por tiempo.
   ═══════════════════════════════════════════════════════════════════════════ */

const ANIO = new Date().getFullYear();

/* Paleta y medidas viven en las clases (Tailwind necesita literales); aquí sólo
   lo que el código usa de verdad. */
const GRANO = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23g)' opacity='0.5'/%3E%3C/svg%3E\")",
  backgroundSize: '160px 160px',
} as const;

const RETICULA = {
  backgroundImage:
    'linear-gradient(to right, rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.055) 1px, transparent 1px)',
  backgroundSize: '64px 64px',
} as const;

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#7B90FF]';

const PILL = `group/pill relative inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white shadow-[0_10px_40px_-12px_rgba(14,35,226,0.9)] transition-[background-color,box-shadow] duration-200 hover:bg-[#0A1AB8] hover:shadow-[0_16px_50px_-10px_rgba(14,35,226,1)] ${FOCUS}`;

const PILL_FANTASMA = `inline-flex items-center justify-center gap-2.5 rounded-full border border-[rgba(255,255,255,0.18)] bg-[rgba(255,255,255,0.04)] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-[#F4F6FF] backdrop-blur-sm transition-colors duration-200 hover:border-[rgba(255,255,255,0.34)] hover:bg-[rgba(255,255,255,0.09)] ${FOCUS}`;

const QUILL = `inline-flex items-center gap-2 text-[15px] font-medium text-[#7B90FF] transition-colors duration-200 hover:text-[#F4F6FF] ${FOCUS}`;

const NAV_LINK = `relative py-3 text-[14.5px] text-[rgba(244,246,255,0.66)] transition-colors duration-200 hover:text-[#F4F6FF] ${FOCUS}`;

const FOOT_LINK = `text-[15px] text-[rgba(244,246,255,0.66)] transition-colors duration-200 hover:text-[#7B90FF] ${FOCUS}`;

const WRAP = 'mx-auto w-full max-w-[1200px] px-[clamp(20px,5vw,64px)]';
const SECCION = 'py-[clamp(72px,9vw,124px)]';
const IDX = 'text-[15px] tabular-nums text-[rgba(244,246,255,0.44)]';
const H2 =
  'font-display text-[clamp(1.9rem,4vw,3.4rem)] font-medium leading-[1.02] tracking-[-0.035em] text-balance max-w-[20ch] text-[#F4F6FF]';
const H3 = 'font-display font-medium tracking-[-0.024em] text-[#F4F6FF]';
const LEAD = 'text-[clamp(1.05rem,1.4vw,1.2rem)] leading-[1.55] text-[rgba(244,246,255,0.66)] max-w-[58ch]';
const ENT = 'max-w-[60ch] text-[rgba(244,246,255,0.66)]';

const EASE: [number, number, number, number] = [0.2, 0.7, 0.3, 1];

const LOGO_SEGUWALLET = '/seguwallet-logo.png';
const LOGO_EDUCATION = '/movirecurso_11.png';

/* ── Movimiento ───────────────────────────────────────────────────────────── */

/** Marca <html class="landing-anim"> y revela lo que entra en pantalla.
 *
 *  La clase la pone JS: sin ella no hay estado oculto, así que el contenido es
 *  visible siempre (sin JS, en un prerender o si el observador no dispara).
 *  Además hay red de seguridad por tiempo. */
function useRevelar() {
  useEffect(() => {
    const raiz = document.documentElement;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver === 'undefined') {
      return;
    }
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
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') setTimeout(() => pendientes.forEach(mostrar), 800);
    });

    return () => {
      io.disconnect();
      clearTimeout(red);
      raiz.classList.remove('landing-anim');
    };
  }, []);
}

/** Entorno de la landing mientras está montada:
 *
 *  · `#root` es `height:100vh; overflow:hidden` por defecto, así que la página
 *    necesita la clase `public-page` para que el documento crezca y se pueda
 *    desplazar. En `MoviMainSiteApp` la pone `PublicPageClass`, pero la landing
 *    también se monta en beta y en las vistas de diseño, donde no existe: se
 *    asegura aquí y se retira al salir.
 *  · El fondo del `body` se pinta oscuro; si no, el rebote del scroll en móvil
 *    asoma en blanco. */
function useEntornoLanding() {
  useEffect(() => {
    const raiz = document.getElementById('root');
    const teniaClase = raiz?.classList.contains('public-page') ?? false;
    raiz?.classList.add('public-page');
    const fondoPrevio = document.body.style.backgroundColor;
    document.body.style.backgroundColor = '#05070F';
    return () => {
      if (!teniaClase) raiz?.classList.remove('public-page');
      document.body.style.backgroundColor = fondoPrevio;
    };
  }, []);
}

/** Foco azul que sigue al cursor (una sola capa, actualizada por rAF). */
function useFocoCursor() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(hover: none)').matches) return; // táctil: no hay cursor
    const raiz = document.documentElement;
    let raf = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.35;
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

/** Red de partículas en canvas. Se apaga en móvil, con reduced-motion, fuera de
 *  pantalla y cuando la pestaña no está visible: es ambiente, no contenido. */
function Particulas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(max-width: 900px)').matches) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let ancho = 0;
    let alto = 0;
    let raf = 0;
    let visible = true;
    let enPantalla = true;
    type Nodo = { x: number; y: number; vx: number; vy: number };
    let nodos: Nodo[] = [];

    const medir = () => {
      const r = cv.getBoundingClientRect();
      ancho = r.width;
      alto = r.height;
      cv.width = Math.round(ancho * dpr);
      cv.height = Math.round(alto * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodos = Array.from({ length: Math.min(60, Math.round((ancho * alto) / 26000)) }, () => ({
        x: Math.random() * ancho,
        y: Math.random() * alto,
        vx: (Math.random() - 0.5) * 0.16,
        vy: (Math.random() - 0.5) * 0.16,
      }));
    };

    const paso = () => {
      raf = 0;
      ctx.clearRect(0, 0, ancho, alto);
      for (const n of nodos) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > ancho) n.vx *= -1;
        if (n.y < 0 || n.y > alto) n.vy *= -1;
      }
      for (let i = 0; i < nodos.length; i++) {
        for (let j = i + 1; j < nodos.length; j++) {
          const a = nodos[i];
          const b = nodos[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 26000) continue;
          const alfa = (1 - d2 / 26000) * 0.3;
          ctx.strokeStyle = `rgba(123,144,255,${alfa.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(160,180,255,0.55)';
      for (const n of nodos) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (visible && enPantalla) raf = requestAnimationFrame(paso);
    };

    medir();
    raf = requestAnimationFrame(paso);

    const ro = new ResizeObserver(medir);
    ro.observe(cv);
    const io = new IntersectionObserver((e) => {
      enPantalla = e[0].isIntersecting;
      if (enPantalla && visible && !raf) raf = requestAnimationFrame(paso);
    });
    io.observe(cv);
    const vis = () => {
      visible = document.visibilityState === 'visible';
      if (visible && enPantalla && !raf) raf = requestAnimationFrame(paso);
    };
    document.addEventListener('visibilitychange', vis);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className={className} />;
}

/** Botón que se imanta al cursor (spring). */
function Magnetico({ children, href, className, externo = false }: { children: ReactNode; href: string; className: string; externo?: boolean }) {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  const y = useSpring(0, { stiffness: 260, damping: 18, mass: 0.4 });
  return (
    <motion.a
      href={href}
      {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={className}
      style={reduce ? undefined : { x, y }}
      onPointerMove={
        reduce
          ? undefined
          : (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              x.set(((e.clientX - (r.left + r.width / 2)) / r.width) * 16);
              y.set(((e.clientY - (r.top + r.height / 2)) / r.height) * 12);
            }
      }
      onPointerLeave={reduce ? undefined : () => { x.set(0); y.set(0); }}
    >
      {children}
    </motion.a>
  );
}

/** Bloque con reveal (opacidad + desplazamiento). */
function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <div
      className={`landing-reveal ${className ?? ''}`}
      style={reduce ? undefined : { transitionDelay: `${delay}s` }}
    >
      {children}
    </div>
  );
}

/** Línea de titular con máscara: sube desde abajo al entrar. La visibilidad la
 *  lleva CSS + la clase `is-in` que pone `useRevelar` (con red de seguridad). */
function Linea({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <span className="landing-linea block">
      <span
        className={`landing-linea-int ${className ?? ''}`}
        style={reduce ? undefined : { transitionDelay: `${delay}s` }}
      >
        {children}
      </span>
    </span>
  );
}

/** Contador que sube al entrar en pantalla. */
function Contador({ valor, className }: { valor: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = String(valor);
      return;
    }
    const ctrl = animate(0, valor, {
      duration: 1.4,
      ease: EASE,
      onUpdate: (v) => {
        el.textContent = String(Math.round(v));
      },
    });
    return () => ctrl.stop();
  }, [valor, reduce]);

  return (
    <span ref={ref} className={className}>
      0
    </span>
  );
}

/* ── Contenido ────────────────────────────────────────────────────────────── */

export function MoviOfficialLogo({ className = 'h-10 w-auto', fondoOscuro = false }: { className?: string; fondoOscuro?: boolean }) {
  return (
    <img
      src={fondoOscuro ? '/movirecurso_2.png' : '/movirecurso_1.png'}
      alt="movi.digital"
      className={`${className} object-contain`}
    />
  );
}

/** `logojiro.png` sólo existe en azul oscuro: sobre el fondo negro va en una
 *  placa clara. No se recolorea ni se redibuja el logo oficial. */
export function GrupoJiroLogo({ className = 'h-8 w-auto' }: { className?: string }) {
  return (
    <span className="inline-flex items-center rounded-md bg-white/92 px-2.5 py-1.5">
      <img src="/logojiro.png" alt="JIRO y Asociados" className={`${className} object-contain`} />
    </span>
  );
}

function FlechaSalida() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 10L10 2M10 2H4M10 2v6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

const MODULOS = [
  { t: 'Control de Trámites', d: 'Cotizaciones, emisiones, cancelaciones y endosos con asignación directa al equipo de operaciones de Grupo JIRO.' },
  { t: 'Notificaciones en vivo', d: 'Avisos automáticos por WhatsApp y correo a tus clientes cuando su póliza o su recibo cambia de estado.' },
  { t: 'Mi CRM integrado', d: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.' },
  { t: 'Central de Producción', d: 'Tus comisiones quincenales, recibos cobrados y bonos, con claridad y exactitud.' },
  { t: 'Tu propia página web', d: 'Sitio profesional con tu nombre y cotizadores integrados que envían los prospectos directo a tu CRM.' },
  { t: 'Comunicados JIRO', d: 'Circulares oficiales, incentivos y campañas comerciales emitidas directamente por Grupo JIRO.' },
];

const MARQUESINA = [
  'Control de trámites',
  'Notificaciones en vivo',
  'Mi CRM',
  'Central de producción',
  'Mi página web',
  'Comunicados JIRO',
  'Seguwallet',
  'Seguros Education',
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

const TRAMITES = [
  { t: 'Emisión · Auto cobertura amplia', folio: 'Folio TR-8821 · Plan anual', estado: 'Póliza emitida', tono: '#3DDC84' },
  { t: 'Endoso · Aumento de suma asegurada', folio: 'Folio TR-8822 · Flotillas', estado: 'En revisión de operaciones', tono: '#FFB020' },
  { t: 'Cotización · Gastos médicos mayores', folio: 'Folio TR-8823 · Plan familiar', estado: 'Cotización lista', tono: '#7B90FF' },
];

const PREGUNTAS: { q: string; a: string; conEnlace?: boolean }[] = [
  { q: '¿Cómo accedo a MOVI Digital / Mi Oficina Virtual?', a: 'Si eres agente activo de Grupo JIRO, tu cuenta ya está habilitada. Ingresa desde', conEnlace: true },
  { q: '¿Tiene algún costo para los asesores de Grupo JIRO?', a: 'No. MOVI Digital, tu página web personalizada, Seguwallet y Seguros Education son beneficios tecnológicos gratuitos y exclusivos para la fuerza de ventas de Grupo JIRO.' },
  { q: '¿Cómo obtengo y configuro mi página web personalizada?', a: 'Dentro de tu oficina virtual, entra a «Mi Marca» y «Mi Página Web». Ahí eliges tu slug personalizado (por ejemplo agentedeseguros.website/tu-nombre) y seleccionas tus ramos.' },
  { q: '¿Cómo recibo las alertas de prospectos y cambios de trámites?', a: 'El sistema está conectado a un gateway automático de WhatsApp y correo. Cuando un cliente cotiza en tu web o un trámite se emite, recibes la notificación de inmediato.' },
];

const NAV = [
  { label: 'Módulos', href: '#modulos' },
  { label: 'Tu página web', href: '#mi-web' },
  { label: 'Herramientas', href: '#herramientas' },
  { label: 'Preguntas', href: '#faq' },
];

/* ── Página ───────────────────────────────────────────────────────────────── */

export default function MoviProductLanding() {
  const reduce = useReducedMotion();
  useRevelar();
  useFocoCursor();
  useEntornoLanding();

  const { scrollYProgress } = useScroll();
  const progreso = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.3 });

  const panelRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avancePanel } = useScroll({ target: panelRef, offset: ['start end', 'end start'] });
  const tiltX = useTransform(avancePanel, [0, 0.5, 1], [10, 0, -6]);
  const tiltY = useTransform(avancePanel, [0, 0.5, 1], [16, 0, -12]);
  const escala = useTransform(avancePanel, [0, 0.5, 1], [0.96, 1, 0.99]);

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
        <meta property="og:description" content="La plataforma digital concisa y de vanguardia para la red de agentes de Grupo JIRO." />
        <meta property="og:url" content="https://movi.digital/" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="MOVI Digital · Mi Oficina Virtual | Grupo JIRO" />
        <meta name="twitter:description" content="Gestión comercial y operativa para agentes de seguros." />
      </Helmet>

      <style>{`
        /* Movimiento. Sin la clase .landing-anim (que pone JS) nada está oculto:
           el contenido se ve aunque el observador no dispare o no haya JS. */
        .landing-anim .landing-reveal{opacity:0;transform:translateY(18px);transition:opacity .6s cubic-bezier(.2,.7,.3,1),transform .6s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-reveal.is-in{opacity:1;transform:none}
        .landing-anim .landing-linea-int{transform:translateY(108%);transition:transform .8s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-linea.is-in .landing-linea-int,
        .landing-anim .landing-linea-int.is-in{transform:none}
        .landing-marquesina-track{animation:landing-marquesina 34s linear infinite}
        .landing-marquesina:hover .landing-marquesina-track{animation-play-state:paused}
        @keyframes landing-marquesina{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .landing-aurora{animation:landing-aurora 26s ease-in-out infinite}
        .landing-aurora-2{animation:landing-aurora 34s ease-in-out infinite reverse}
        @keyframes landing-aurora{0%,100%{transform:translate3d(-4%,0,0) scale(1)}50%{transform:translate3d(6%,-4%,0) scale(1.14)}}
        .landing-reticula{animation:landing-reticula 40s linear infinite}
        @keyframes landing-reticula{from{background-position:0 0}to{background-position:64px 64px}}
        .landing-latido{animation:landing-latido 2.4s ease-in-out infinite}
        @keyframes landing-latido{0%,100%{opacity:.35;transform:scale(1)}50%{opacity:1;transform:scale(1.35)}}
        .landing-foco{background:radial-gradient(560px circle at var(--foco-x,50%) var(--foco-y,30%),rgba(14,35,226,0.18),transparent 60%)}
        @media (prefers-reduced-motion:reduce){
          .landing-marquesina-track,.landing-aurora,.landing-aurora-2,.landing-reticula,.landing-latido{animation:none}
          .landing-foco{display:none}
        }
      `}</style>

      <div className="movi-landing min-h-screen overflow-x-hidden bg-[#05070F] font-sans text-[#F4F6FF] antialiased">
        {/* Barra de progreso de lectura */}
        <motion.div
          aria-hidden="true"
          className="fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-[#0E23E2]"
          style={reduce ? undefined : { scaleX: progreso }}
        />

        {/* Foco que sigue al cursor (solo decorativo) */}
        <div aria-hidden="true" className="landing-foco pointer-events-none fixed inset-0 z-0" />

        {/* ── Barra superior ─────────────────────────────────────────────── */}
        <header className="sticky top-0 z-40 border-b border-[rgba(255,255,255,0.08)] bg-[rgba(5,7,15,0.72)] backdrop-blur-xl">
          <div className={`${WRAP} flex h-[76px] items-center gap-6 lg:gap-10`}>
            <a href="#inicio" className={`flex items-center gap-3.5 ${FOCUS}`} aria-label="MOVI Digital, inicio">
              <MoviOfficialLogo className="h-[28px] w-auto" fondoOscuro />
              <span className="h-4 w-px bg-[rgba(255,255,255,0.14)]" aria-hidden="true" />
              <GrupoJiroLogo className="h-[20px] w-auto" />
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
                className={`flex cursor-pointer list-none items-center gap-2 rounded-full border border-[rgba(255,255,255,0.18)] px-[18px] py-3 text-[14.5px] font-medium [&::-webkit-details-marker]:hidden ${FOCUS}`}
              >
                Menú
                <span className="relative inline-block h-2 w-3.5" aria-hidden="true">
                  <span className="absolute left-0 top-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:translate-y-[3.2px] group-open:rotate-45" />
                  <span className="absolute bottom-0 left-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:-translate-y-[3.2px] group-open:-rotate-45" />
                </span>
              </summary>
              <nav
                className="absolute left-0 right-0 top-full grid border-t border-[rgba(255,255,255,0.10)] bg-[#05070F] px-[clamp(20px,5vw,64px)] pb-[18px] pt-2"
                aria-label="Secciones"
              >
                {NAV.map((n) => (
                  <a key={n.href} href={n.href} className={`border-b border-[rgba(255,255,255,0.08)] py-3.5 text-[16px] font-medium ${FOCUS}`}>
                    {n.label}
                  </a>
                ))}
                <a href="/login" className={`py-3.5 text-[16px] font-medium text-[#7B90FF] ${FOCUS}`}>
                  Ingresar al portal
                </a>
              </nav>
            </details>
          </div>
        </header>

        <main className="relative z-10">
          {/* ── Hero ─────────────────────────────────────────────────────── */}
          <section id="inicio" className="relative overflow-hidden pb-[clamp(56px,7vw,96px)] pt-[clamp(48px,7vw,104px)]">
            {/* Capas de fondo: retícula en deriva, auroras, partículas y grano */}
            <div aria-hidden="true" className="landing-reticula pointer-events-none absolute -inset-24 opacity-70" style={RETICULA} />
            <div
              aria-hidden="true"
              className="landing-aurora pointer-events-none absolute -left-40 top-[-14rem] h-[46rem] w-[46rem] rounded-full blur-[110px]"
              style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.55), transparent 70%)' }}
            />
            <div
              aria-hidden="true"
              className="landing-aurora-2 pointer-events-none absolute -right-32 top-24 h-[38rem] w-[38rem] rounded-full blur-[120px]"
              style={{ background: 'radial-gradient(closest-side, rgba(123,144,255,0.28), transparent 70%)' }}
            />
            <Particulas className="pointer-events-none absolute inset-0 h-full w-full opacity-70" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-screen" style={{ ...GRANO, opacity: 0.16 }} />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[#05070F]"
            />

            <div className={`${WRAP} relative grid items-center gap-[clamp(32px,5vw,84px)] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]`}>
              <div>
                <Reveal>
                  <span className="inline-flex items-center gap-2.5 rounded-full border border-[rgba(123,144,255,0.32)] bg-[rgba(14,35,226,0.14)] px-3.5 py-2 text-[13px] font-medium text-[#C7D2FF]">
                    <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#7B90FF]" aria-hidden="true" />
                    Plataforma oficial de Grupo JIRO
                  </span>
                </Reveal>

                <h1 className="mt-7 font-display text-[clamp(2.7rem,6.6vw,5.4rem)] font-medium leading-[0.96] tracking-[-0.045em] text-[#F4F6FF]">
                  <Linea>Toda tu operación</Linea>
                  <Linea delay={0.08}>de seguros,</Linea>
                  <Linea delay={0.16}>en un solo lugar.</Linea>
                </h1>

                <Reveal delay={0.2}>
                  <p className={`mt-[26px] ${LEAD}`}>
                    Controla tus trámites en vivo, atiende prospectos en tu CRM, consulta tus comisiones y haz crecer tu
                    cartera con tu propia página web profesional.
                  </p>
                </Reveal>

                <Reveal delay={0.26}>
                  <div className="mt-[38px] flex flex-wrap items-center gap-x-6 gap-y-4">
                    <Magnetico href="/login" className={PILL}>
                      Ingresar a mi oficina
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path d="M2 7h9M7.5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    </Magnetico>
                    <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL_FANTASMA}>
                      Ver una página de agente
                      <FlechaSalida />
                    </Magnetico>
                  </div>
                </Reveal>
              </div>

              {/* Panel de producto: se inclina y acompaña al scroll */}
              <div ref={panelRef} className="[perspective:1400px]">
                <Reveal delay={0.1}>
                  <motion.div
                    role="img"
                    aria-label="Ejemplo de la Mesa de Control de Trámites en MOVI Digital"
                    className="overflow-hidden rounded-[22px] border border-[rgba(255,255,255,0.12)] bg-[rgba(10,14,28,0.72)] backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.06)_inset,0_40px_90px_-40px_rgba(14,35,226,0.85)]"
                    style={reduce ? undefined : { rotateX: tiltX, rotateY: tiltY, scale: escala, transformStyle: 'preserve-3d' }}
                  >
                    <div className="flex items-center gap-[9px] border-b border-[rgba(255,255,255,0.08)] px-[18px] py-3.5">
                      <span className="h-[7px] w-[7px] rounded-full bg-[rgba(255,255,255,0.18)]" />
                      <span className="h-[7px] w-[7px] rounded-full bg-[rgba(255,255,255,0.18)]" />
                      <span className="ml-2 hidden text-[12.5px] text-[rgba(244,246,255,0.5)] sm:inline">
                        movi.digital · Mi Oficina Virtual
                      </span>
                      <span className="ml-auto flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-[rgba(244,246,255,0.5)]">
                        <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#3DDC84]" aria-hidden="true" />
                        En vivo
                      </span>
                    </div>

                    <div className="flex items-baseline gap-3 px-5 pb-1.5 pt-5">
                      <p className="text-[16px] font-medium tracking-[-0.01em]">Mesa de Control de Trámites</p>
                      <span className="ml-auto text-[13px] tabular-nums text-[rgba(244,246,255,0.5)]">
                        <Contador valor={14} /> en curso
                      </span>
                    </div>

                    <ul>
                      {TRAMITES.map((f) => (
                        <li
                          key={f.folio}
                          className="grid grid-cols-1 gap-y-1 border-t border-[rgba(255,255,255,0.07)] px-5 py-[18px] transition-colors duration-200 hover:bg-[rgba(123,144,255,0.06)] sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-[18px]"
                        >
                          <div>
                            <p className="text-[15px] font-medium tracking-[-0.008em]">{f.t}</p>
                            <p className="mt-1 text-[13px] tabular-nums text-[rgba(244,246,255,0.44)]">{f.folio}</p>
                          </div>
                          <span className="flex items-center gap-[7px] pt-[3px] text-[12.5px] text-[rgba(244,246,255,0.62)] sm:whitespace-nowrap">
                            <i className="block h-1.5 w-1.5 rounded-full" style={{ background: f.tono }} aria-hidden="true" />
                            {f.estado}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <div className="flex items-center gap-2.5 border-t border-[rgba(255,255,255,0.08)] px-5 pb-5 pt-4 text-[12.5px] text-[rgba(244,246,255,0.5)]">
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path d="M7 1v12M1 7h12" stroke="#7B90FF" strokeWidth="1.3" />
                      </svg>
                      Avisos automáticos por WhatsApp y correo en cada cambio de estado
                    </div>
                  </motion.div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── Marquesina infinita de módulos ───────────────────────────── */}
          <div className="landing-marquesina relative overflow-hidden border-y border-[rgba(255,255,255,0.10)] bg-[#0E23E2] py-5">
            <div className="landing-marquesina-track flex w-max items-center">
              {[0, 1].map((copia) => (
                <div key={copia} className="flex items-center" aria-hidden={copia === 1}>
                  {MARQUESINA.map((m) => (
                    <span key={`${copia}-${m}`} className="flex items-center whitespace-nowrap">
                      <span className="px-6 font-display text-[clamp(1rem,1.9vw,1.5rem)] font-medium tracking-[-0.02em] text-white">
                        {m}
                      </span>
                      <span className="h-1.5 w-1.5 flex-none rounded-full bg-[rgba(255,255,255,0.55)]" />
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* ── Capacidades ──────────────────────────────────────────────── */}
          <div className="py-[clamp(56px,7vw,88px)]">
            <div className={`${WRAP} grid gap-x-[clamp(20px,4vw,56px)] gap-y-9 sm:grid-cols-2 lg:grid-cols-4`}>
              {CAPACIDADES.map((c, i) => (
                <Reveal key={c.t} delay={i * 0.06}>
                  <div className="group/cap border-t border-[rgba(255,255,255,0.14)] pt-6 transition-colors duration-300 hover:border-[#7B90FF]">
                    <p className="text-[14.5px] font-medium tracking-[-0.01em]">{c.t}</p>
                    <p className="mt-2 text-[15px] text-[rgba(244,246,255,0.62)]">{c.d}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          {/* ── 01 · Módulos ─────────────────────────────────────────────── */}
          <section id="modulos" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>01</p>
                  <h2 className={H2}>
                    <Linea>Todo lo que haces</Linea>
                    <Linea delay={0.08}>en el día, resuelto</Linea>
                    <Linea delay={0.16}>en tu oficina virtual</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    La fuerza comercial y operativa de Grupo JIRO concentrada en un solo lugar, sin hojas de cálculo
                    paralelas ni trámites que se pierden en el camino.
                  </p>
                </Reveal>
              </div>

              <div className="border-t border-[rgba(255,255,255,0.12)]">
                {MODULOS.map((m, i) => (
                  <Reveal key={m.t} delay={i * 0.04}>
                    <article className="group/mod relative grid items-baseline gap-x-[clamp(16px,3vw,44px)] gap-y-1 border-b border-[rgba(255,255,255,0.09)] py-[clamp(24px,3vw,34px)] transition-colors duration-300 hover:bg-[rgba(123,144,255,0.05)] lg:grid-cols-[64px_minmax(0,1fr)_minmax(0,1.1fr)]">
                      <span className="font-display text-[clamp(1.4rem,2.4vw,2rem)] tabular-nums leading-none text-[rgba(244,246,255,0.22)] transition-colors duration-300 group-hover/mod:text-[#7B90FF]">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>{m.t}</h3>
                      <p className="max-w-[58ch] text-[rgba(244,246,255,0.62)]">{m.d}</p>
                    </article>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* ── 02 · Tu página web ───────────────────────────────────────── */}
          <section id="mi-web" className={`${SECCION} border-t border-[rgba(255,255,255,0.08)]`}>
            <div className={`${WRAP} grid items-center gap-[clamp(32px,5vw,72px)] lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]`}>
              <div>
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>02</p>
                  <h2 className={H2}>
                    <Linea>Tu página web</Linea>
                    <Linea delay={0.08}>conectada al CRM</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={`mt-6 ${LEAD}`}>
                    Cada asesor de Grupo JIRO cuenta con su propio sitio oficial para captar prospectos y cotizar
                    seguros. Los leads llegan a tu CRM, no a una bandeja perdida.
                  </p>
                </Reveal>
                <Reveal delay={0.12}>
                  <ol className="mt-[34px]">
                    {PASOS.map(([t, d], i) => (
                      <li
                        key={t}
                        className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-4 border-t border-[rgba(255,255,255,0.12)] py-[18px] last:border-b last:border-[rgba(255,255,255,0.12)]"
                      >
                        <span className="pt-0.5 text-[14px] tabular-nums text-[#7B90FF]">{i + 1}</span>
                        <div>
                          <b className="block text-[15.5px] font-medium tracking-[-0.012em]">{t}</b>
                          <span className="text-[15px] text-[rgba(244,246,255,0.62)]">{d}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </Reveal>
              </div>

              <Reveal delay={0.1}>
                <div
                  className="overflow-hidden rounded-[22px] border border-[rgba(255,255,255,0.12)] bg-[rgba(10,14,28,0.72)] backdrop-blur-xl shadow-[0_40px_90px_-45px_rgba(14,35,226,0.7)]"
                  role="img"
                  aria-label="Ejemplo de página web de agente"
                >
                  <div className="flex items-center gap-[9px] border-b border-[rgba(255,255,255,0.08)] px-[18px] py-3 text-[12.5px] text-[rgba(244,246,255,0.5)]">
                    <span className="h-[7px] w-[7px] rounded-full bg-[rgba(255,255,255,0.18)]" />
                    <span className="h-[7px] w-[7px] rounded-full bg-[rgba(255,255,255,0.18)]" />
                    <svg className="ml-1" width="11" height="13" viewBox="0 0 11 13" fill="none" aria-hidden="true">
                      <rect x="1" y="5.4" width="9" height="6.6" rx="1.4" stroke="#7B90FF" />
                      <path d="M3.2 5.4V3.6a2.3 2.3 0 014.6 0v1.8" stroke="#7B90FF" />
                    </svg>
                    agentedeseguros.website/tu-nombre
                  </div>
                  <div className="p-[clamp(24px,3vw,36px)]">
                    <p className="text-[13px] text-[rgba(244,246,255,0.44)]">Asesor de seguros certificado</p>
                    <h3 className="mt-3 font-display text-[clamp(1.45rem,2.5vw,2.1rem)] font-medium tracking-[-0.038em]">
                      Tu nombre, tu despacho
                    </h3>
                    <p className="mt-2.5 max-w-[44ch] text-[15px] text-[rgba(244,246,255,0.62)]">
                      Asesoría en seguros de auto, hogar, vida y gastos médicos, respaldada por Grupo JIRO.
                    </p>
                    <div className="mt-6">
                      {RAMOS.map((ramo) => (
                        <div
                          key={ramo}
                          className="flex items-center justify-between gap-3 border-t border-[rgba(255,255,255,0.08)] py-3.5 text-[15px] transition-colors duration-200 hover:bg-[rgba(123,144,255,0.06)]"
                        >
                          <span>{ramo}</span>
                          <span className="text-[13px] text-[#7B90FF]">Cotizar</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
                      <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL}>
                        Ver ejemplo en vivo
                        <FlechaSalida />
                      </Magnetico>
                      <a href="/login" className={QUILL}>
                        Configurar la mía
                        <FlechaSalida />
                      </a>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          {/* ── 03 · Herramientas ────────────────────────────────────────── */}
          <section id="herramientas" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>03</p>
                  <h2 className={H2}>
                    <Linea>Herramientas que acompañan</Linea>
                    <Linea delay={0.08}>al asesor y a su cliente</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    Tecnología móvil para tus clientes y formación continua para tu desarrollo profesional. Sin costo
                    para la fuerza de ventas de Grupo JIRO.
                  </p>
                </Reveal>
              </div>

              <div className="border-t border-[rgba(255,255,255,0.12)]">
                <Reveal>
                  <article className="grid items-center gap-[clamp(20px,4vw,56px)] border-b border-[rgba(255,255,255,0.09)] py-[clamp(30px,4vw,46px)] lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]">
                    <div className="flex items-center">
                      <span className="inline-flex items-center rounded-xl bg-white/92 px-4 py-3">
                        <img src={LOGO_SEGUWALLET} alt="Seguwallet" className="h-[46px] w-auto object-contain" />
                      </span>
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>
                        Seguwallet: la cartera digital de tus clientes
                      </h3>
                      <p className="mt-2.5 max-w-[62ch] text-[rgba(244,246,255,0.62)]">
                        Consultar pólizas, descargar recibos en PDF y reportar siniestros sin contraseñas: acceso con OTP
                        por WhatsApp.
                      </p>
                    </div>
                    <Magnetico href="https://seguwallet.mx" externo className={`${PILL_FANTASMA} lg:whitespace-nowrap`}>
                      Conocer Seguwallet
                      <FlechaSalida />
                    </Magnetico>
                  </article>
                </Reveal>

                <Reveal>
                  <article className="grid items-center gap-[clamp(20px,4vw,56px)] border-b border-[rgba(255,255,255,0.09)] py-[clamp(30px,4vw,46px)] lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]">
                    <div className="flex items-center">
                      <img src={LOGO_EDUCATION} alt="Seguros Education" className="h-[52px] w-auto object-contain" />
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.15rem,1.8vw,1.5rem)]`}>Academia y certificaciones</h3>
                      <p className="mt-2.5 max-w-[62ch] text-[rgba(244,246,255,0.62)]">
                        Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con
                        aseguradoras y diplomados universitarios con UTEL.
                      </p>
                    </div>
                    <Magnetico href="https://seguros.education" externo className={`${PILL_FANTASMA} lg:whitespace-nowrap`}>
                      Ir a Seguros Education
                      <FlechaSalida />
                    </Magnetico>
                  </article>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── 04 · Preguntas ───────────────────────────────────────────── */}
          <section id="faq" className={`${SECCION} border-t border-[rgba(255,255,255,0.08)]`}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>04</p>
                  <h2 className={H2}>
                    <Linea>Lo que preguntan</Linea>
                    <Linea delay={0.08}>antes de entrar</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>Si falta algo, la Mesa de Operaciones de Grupo JIRO lo resuelve por los canales oficiales.</p>
                </Reveal>
              </div>

              <div className="border-t border-[rgba(255,255,255,0.12)]">
                {PREGUNTAS.map((p, i) => (
                  <Reveal key={p.q}>
                    <details className="group border-b border-[rgba(255,255,255,0.09)] transition-colors duration-300 hover:bg-[rgba(123,144,255,0.05)]" open={i === 0}>
                      <summary
                        className={`flex cursor-pointer list-none items-start gap-6 py-[26px] text-[clamp(1.05rem,1.6vw,1.25rem)] font-medium tracking-[-0.02em] text-[#F4F6FF] [&::-webkit-details-marker]:hidden ${FOCUS}`}
                      >
                        {p.q}
                        <span className="relative ml-auto h-6 w-6 flex-none text-[rgba(244,246,255,0.44)] transition-colors group-open:text-[#7B90FF]">
                          <span className="absolute left-0 top-[11px] h-[1.5px] w-6 bg-current" aria-hidden="true" />
                          <span className="absolute left-[11px] top-0 h-6 w-[1.5px] bg-current transition-transform duration-200 group-open:scale-y-0" aria-hidden="true" />
                        </span>
                      </summary>
                      <div className="max-w-[68ch] pb-7 text-[rgba(244,246,255,0.62)]">
                        {p.a}
                        {p.conEnlace ? (
                          <>
                            {' '}
                            <a href="/login" className={`text-[#7B90FF] underline decoration-[rgba(123,144,255,0.4)] underline-offset-2 ${FOCUS}`}>
                              movi.digital/login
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

          {/* ── Cierre ───────────────────────────────────────────────────── */}
          <section className="relative overflow-hidden border-t border-[rgba(255,255,255,0.08)]">
            <div aria-hidden="true" className="landing-reticula pointer-events-none absolute -inset-24 opacity-60" style={RETICULA} />
            <div
              aria-hidden="true"
              className="landing-aurora pointer-events-none absolute left-1/2 top-1/2 h-[40rem] w-[40rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]"
              style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.42), transparent 70%)' }}
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-screen" style={{ ...GRANO, opacity: 0.14 }} />
            <div className={`${WRAP} relative grid items-end gap-[clamp(28px,5vw,72px)] py-[clamp(88px,11vw,150px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
              <Reveal>
                <MoviOfficialLogo className="mb-[34px] h-[36px] w-auto" fondoOscuro />
                <h2 className="max-w-[22ch] font-display text-[clamp(1.9rem,4vw,3.4rem)] font-medium leading-[1.02] tracking-[-0.035em] text-[#F4F6FF]">
                  <Linea>Haz crecer tu despacho</Linea>
                  <Linea delay={0.08}>con la tecnología de Grupo JIRO</Linea>
                </h2>
                <p className="mt-[22px] max-w-[56ch] text-[rgba(244,246,255,0.62)]">
                  Ingresa hoy a tu oficina virtual y aprovecha todas las herramientas disponibles.
                </p>
              </Reveal>
              <Reveal delay={0.1}>
                <Magnetico href="/login" className={`${PILL} px-7 py-[17px]`}>
                  Ingresar
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path d="M2 7h9M7.5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </Magnetico>
              </Reveal>
            </div>
          </section>
        </main>

        {/* ── Pie ───────────────────────────────────────────────────────── */}
        <footer className="border-t border-[rgba(255,255,255,0.08)] pb-10 pt-[clamp(52px,7vw,84px)]">
          <div className={WRAP}>
            <div className="grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <div className="flex items-center gap-3.5">
                  <MoviOfficialLogo className="h-[24px] w-auto" fondoOscuro />
                  <span className="h-4 w-px bg-[rgba(255,255,255,0.14)]" aria-hidden="true" />
                  <a href="https://www.grupojiro.com" target="_blank" rel="noopener noreferrer" className={FOCUS}>
                    <GrupoJiroLogo className="h-[20px] w-auto" />
                  </a>
                </div>
                <p className="mt-[18px] max-w-[46ch] text-[15px] text-[rgba(244,246,255,0.62)]">
                  <strong className="font-medium text-[#F4F6FF]">MOVI.Digital · Mi Oficina Virtual</strong> es la
                  plataforma de gestión operativa y comercial exclusiva de{' '}
                  <strong className="font-medium text-[#F4F6FF]">Grupo JIRO</strong> para su red de agentes de seguros.
                </p>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium">Módulos</h4>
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
                <h4 className="mb-4 font-display text-[15px] font-medium">Ecosistema</h4>
                <ul className="grid gap-[11px]">
                  <li>
                    <a href="/login" className={FOOT_LINK}>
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

            <div className="mt-[clamp(44px,6vw,68px)] flex flex-wrap justify-between gap-3 border-t border-[rgba(255,255,255,0.08)] pt-[26px] text-[14px] text-[rgba(244,246,255,0.44)]">
              <p className="m-0">© {ANIO} MOVI Digital · Grupo JIRO. Todos los derechos reservados.</p>
              <p className="m-0">
                Desarrollado por{' '}
                <a
                  href="https://mekate.mx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`font-medium text-[rgba(244,246,255,0.66)] transition-colors duration-200 hover:text-[#7B90FF] ${FOCUS}`}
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
