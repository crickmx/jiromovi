import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { AnimatePresence, animate, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`  (claro + dinámico)
   ───────────────────────────────────────────────────────────────────────────
   Mismo copy, mismas ligas y mismos logos oficiales. El registro: versión clara
   premium con bandas de color, movimiento constante, ilustración propia y
   maquetas REALES de la plataforma — no capturas de stock ni cifras inventadas:
   folios, estados, ramos, aseguradoras y quincenas del dominio.

   Reglas del sitio que NO se tocan (feedback del usuario):
     · sin píldora de eyebrow sobre cada titular —hay UNA, en el hero, con un
       hecho—; sin rótulos en mayúsculas espaciadas fuera de la marquesina, que
       es una banda de texto y no un rótulo de sección;
     · sin una palabra de color dentro del titular;
     · sin rejillas de tarjetas iguales con icono arriba;
     · logos oficiales sin redibujar ni recolorear.

   Color: la clase `accent` de Tailwind NO sirve (resuelve a #164281, el de la
   interfaz). El azul MOVI va literal (#0E23E2) y su tinte (#EDF0FF) para las
   bandas de color.

   Tailwind: las clases se escriben literales; nada armado por interpolación en
   runtime, porque el escáner lee el texto fuente y no lo genera.

   Movimiento: transform/opacity, con `prefers-reduced-motion` apagando
   marquesina, auroras, retícula, latidos, flotantes y foco. El contenido NUNCA
   depende de JS para verse: la clase `landing-anim` la pone JS al montar y hay
   red de seguridad por tiempo.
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
const ENT = 'max-w-[60ch] text-[#4A5060]';

const EASE: [number, number, number, number] = [0.2, 0.7, 0.3, 1];

const LOGO_SEGUWALLET = '/seguwallet-logo.png';
const LOGO_EDUCATION = '/movirecurso_11.png';

const SOMBRA_PANEL = 'shadow-[0_1px_2px_rgba(11,15,26,0.04),0_34px_70px_-40px_rgba(11,15,26,0.45)]';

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

/** `#root` es `height:100vh; overflow:hidden`: sin `public-page` la página NO se
 *  desplaza. En movi.digital la pone `PublicPageClass`, pero la landing también
 *  se monta en beta y en las vistas de diseño. */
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

function Contador({ valor, sufijo = '', className }: { valor: number; sufijo?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = `${valor}${sufijo}`;
      return;
    }
    const ctrl = animate(0, valor, {
      duration: 1.3,
      ease: EASE,
      onUpdate: (v) => {
        el.textContent = `${Math.round(v)}${sufijo}`;
      },
    });
    return () => ctrl.stop();
  }, [valor, sufijo, reduce]);
  return (
    <span ref={ref} className={className}>
      0{sufijo}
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

/* ── Maquetas de la plataforma (datos del dominio) ────────────────────────── */

const TRAMITES = [
  { t: 'Emisión · Auto cobertura amplia', folio: 'TR-8821 · Plan anual', estado: 'Póliza emitida', tono: '#12A150' },
  { t: 'Endoso · Aumento de suma asegurada', folio: 'TR-8822 · Flotillas', estado: 'En revisión de operaciones', tono: '#C2760A' },
  { t: 'Cotización · Gastos médicos mayores', folio: 'TR-8823 · Plan familiar', estado: 'Cotización lista', tono: '#0E23E2' },
];

const AVISO = { cliente: 'María Elena Torres', ramo: 'Seguro de auto', hora: '09:41' };

function MockTramites() {
  const [vivo, setVivo] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setVivo((v) => (v + 1) % TRAMITES.length), 2600);
    return () => clearInterval(id);
  }, []);

  return (
    <div className={`overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white ${SOMBRA_PANEL}`}>
      <div className="flex items-center gap-[9px] border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3.5">
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        <span className="ml-2 hidden text-[12.5px] text-[#6C7280] sm:inline">movi.digital · Mi Oficina Virtual</span>
        <span className="ml-auto flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-[#6C7280]">
          <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#12A150]" aria-hidden="true" />
          En vivo
        </span>
      </div>

      <div className="flex items-baseline gap-3 px-5 pb-1.5 pt-5">
        <p className="text-[15.5px] font-medium tracking-[-0.01em] text-[#0B0F1A]">Mesa de Control de Trámites</p>
        <span className="ml-auto text-[13px] tabular-nums text-[#6C7280]">
          <Contador valor={14} /> en curso
        </span>
      </div>

      <ul>
        {TRAMITES.map((f, i) => (
          <li
            key={f.folio}
            className={`grid grid-cols-1 gap-y-1 border-t border-[#EEEEE9] px-5 py-[17px] transition-colors duration-700 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-[18px] ${vivo === i ? 'bg-[#EDF0FF]' : 'bg-white'}`}
          >
            <div>
              <p className="text-[15px] font-medium tracking-[-0.008em] text-[#0B0F1A]">{f.t}</p>
              <p className="mt-1 text-[13px] tabular-nums text-[#6C7280]">Folio {f.folio}</p>
            </div>
            <span className="flex items-center gap-[7px] pt-[3px] text-[12.5px] text-[#4A5060] sm:whitespace-nowrap">
              <i className="block h-1.5 w-1.5 rounded-full" style={{ background: f.tono }} aria-hidden="true" />
              {f.estado}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-2.5 border-t border-[#EEEEE9] px-5 pb-5 pt-4 text-[12.5px] text-[#6C7280]">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 1v12M1 7h12" stroke="#0E23E2" strokeWidth="1.3" />
        </svg>
        Avisos automáticos por WhatsApp y correo en cada cambio de estado
      </div>
    </div>
  );
}

const CARTERA = [
  { n: 'María Elena Torres', r: 'Auto · GNP', v: 'Renueva 14 feb', tono: '#12A150' },
  { n: 'Jorge Amaya Ruiz', r: 'Vida y ahorro · Zurich', v: 'Renueva 02 mar', tono: '#C2760A' },
  { n: 'Flotillas Altamirano', r: '5 unidades · Quálitas', v: 'Endoso en curso', tono: '#0E23E2' },
  { n: 'Lucía Ferrer Nava', r: 'Gastos médicos · Bupa', v: 'Cita 19 feb', tono: '#6C7280' },
];

function MockCRM() {
  return (
    <div className={`overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white ${SOMBRA_PANEL}`}>
      <div className="flex items-center gap-3 border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3.5">
        <span className="text-[12.5px] text-[#6C7280]">Mi CRM · cartera</span>
        <span className="ml-auto flex items-center gap-2 text-[12.5px] text-[#6C7280]">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
            <circle cx="6.5" cy="6.5" r="5" stroke="#6C7280" strokeWidth="1.2" />
            <path d="M9.5 9.5l2 2" stroke="#6C7280" strokeWidth="1.2" />
          </svg>
          Buscar cliente
        </span>
      </div>
      <ul>
        {CARTERA.map((c) => (
          <li key={c.n} className="flex items-center gap-3.5 border-b border-[#EEEEE9] px-[18px] py-[15px] transition-colors duration-200 last:border-b-0 hover:bg-[#F7F8FF]">
            <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-[#EDF0FF] font-display text-[13px] font-medium text-[#0E23E2]">
              {c.n.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14.5px] font-medium tracking-[-0.01em] text-[#0B0F1A]">{c.n}</p>
              <p className="truncate text-[12.5px] text-[#6C7280]">{c.r}</p>
            </div>
            <span className="ml-auto flex flex-none items-center gap-[7px] text-[12.5px] text-[#4A5060]">
              <i className="block h-1.5 w-1.5 rounded-full" style={{ background: c.tono }} aria-hidden="true" />
              {c.v}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const QUINCENAS = [62, 78, 54, 88, 71, 96, 64, 82];
const ETIQUETAS_Q = ['Q1 ene', 'Q2 ene', 'Q1 feb', 'Q2 feb', 'Q1 mar', 'Q2 mar', 'Q1 abr', 'Q2 abr'];

function MockProduccion() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [dentro, setDentro] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (e) => {
        if (e[0].isIntersecting) {
          setDentro(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white ${SOMBRA_PANEL}`}>
      <div className="border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3.5 text-[13px] text-[#6C7280]">
        Central de Producción · comisiones por quincena
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 px-5 pt-5">
        <p className="font-display text-[clamp(1.6rem,3vw,2.2rem)] font-medium tabular-nums tracking-[-0.03em] text-[#0B0F1A]">
          $<Contador valor={34280} />
        </p>
        <span className="text-[13px] text-[#6C7280]">MXN pagados este año · cifra de ejemplo</span>
      </div>
      <div className="flex h-[168px] items-end gap-[6px] px-5 pb-4 pt-6" aria-hidden="true">
        {QUINCENAS.map((v, i) => (
          <div key={ETIQUETAS_Q[i]} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
            <motion.span
              className="block w-full rounded-t-[5px] bg-[#0E23E2]"
              initial={false}
              animate={reduce ? { height: `${v}%` } : { height: dentro ? `${v}%` : '4%' }}
              transition={{ duration: 0.8, delay: i * 0.06, ease: EASE }}
              style={{ minHeight: 6 }}
            />
            <span className="whitespace-nowrap text-[10.5px] tabular-nums text-[#6C7280]">{ETIQUETAS_Q[i].split(' ')[0]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MockAviso() {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="w-full max-w-[330px] rounded-2xl border border-[#E6E6E1] bg-white p-4 shadow-[0_18px_50px_-24px_rgba(11,15,26,0.5)]"
      initial={false}
      animate={reduce ? { opacity: 1, y: 0 } : { opacity: [0, 1, 1], y: [14, 0, 0] }}
      transition={{ duration: 1.1, times: [0, 0.35, 1], delay: 0.8, ease: EASE }}
    >
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#12A150]/15 text-[#12A150]">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
            <rect x="1.6" y="3" width="11.8" height="9" rx="2" stroke="currentColor" strokeWidth="1.3" />
            <path d="M2.4 4.2l5.1 3.6 5.1-3.6" stroke="currentColor" strokeWidth="1.3" />
          </svg>
        </span>
        <div>
          <p className="text-[13.5px] font-medium text-[#0B0F1A]">Aviso por WhatsApp</p>
          <p className="text-[12px] text-[#6C7280]">{AVISO.hora} · automático</p>
        </div>
      </div>
      <p className="mt-3 text-[13.5px] leading-[1.45] text-[#4A5060]">
        <b className="font-medium text-[#0B0F1A]">{AVISO.cliente}</b> cotizó un {AVISO.ramo.toLowerCase()} en tu página. Entró a tu CRM.
      </p>
      <div className="mt-3 flex items-center gap-2 border-t border-[#EEEEE9] pt-3 text-[12.5px] text-[#0E23E2]">
        Ver el prospecto <FlechaSalida />
      </div>
    </motion.div>
  );
}

const RAMOS_WEB = ['Seguro de auto', 'Hogar / casa', 'Vida y ahorro'];

function MockWeb() {
  return (
    <div className={`overflow-hidden rounded-[22px] border border-[#E6E6E1] bg-white ${SOMBRA_PANEL}`}>
      <div className="flex items-center gap-[9px] border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        <svg className="ml-1" width="11" height="13" viewBox="0 0 11 13" fill="none" aria-hidden="true">
          <rect x="1" y="5.4" width="9" height="6.6" rx="1.4" stroke="#6C7280" />
          <path d="M3.2 5.4V3.6a2.3 2.3 0 014.6 0v1.8" stroke="#6C7280" />
        </svg>
        agentedeseguros.website/maria-torres
      </div>
      <div className="p-[clamp(22px,3vw,34px)]">
        <p className="text-[12.5px] text-[#6C7280]">Asesor de seguros certificado</p>
        <h3 className="mt-2.5 font-display text-[clamp(1.4rem,2.4vw,1.95rem)] font-medium tracking-[-0.038em] text-[#0B0F1A]">
          María Elena Torres
        </h3>
        <p className="mt-2 max-w-[42ch] text-[14.5px] text-[#4A5060]">
          Asesoría en seguros de auto, hogar, vida y gastos médicos, respaldada por Grupo JIRO.
        </p>
        <div className="mt-5">
          {RAMOS_WEB.map((ramo) => (
            <div key={ramo} className="flex items-center justify-between gap-3 border-t border-[#EEEEE9] py-3 text-[14.5px] text-[#0B0F1A]">
              <span>{ramo}</span>
              <span className="text-[12.5px] font-medium text-[#0E23E2]">Cotizar</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const POLIZAS_WALLET = [
  ['Auto · GNP', 'Vigente · 14 feb 27'],
  ['Vida y ahorro · Zurich', 'Vigente · 02 mar 27'],
  ['Gastos médicos · Bupa', 'Recibo por pagar'],
];

function MockSeguwallet() {
  return (
    <div className="mx-auto w-full max-w-[262px] rounded-[34px] border border-[#E6E6E1] bg-white p-3 shadow-[0_1px_2px_rgba(11,15,26,0.05),0_30px_60px_-32px_rgba(11,15,26,0.5)]">
      <div className="overflow-hidden rounded-[26px] bg-[#0B0F1A]">
        <div className="flex items-center justify-between px-4 pb-3 pt-4 text-[11px] text-white/60">
          <span>Seguwallet</span>
          <span className="tabular-nums">9:41</span>
        </div>
        <div className="px-4">
          <p className="text-[13px] text-white/60">Tus pólizas</p>
          <div className="mt-3 space-y-2.5">
            {POLIZAS_WALLET.map(([t, s]) => (
              <div key={t} className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-3">
                <p className="text-[13px] font-medium text-white">{t}</p>
                <p className="mt-0.5 text-[11.5px] text-white/55">{s}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-xl bg-[#0E23E2] px-3.5 py-3 text-center text-[12.5px] font-medium text-white">
            Reportar siniestro
          </div>
          <p className="pb-5 pt-3 text-center text-[10.5px] text-white/45">Acceso con OTP por WhatsApp</p>
        </div>
      </div>
    </div>
  );
}

const AVANCE_CURSOS: [string, number][] = [
  ['Simulador Cédula A · CNSF', 78],
  ['Certificación con aseguradora', 45],
  ['Diplomado UTEL · módulo 2', 12],
];

function MockEducation() {
  return (
    <div className="overflow-hidden rounded-[18px] border border-[#D8DEFA] bg-white">
      <div className="flex items-center gap-3 border-b border-[#EEEEE9] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
        Campus virtual · mi avance
      </div>
      <div className="p-[18px]">
        {AVANCE_CURSOS.map(([t, valor], i) => (
          <div key={t} className="border-t border-[#EEEEE9] py-3 first:border-t-0 first:pt-0">
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="text-[#0B0F1A]">{t}</span>
              <span className="tabular-nums text-[#0E23E2]">{valor}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EDF0FF]">
              <motion.span
                className="block h-full rounded-full bg-[#0E23E2]"
                initial={false}
                animate={{ width: `${valor}%` }}
                transition={{ duration: 1, delay: i * 0.1, ease: EASE }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Ilustración propia: el recorrido de un trámite ───────────────────────── */

const FLUJO = [
  { t: 'El cliente cotiza', d: 'En tu página o con tu enlace', icono: 'cotiza' },
  { t: 'Mesa de Operaciones', d: 'Grupo JIRO revisa y emite', icono: 'mesa' },
  { t: 'Póliza emitida', d: 'Con endosos y cancelaciones', icono: 'poliza' },
  { t: 'Comisión registrada', d: 'En tu Central de Producción', icono: 'comision' },
];

function IconoFlujo({ tipo }: { tipo: string }) {
  const clases = 'h-6 w-6';
  if (tipo === 'cotiza')
    return (
      <svg className={clases} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="3" width="16" height="18" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  if (tipo === 'mesa')
    return (
      <svg className={clases} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3 9l9-5 9 5v3H3V9z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M6 12v7M12 12v7M18 12v7M4 21h16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  if (tipo === 'poliza')
    return (
      <svg className={clases} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3l7 3v5.5c0 4.2-2.9 7.6-7 9.5-4.1-1.9-7-5.3-7-9.5V6l7-3z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M9 12l2.2 2.2L15.5 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg className={clases} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 7.5v5l3 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function FlujoIlustracion() {
  const reduce = useReducedMotion();
  const [paso, setPaso] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => setPaso((p) => (p + 1) % (FLUJO.length + 1)), 1100);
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
          transition={{ duration: 0.9, ease: EASE }}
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
              <IconoFlujo tipo={f.icono} />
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

const MODULOS = [
  { t: 'Control de Trámites', d: 'Cotizaciones, emisiones, cancelaciones y endosos con asignación directa al equipo de operaciones de Grupo JIRO.' },
  { t: 'Mi CRM integrado', d: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.' },
  { t: 'Central de Producción', d: 'Tus comisiones quincenales, recibos cobrados y bonos, con claridad y exactitud.' },
  { t: 'Notificaciones en vivo', d: 'Avisos automáticos por WhatsApp y correo a tus clientes cuando su póliza o su recibo cambia de estado.' },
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
  const [moduloActivo, setModuloActivo] = useState(0);

  const { scrollYProgress } = useScroll();
  const progreso = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.3 });

  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceHero } = useScroll({ target: heroRef, offset: ['start end', 'end start'] });
  const tiltX = useTransform(avanceHero, [0, 0.5, 1], [8, 0, -5]);
  const tiltY = useTransform(avanceHero, [0, 0.5, 1], [12, 0, -9]);
  const escala = useTransform(avanceHero, [0, 0.5, 1], [0.97, 1, 0.99]);

  const maqueta = moduloActivo % 3;

  return (
    <>
      <Helmet>
        <title>MOVI Digital · Mi Oficina Virtual | Grupo JIRO</title>
        <meta name="description" content="MOVI Digital es la plataforma exclusiva de gestión para agentes de seguros de Grupo JIRO. Control de trámites, CRM, comisiones, tu web personalizada y notificaciones." />
        <meta name="keywords" content="MOVI Digital, Mi Oficina Virtual, Grupo JIRO, agentes de seguros, CRM para agentes, control de tramites, comisiones seguros, Seguwallet, Seguros Education" />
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
        .landing-foco{background:radial-gradient(520px circle at var(--foco-x,50%) var(--foco-y,30%),rgba(14,35,226,0.09),transparent 62%)}
        @media (prefers-reduced-motion:reduce){
          .landing-marquesina-track,.landing-aurora,.landing-aurora-2,.landing-reticula,.landing-latido,.landing-flota,.landing-flota-2{animation:none}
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
              <nav
                className="absolute left-0 right-0 top-full grid border-t border-[#E6E6E1] bg-[#F7F7F5] px-[clamp(20px,5vw,64px)] pb-[18px] pt-2"
                aria-label="Secciones"
              >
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
          {/* ── Hero ─────────────────────────────────────────────────────── */}
          <section id="inicio" className="relative overflow-hidden pb-[clamp(56px,7vw,96px)] pt-[clamp(44px,6vw,92px)]">
            <div aria-hidden="true" className="landing-reticula pointer-events-none absolute -inset-24 opacity-80" style={RETICULA} />
            <div
              aria-hidden="true"
              className="landing-aurora pointer-events-none absolute -left-40 top-[-16rem] h-[42rem] w-[42rem] rounded-full blur-[120px]"
              style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.16), transparent 70%)' }}
            />
            <div
              aria-hidden="true"
              className="landing-aurora-2 pointer-events-none absolute -right-32 top-40 h-[34rem] w-[34rem] rounded-full blur-[130px]"
              style={{ background: 'radial-gradient(closest-side, rgba(123,144,255,0.22), transparent 70%)' }}
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-multiply" style={{ ...GRANO, opacity: 0.28 }} />

            <div className={`${WRAP} relative grid items-center gap-[clamp(36px,5vw,84px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)]`}>
              <div>
                <Reveal>
                  <span className="inline-flex items-center gap-2.5 rounded-full border border-[#D8DEFA] bg-white px-3.5 py-2 text-[13px] font-medium text-[#2A3AA8] shadow-[0_1px_2px_rgba(11,15,26,0.04)]">
                    <i className="landing-latido block h-1.5 w-1.5 rounded-full bg-[#0E23E2]" aria-hidden="true" />
                    Plataforma oficial de Grupo JIRO
                  </span>
                </Reveal>

                <h1 className="mt-7 font-display text-[clamp(2.6rem,6.3vw,5.1rem)] font-medium leading-[0.98] tracking-[-0.045em] text-[#0B0F1A]">
                  <Linea>Toda tu operación</Linea>
                  <Linea delay={0.08}>de seguros,</Linea>
                  <Linea delay={0.16}>en un solo lugar.</Linea>
                </h1>

                <Reveal delay={0.2}>
                  <p className={`mt-[26px] ${LEAD}`}>
                    Controla tus trámites en vivo, atiende prospectos en tu CRM, consulta tus comisiones y haz crecer tu cartera con tu propia página web profesional.
                  </p>
                </Reveal>

                <Reveal delay={0.26}>
                  <div className="mt-[38px] flex flex-wrap items-center gap-x-6 gap-y-4">
                    <Magnetico href="/login" className={PILL}>
                      Ingresar a mi oficina <Flecha />
                    </Magnetico>
                    <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL_FANTASMA}>
                      Ver una página de agente <FlechaSalida />
                    </Magnetico>
                  </div>
                </Reveal>

                <Reveal delay={0.32}>
                  <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-[#E6E6E1] pt-6 text-[13.5px] text-[#6C7280]">
                    <span className="flex items-center gap-2">
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                        <circle cx="7.5" cy="7.5" r="6.5" stroke="#12A150" strokeWidth="1.3" />
                        <path d="M4.6 7.6l2 2 3.8-4" stroke="#12A150" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                      Emisión en línea
                    </span>
                    <span className="flex items-center gap-2">
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                        <circle cx="7.5" cy="7.5" r="6.5" stroke="#0E23E2" strokeWidth="1.3" />
                        <path d="M7.5 4.5v3.4l2.2 1.6" stroke="#0E23E2" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                      Avisos en tiempo real
                    </span>
                    <span className="flex items-center gap-2">
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                        <rect x="1.6" y="3.4" width="11.8" height="8.6" rx="2" stroke="#0E23E2" strokeWidth="1.3" />
                        <path d="M2.4 4.4l5.1 3.6 5.1-3.6" stroke="#0E23E2" strokeWidth="1.3" />
                      </svg>
                      Correo y WhatsApp
                    </span>
                  </div>
                </Reveal>
              </div>

              {/* Maqueta con inclinación + aviso flotante */}
              <div ref={heroRef} className="relative">
                <Reveal delay={0.1}>
                  <motion.div style={reduce ? undefined : { rotateX: tiltX, rotateY: tiltY, scale: escala, transformStyle: 'preserve-3d' }}>
                    <MockTramites />
                  </motion.div>
                </Reveal>
                <div className="pointer-events-none absolute -left-2 -bottom-16 hidden sm:block lg:-left-12 lg:-bottom-20">
                  <MockAviso />
                </div>
                <div
                  aria-hidden="true"
                  className="landing-flota pointer-events-none absolute -right-9 -top-8 hidden h-14 w-14 place-items-center rounded-2xl border border-[#D8DEFA] bg-white/80 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm lg:grid"
                >
                  <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
                    <path d="M3 13l8-9 8 9v6H3v-6z" stroke="#0E23E2" strokeWidth="1.4" strokeLinejoin="round" />
                  </svg>
                </div>
                <div
                  aria-hidden="true"
                  className="landing-flota-2 pointer-events-none absolute -left-6 top-16 hidden h-11 w-11 place-items-center rounded-full border border-[#D8DEFA] bg-white/80 shadow-[0_16px_40px_-20px_rgba(14,35,226,0.6)] backdrop-blur-sm lg:grid"
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <circle cx="9" cy="9" r="6.5" stroke="#0E23E2" strokeWidth="1.4" />
                    <path d="M9 5.6v3.6l2.4 1.8" stroke="#0E23E2" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
            </div>
          </section>

          {/* ── Marquesina (banda azul) ──────────────────────────────────── */}
          <div className="landing-marquesina relative overflow-hidden bg-[#0E23E2] py-5">
            <div className="landing-marquesina-track flex w-max items-center">
              {[0, 1].map((copia) => (
                <div key={copia} className="flex items-center" aria-hidden={copia === 1}>
                  {MARQUESINA.map((m) => (
                    <span key={`${copia}-${m}`} className="flex items-center whitespace-nowrap">
                      <span className="px-6 font-display text-[clamp(1rem,1.9vw,1.5rem)] font-medium tracking-[-0.02em] text-white">{m}</span>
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
                  <div className="border-t border-[#E1E1DB] pt-6 transition-colors duration-300 hover:border-[#0E23E2]">
                    <p className="text-[14.5px] font-medium tracking-[-0.01em] text-[#0B0F1A]">{c.t}</p>
                    <p className="mt-2 text-[15px] text-[#4A5060]">{c.d}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          {/* ── Cómo funciona (banda de color + ilustración propia) ──────── */}
          <section className="border-y border-[#E1E1DB] bg-[#EDF0FF]">
            <div className={`${WRAP} ${SECCION}`}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <h2 className={H2}>
                    <Linea>De la cotización</Linea>
                    <Linea delay={0.08}>a tu comisión, sin</Linea>
                    <Linea delay={0.16}>perseguir a nadie</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    Un trámite recorre cuatro pasos y en cada uno la plataforma avisa, registra y respalda. Tú ves el estado en tu oficina virtual; tu cliente recibe el aviso por WhatsApp.
                  </p>
                </Reveal>
              </div>
              <Reveal delay={0.1}>
                <FlujoIlustracion />
              </Reveal>
            </div>
          </section>

          {/* ── 01 · Módulos (la maqueta cambia al pasar el cursor) ──────── */}
          <section id="modulos" className={SECCION}>
            <div className={WRAP}>
              <div className="mb-[clamp(40px,5vw,64px)] grid items-end gap-[clamp(24px,5vw,72px)] lg:grid-cols-2">
                <Reveal>
                  <p className={`mb-[18px] ${IDX}`}>01</p>
                  <h2 className={H2}>
                    <Linea>Todo lo que haces en el</Linea>
                    <Linea delay={0.08}>día, resuelto en tu</Linea>
                    <Linea delay={0.16}>oficina virtual</Linea>
                  </h2>
                </Reveal>
                <Reveal delay={0.08}>
                  <p className={ENT}>
                    La fuerza comercial y operativa de Grupo JIRO concentrada en un solo lugar, sin hojas de cálculo paralelas ni trámites que se pierden en el camino. Pasa el cursor por cada módulo para ver su pantalla.
                  </p>
                </Reveal>
              </div>

              <div className="grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:items-start">
                <div className="border-t border-[#E1E1DB]">
                  {MODULOS.map((m, i) => (
                    <Reveal key={m.t} delay={i * 0.04}>
                      <button
                        type="button"
                        onMouseEnter={() => setModuloActivo(i)}
                        onFocus={() => setModuloActivo(i)}
                        onClick={() => setModuloActivo(i)}
                        aria-pressed={moduloActivo === i}
                        className={`group/mod grid w-full grid-cols-[44px_minmax(0,1fr)] items-baseline gap-x-4 border-b border-[#E8E8E3] py-[22px] text-left transition-colors duration-300 lg:grid-cols-[56px_minmax(0,1fr)] lg:gap-x-6 ${
                          moduloActivo === i ? 'bg-[#EDF0FF]' : 'hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <span
                          className={`font-display text-[clamp(1.2rem,2vw,1.6rem)] tabular-nums leading-none transition-colors duration-300 ${
                            moduloActivo === i ? 'text-[#0E23E2]' : 'text-[#C9C9C1]'
                          }`}
                        >
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="block">
                          <span
                            className={`block text-[clamp(1.05rem,1.5vw,1.25rem)] font-medium tracking-[-0.02em] transition-colors duration-300 ${
                              moduloActivo === i ? 'text-[#0E23E2]' : 'text-[#0B0F1A]'
                            }`}
                          >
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
                    <div className="relative">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={maqueta}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.35, ease: EASE }}
                        >
                          {maqueta === 0 ? <MockTramites /> : maqueta === 1 ? <MockCRM /> : <MockProduccion />}
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </Reveal>
                  <Reveal delay={0.16}>
                    <p className="mt-5 text-[13px] text-[#6C7280]">
                      Pantallas de ejemplo con datos del dominio: folios, ramos, aseguradoras y quincenas del sistema.
                    </p>
                  </Reveal>
                </div>
              </div>
            </div>
          </section>

          {/* ── 02 · Tu página web ───────────────────────────────────────── */}
          <section id="mi-web" className={`${SECCION} border-y border-[#E1E1DB] bg-white`}>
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
                    Cada asesor de Grupo JIRO cuenta con su propio sitio oficial para captar prospectos y cotizar seguros. Los leads llegan a tu CRM, no a una bandeja perdida.
                  </p>
                </Reveal>
                <Reveal delay={0.12}>
                  <ol className="mt-[34px]">
                    {PASOS.map(([t, d], i) => (
                      <li key={t} className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-4 border-t border-[#E8E8E3] py-[18px] last:border-b last:border-[#E8E8E3]">
                        <span className="pt-0.5 text-[14px] tabular-nums text-[#0E23E2]">{i + 1}</span>
                        <div>
                          <b className="block text-[15.5px] font-medium tracking-[-0.012em] text-[#0B0F1A]">{t}</b>
                          <span className="text-[15px] text-[#4A5060]">{d}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </Reveal>
                <Reveal delay={0.16}>
                  <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                    <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={PILL}>
                      Ver ejemplo en vivo <FlechaSalida />
                    </Magnetico>
                    <a href="/login" className={QUILL}>
                      Configurar la mía <FlechaSalida />
                    </a>
                  </div>
                </Reveal>
              </div>

              <Reveal delay={0.1}>
                <div className="relative">
                  <MockWeb />
                  <div className="pointer-events-none absolute -bottom-14 right-0 hidden sm:block">
                    <MockAviso />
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
                    Tecnología móvil para tus clientes y formación continua para tu desarrollo profesional. Sin costo para la fuerza de ventas de Grupo JIRO.
                  </p>
                </Reveal>
              </div>

              <div className="grid gap-[clamp(28px,4vw,56px)] lg:grid-cols-2">
                <Reveal>
                  <div className="flex h-full flex-col gap-8 rounded-[24px] border border-[#E6E6E1] bg-white p-[clamp(24px,3vw,36px)]">
                    <div className="flex items-center">
                      <img src={LOGO_SEGUWALLET} alt="Seguwallet" className="h-[54px] w-auto object-contain" />
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.2rem,1.9vw,1.6rem)]`}>Seguwallet: la cartera digital de tus clientes</h3>
                      <p className="mt-3 max-w-[52ch] text-[15px] text-[#4A5060]">
                        Tus clientes consultan pólizas, descargan recibos en PDF y reportan siniestros sin contraseñas: acceso con OTP por WhatsApp.
                      </p>
                    </div>
                    <div className="mt-auto">
                      <MockSeguwallet />
                    </div>
                    <div>
                      <Magnetico href="https://seguwallet.mx" externo className={PILL_FANTASMA}>
                        Conocer Seguwallet <FlechaSalida />
                      </Magnetico>
                    </div>
                  </div>
                </Reveal>

                <Reveal delay={0.08}>
                  <div className="flex h-full flex-col gap-8 rounded-[24px] border border-[#D8DEFA] bg-[#EDF0FF] p-[clamp(24px,3vw,36px)]">
                    <div className="flex items-center">
                      <img src={LOGO_EDUCATION} alt="Seguros Education" className="h-[52px] w-auto object-contain" />
                    </div>
                    <div>
                      <h3 className={`${H3} text-[clamp(1.2rem,1.9vw,1.6rem)]`}>Seguros Education: academia y certificaciones</h3>
                      <p className="mt-3 max-w-[52ch] text-[15px] text-[#4A5060]">
                        Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con aseguradoras y diplomados universitarios con UTEL.
                      </p>
                    </div>
                    <div className="mt-auto">
                      <MockEducation />
                    </div>
                    <div>
                      <Magnetico href="https://seguros.education" externo className={PILL}>
                        Ir a Seguros Education <FlechaSalida />
                      </Magnetico>
                    </div>
                  </div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── 04 · Preguntas ───────────────────────────────────────────── */}
          <section id="faq" className={`${SECCION} border-t border-[#E1E1DB]`}>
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
          <section className="relative overflow-hidden bg-[#070C1C]">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-40" style={RETICULA} />
            <div
              aria-hidden="true"
              className="landing-aurora pointer-events-none absolute left-1/2 top-1/2 h-[38rem] w-[38rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]"
              style={{ background: 'radial-gradient(closest-side, rgba(14,35,226,0.55), transparent 70%)' }}
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-screen" style={{ ...GRANO, opacity: 0.14 }} />
            <div className={`${WRAP} relative grid items-end gap-[clamp(28px,5vw,72px)] py-[clamp(88px,11vw,150px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
              <Reveal>
                <MoviOfficialLogo className="mb-[34px] h-[36px] w-auto" fondoOscuro />
                <h2 className="max-w-[24ch] font-display text-[clamp(1.9rem,4vw,3.4rem)] font-medium leading-[1.03] tracking-[-0.035em] text-white">
                  <Linea>Haz crecer tu despacho</Linea>
                  <Linea delay={0.08}>con la tecnología de Grupo JIRO</Linea>
                </h2>
                <p className="mt-[22px] max-w-[56ch] text-[rgba(244,246,255,0.66)]">
                  Ingresa hoy a tu oficina virtual y aprovecha todas las herramientas disponibles.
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
                  <strong className="font-medium text-[#0B0F1A]">MOVI.Digital · Mi Oficina Virtual</strong> es la plataforma de gestión operativa y comercial exclusiva de{' '}
                  <strong className="font-medium text-[#0B0F1A]">Grupo JIRO</strong> para su red de agentes de seguros.
                </p>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[15px] font-medium text-[#0B0F1A]">Módulos</h4>
                <ul className="grid gap-[11px]">
                  {([['Control de Trámites', '#modulos'], ['Mi CRM de Asesor', '#modulos'], ['Central de Producción', '#modulos'], ['Mi Página Web', '#mi-web']] as [string, string][]).map(([t, h]) => (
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
