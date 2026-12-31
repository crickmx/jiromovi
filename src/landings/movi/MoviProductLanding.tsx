import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';
import { ambiente, color, degradado, espacio, foco, focoClaro, motion as tok, radio, sombra, tipografia, variantes } from './tokens';

/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — home público de `movi.digital`  (rediseño premium)
   ───────────────────────────────────────────────────────────────────────────
   CONTENIDO: sin cambios. Titulares, módulos, FAQ y pie salen de
   `https://movi.digital/` en vivo; los datos que se ven en las mini-interfaces
   son los de las capturas oficiales de la app (`store/movi/capturas/`) y lo
   ilustrativo va etiquetado como ejemplo. Nada inventado.

   DISEÑO: sistema de tokens en `./tokens.ts`. La dirección es la del brief:
   producto como protagonista, bento editorial en lugar de rejilla repetida,
   narrativa durante el scroll, lenguaje gráfico propio (olas, mallas de puntos,
   órbitas, líneas de conexión) y un sistema de movimiento consistente. Sin
   personajes y sin cambiar textos, rutas ni logotipos.

   MOTOR DE ANIMACIÓN: uno solo. El brief lista GSAP, Motion, Lenis, Magic UI,
   Aceternity… y pide no duplicar motores: `motion` (framer-motion) ya está en el
   proyecto y con `transform`/`opacity` cubre scroll-driven, layout, springs y
   keyframes, así que no se instaló ninguna dependencia nueva. El scroll suave no
   se fuerza (Lenis): el desplazamiento nativo se conserva para no secuestrarlo.

   Tailwind: clases literales; los tokens de color/medida entran por `style`.
   ═══════════════════════════════════════════════════════════════════════════ */

const ANIO = new Date().getFullYear();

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
      { rootMargin: '0px 0px -6% 0px', threshold: 0.06 },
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
    document.body.style.backgroundColor = color.lienzo;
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

/* ── Piezas base ──────────────────────────────────────────────────────────── */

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

/* ── Lenguaje gráfico propio ──────────────────────────────────────────────── */

/** Malla de puntos: fondo de profundidad, muy sutil, en SVG. */
function MallaPuntos({ className, color: c = 'rgba(255,255,255,0.5)' }: { className?: string; color?: string }) {
  const ids = 'malla-' + c.replace(/[^a-z0-9]/gi, '');
  return (
    <svg className={className} aria-hidden="true">
      <defs>
        <pattern id={ids} width="34" height="34" patternUnits="userSpaceOnUse">
          <circle cx="1.6" cy="1.6" r="1.6" fill={c} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${ids})`} />
    </svg>
  );
}

/** Órbitas: anillos concéntricos con un punto recorriendo. */
function Orbitas({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <circle cx="200" cy="200" r="196" stroke="rgba(255,255,255,0.10)" />
      <circle cx="200" cy="200" r="150" stroke="rgba(255,255,255,0.08)" />
      <circle cx="200" cy="200" r="104" stroke="rgba(255,255,255,0.07)" />
      <circle cx="200" cy="200" r="58" stroke="rgba(53,214,240,0.20)" />
      <g className="landing-orbita">
        <circle cx="200" cy="4" r="5" fill={color.cian} />
      </g>
      <g className="landing-orbita-2">
        <circle cx="350" cy="200" r="4" fill={color.azulElectrico} />
      </g>
    </svg>
  );
}

/** Aparición robusta: IO + red de seguridad por tiempo. Nunca deja contenido
 *  oculto (sin JS, en un prerender o si el observador no dispara). */
function useAparece<T extends HTMLElement>(cantidad = 0.3) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (e) => {
        if (e[0].isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: cantidad },
    );
    io.observe(el);
    const red = setTimeout(() => setVisible(true), 2000);
    return () => {
      io.disconnect();
      clearTimeout(red);
    };
  }, [visible, cantidad]);
  return { ref, visible };
}

/** Titular animado: cada palabra sube desde su propia altura con un giro mínimo
 *  y, debajo, un trazo SVG se dibuja "a mano" (pathLength 0→1). */
function TituloAnimado({
  lineas,
  className,
  trazo = false,
  reducir,
  como = 'h2',
}: {
  lineas: ReactNode[];
  className: string;
  trazo?: boolean;
  reducir: boolean;
  como?: 'h1' | 'h2';
}) {
  const { ref, visible } = useAparece<HTMLHeadingElement>(0.2);
  const estado = reduceEstado(reducir, visible);
  const Etiqueta = como;
  return (
    <Etiqueta ref={ref} className={className} aria-label={lineas.map((l) => (typeof l === 'string' ? l : '')).join(' ')}>
      {lineas.map((linea, i) => (
        <span key={i} className="block overflow-hidden pb-[0.06em]">
          <motion.span
            className="block"
            initial={reducir ? false : 'oculto'}
            animate={estado}
            variants={variantes.palabra}
            transition={{ delay: i * 0.06 }}
          >
            {linea}
          </motion.span>
        </span>
      ))}
      {trazo && (
        <svg className="mt-2 block h-[14px] w-[min(320px,60%)]" viewBox="0 0 320 14" fill="none" aria-hidden="true">
          <motion.path
            d="M3 9.5c46-6.5 128-9 210-4.2 28 1.7 66 3.4 104 1.2"
            stroke={color.cian}
            strokeWidth="5"
            strokeLinecap="round"
            initial={reducir ? false : { pathLength: 0 }}
            animate={{ pathLength: estado === 'visible' ? 1 : 0 }}
            transition={{ duration: 0.9, delay: 0.35, ease: tok.curva }}
          />
        </svg>
      )}
    </Etiqueta>
  );
}

/** Traduce reducir/visible al estado de las variantes. */
function reduceEstado(reducir: boolean, visible: boolean) {
  if (reducir) return 'visible';
  return visible ? 'visible' : 'oculto';
}

/** Cintas gruesas que se dibujan al cargar el hero (pathLength, 1.6 s). */
function Cintas({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const trazo = (d: string, ancho: number, tono: string, retraso: number) => (
    <motion.path
      d={d}
      stroke={tono}
      strokeWidth={ancho}
      strokeLinecap="round"
      fill="none"
      initial={reduce ? false : { pathLength: 0, opacity: 0 }}
      animate={{ pathLength: 1, opacity: 1 }}
      transition={{ pathLength: { duration: 1.6, delay: retraso, ease: tok.curva }, opacity: { duration: 0.4, delay: retraso } }}
    />
  );
  return (
    <svg className={className} viewBox="0 0 1440 620" fill="none" preserveAspectRatio="none" aria-hidden="true">
      {trazo('M-40 470C220 430 420 250 700 210c230-33 430 60 820 30', 78, 'rgba(53,214,240,0.05)', 0.1)}
      {trazo('M-60 560C260 520 520 360 820 330c260-26 460 20 740-20', 46, 'rgba(47,107,255,0.07)', 0.35)}
    </svg>
  );
}

/** Sello circular girando: mismo recurso de la referencia, con los textos del
 *  producto. */
function Sello({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div className="relative grid h-[104px] w-[104px] place-items-center rounded-full border border-[#E1E7F5] bg-white" style={{ boxShadow: sombra.tarjeta }}>
        <svg className="landing-sello absolute inset-0 h-full w-full" viewBox="0 0 104 104" aria-hidden="true">
          <defs>
            <path id="sello-movi" d="M52 13a39 39 0 110 78 39 39 0 110-78" />
          </defs>
          <text fill={color.azul} fontSize="9.5" letterSpacing="2.1" fontFamily="Manrope, sans-serif" fontWeight="600">
            <textPath href="#sello-movi">Mi Oficina Virtual · Grupo JIRO ·</textPath>
          </text>
        </svg>
        <img src="/movirecurso_7.png" alt="" className="h-7 w-auto object-contain" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Chispas: tres rayitas que laten, junto al logo. */
function Chispas({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 26 18" fill="none" aria-hidden="true">
      {[
        ['M2 16L7 2', 0],
        ['M11 16L13.5 2', 0.18],
        ['M20 16L23 5', 0.36],
      ].map(([d, r], i) => (
        <motion.path
          key={i}
          d={String(d)}
          stroke={color.cian}
          strokeWidth="2.6"
          strokeLinecap="round"
          initial={{ pathLength: 0.3, opacity: 0.5 }}
          animate={{ pathLength: [0.3, 1, 0.3], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 2.6, repeat: Infinity, delay: Number(r), ease: 'easeInOut' }}
        />
      ))}
    </svg>
  );
}

/** Inclinación 3D según el ratón (springs suaves). */
function useParallaxRaton() {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 60, damping: 16 });
  const y = useSpring(0, { stiffness: 60, damping: 16 });
  const girarX = useTransform(y, [-1, 1], [7, -7]);
  const girarY = useTransform(x, [-1, 1], [-9, 9]);
  const mano = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set(((e.clientX - (r.left + r.width / 2)) / r.width) * 2);
    y.set(((e.clientY - (r.top + r.height / 2)) / r.height) * 2);
  };
  return { girarX: reduce ? undefined : girarX, girarY: reduce ? undefined : girarY, mano };
}

/** Envoltorio con inclinación según el ratón. */
function TiltRaton({ children, className }: { children: ReactNode; className?: string }) {
  const { girarX, girarY, mano } = useParallaxRaton();
  return (
    <div className={className} onPointerMove={mano} onPointerLeave={undefined} style={{ perspective: 900 }}>
      <motion.div style={{ rotateX: girarX, rotateY: girarY, transformStyle: 'preserve-3d' }}>{children}</motion.div>
    </div>
  );
}

/** Botón magnético con rebote: la misma micro-interacción de la referencia. */
function BotonResorte({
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
  return (
    <motion.a
      href={href}
      {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={className}
      style={estilo}
      whileHover={reduce ? undefined : { scale: 1.07, rotate: -2 }}
      whileTap={reduce ? undefined : { scale: 0.94 }}
      transition={{ ...tok.resorte }}
    >
      {children}
    </motion.a>
  );
}

/** Ola de transición entre secciones. */
function Ola({ className, relleno = color.lienzo }: { className?: string; relleno?: string }) {
  return (
    <svg className={className} viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 44c180 46 330 62 520 44 190-18 300-58 470-58s280 40 450 62v28H0V44z" fill={relleno} />
    </svg>
  );
}

/** Línea de conexión animada: une dos bloques del bento. */
function Conector({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 40" fill="none" aria-hidden="true">
      <path d="M2 20h116" stroke={color.linea} strokeWidth="1.5" strokeDasharray="4 5" />
      <circle r="3.5" fill={color.azul}>
        <animate attributeName="cx" values="2;116;2" dur="6s" repeatCount="indefinite" />
        <animate attributeName="cy" values="20;20;20" dur="6s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}

/** Gráfica de barras: crece al entrar en pantalla, en SVG/CSS puro. */
function GraficaBarras({ valores, className, tono = color.azul }: { valores: number[]; className?: string; tono?: string }) {
  return (
    <div className={`flex h-[92px] items-end gap-[5px] ${className ?? ''}`} aria-hidden="true">
      {valores.map((v, i) => (
        <motion.span
          key={i}
          className="block w-full rounded-t-[4px]"
          style={{ background: tono, minHeight: 4 }}
          initial={{ height: '6%' }}
          whileInView={{ height: `${v}%` }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.7, delay: i * 0.05, ease: tok.curva }}
        />
      ))}
    </div>
  );
}

/** Barra de progreso hacia una meta (ilustrativa). */
function ProgresoMeta({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-black/10 ${className ?? ''}`} aria-hidden="true">
      <motion.span
        className="block h-full rounded-full"
        style={{ background: degradado.boton }}
        initial={{ width: '4%' }}
        whileInView={{ width: `${pct}%` }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 1, ease: tok.curva }}
      />
    </div>
  );
}

/* ── Mini-interfaces del producto (lo que anima es la interfaz, no un adorno) ── */

function Ventana({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[14px] border border-[#EAEAF1] bg-white ${className ?? ''}`}>
      <div className="flex items-center gap-2 border-b border-[#F0F0F5] bg-[#FAFAFC] px-3 py-2">
        <span className="h-[6px] w-[6px] rounded-full bg-[#E2E2EA]" />
        <span className="h-[6px] w-[6px] rounded-full bg-[#E2E2EA]" />
        <span className="ml-1 truncate text-[10.5px] text-[#8A8F9C]">{titulo}</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

/** Trámites: línea de seguimiento con los estados reales de la app. */
function UITramites() {
  const filas = [
    { folio: 'TK4A92F', t: 'Emisión de póliza de auto', e: 'Póliza emitida', tono: color.ok },
    { folio: 'TK7C11B', t: 'Cotización Gastos Médicos', e: 'En revisión', tono: color.aviso },
    { folio: 'TK2E8D0', t: 'Endoso de cambio de placas', e: 'Esperando documentos', tono: color.azul },
  ];
  return (
    <Ventana titulo="Trámites · seguimiento">
      <ul className="relative pl-5">
        <span className="absolute left-[6px] top-2 bottom-2 w-px bg-[#E7E7EE]" aria-hidden="true" />
        {filas.map((f) => (
          <li key={f.folio} className="relative py-2">
            <span className="absolute -left-5 top-[13px] h-2 w-2 rounded-full" style={{ background: f.tono }} aria-hidden="true" />
            <p className="text-[12.5px] font-medium text-[#0B0F1A]">{f.t}</p>
            <p className="mt-0.5 flex items-center gap-2 text-[11px] text-[#6C7280]">
              <span className="tabular-nums">{f.folio}</span>·<span style={{ color: f.tono }}>{f.e}</span>
            </p>
          </li>
        ))}
      </ul>
    </Ventana>
  );
}

/** Notificaciones: burbuja de WhatsApp y aviso por correo. */
function UINotificaciones() {
  return (
    <Ventana titulo="Notificaciones · WhatsApp y correo">
      <div className="space-y-2">
        <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-[#EAF7EF] p-2.5">
          <p className="text-[11px] font-medium text-[#0B0F1A]">Tu póliza fue emitida</p>
          <p className="mt-0.5 text-[10.5px] leading-[1.45] text-[#4A5060]">
            Ya puedes consultar tu póliza y descargar el recibo en Seguwallet.
          </p>
          <p className="mt-1 text-right text-[9.5px] text-[#8A8F9C]">09:41</p>
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-[#EEF0F6] p-2.5">
          <span className="mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-lg bg-[#EEF5FC] text-[#0E23E2]">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
              <rect x="1.4" y="2.8" width="10.2" height="7.4" rx="1.8" stroke="currentColor" strokeWidth="1.2" />
              <path d="M2.2 3.8L6.5 6.9l4.3-3.1" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </span>
          <div>
            <p className="text-[11px] font-medium text-[#0B0F1A]">Cambio de estatus por correo</p>
            <p className="mt-0.5 text-[10.5px] text-[#4A5060]">TC-4471 · Renovación · carpeta de operaciones</p>
          </div>
        </div>
      </div>
    </Ventana>
  );
}

/** CRM: cartera con vigencias. */
function UICRM() {
  const gente = [
    ['MT', 'María Elena Torres', 'Auto · renovación'],
    ['JA', 'Jorge Amaya Ruiz', 'Vida y ahorro'],
    ['FA', 'Flotillas Altamirano', '5 unidades'],
  ];
  return (
    <Ventana titulo="Mi CRM · cartera">
      <ul className="space-y-2">
        {gente.map(([ini, n, d], i) => (
          <motion.li
            key={n}
            className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition-colors duration-200 hover:bg-[#F7F8FF]"
            initial={false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, delay: i * 0.06, ease: tok.curva }}
          >
            <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[#EEF5FC] text-[10.5px] font-medium text-[#0E23E2]">
              {ini}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium text-[#0B0F1A]">{n}</p>
              <p className="truncate text-[10.5px] text-[#6C7280]">{d}</p>
            </div>
          </motion.li>
        ))}
      </ul>
    </Ventana>
  );
}

/** Producción: gráfica y avance contra meta. */
function UIProduccion() {
  return (
    <Ventana titulo="Central de producción">
      <p className="text-[10.5px] text-[#6C7280]">Producción por mes · ejemplo</p>
      <GraficaBarras valores={[52, 68, 47, 81, 63, 90, 58, 74]} className="mt-2" />
      <div className="mt-3 flex items-center justify-between text-[10.5px] text-[#6C7280]">
        <span>Avance contra meta</span>
        <span className="tabular-nums text-[#0E23E2]">78%</span>
      </div>
      <ProgresoMeta pct={78} className="mt-1.5" />
    </Ventana>
  );
}

/** Página web: vista previa real de la página de un asesor. */
function UIWeb() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-[#EAEAF1] bg-white">
      <div className="flex items-center gap-2 border-b border-[#F0F0F5] bg-[#FAFAFC] px-3 py-2">
        <span className="h-[6px] w-[6px] rounded-full bg-[#E2E2EA]" />
        <span className="h-[6px] w-[6px] rounded-full bg-[#E2E2EA]" />
        <span className="ml-1 truncate text-[10.5px] text-[#8A8F9C]">agentedeseguros.website/ejemplo</span>
      </div>
      <img
        src="/capturas/pagina-asesor.webp"
        alt="Vista previa de la página web de un asesor"
        width={1280}
        height={900}
        loading="lazy"
        decoding="async"
        className="block h-[132px] w-full object-cover object-top"
      />
    </div>
  );
}

/** Comunicados: pieza editorial. */
function UIComunicados() {
  return (
    <Ventana titulo="Comunicados JIRO">
      <div className="flex gap-3">
        <span className="h-14 w-14 flex-none rounded-xl" style={{ background: degradado.boton }} aria-hidden="true" />
        <div>
          <p className="text-[11px] font-medium text-[#0E23E2]">Circular oficial</p>
          <p className="mt-1 text-[12px] font-medium leading-[1.4] text-[#0B0F1A]">Incentivos y campañas comerciales de la red</p>
          <p className="mt-1 text-[10.5px] text-[#6C7280]">Emitido por Grupo JIRO</p>
        </div>
      </div>
    </Ventana>
  );
}

/** Inteligencia artificial: interfaz de conversación (asistente Chava). */
function UIIA() {
  return (
    <Ventana titulo="Asistente Chava · demostración">
      <div className="space-y-2">
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-[#0E23E2] p-2.5">
          <p className="text-[10.5px] leading-[1.45] text-white">¿Qué documentos pide un endoso de cambio de placas?</p>
        </div>
        <div className="max-w-[90%] rounded-2xl rounded-tl-sm bg-[#F2F4FA] p-2.5">
          <p className="text-[10.5px] leading-[1.45] text-[#0B0F1A]">
            Factura, tarjeta de circulación y las placas nuevas. Te dejo los formatos en el trámite TK2E8D0.
          </p>
        </div>
      </div>
    </Ventana>
  );
}

/** Publicidad: materiales listos para redes. */
function UIPublicidad() {
  const piezas = [
    ['#EEF5FC', color.azul],
    ['#EDF7F0', color.ok],
    ['#F7EFFE', '#7A5AF8'],
  ];
  return (
    <Ventana titulo="Publicidad · materiales">
      <div className="grid grid-cols-3 gap-2">
        {piezas.map(([fondo, tono], i) => (
          <motion.span
            key={i}
            className="grid h-16 place-items-center rounded-xl"
            style={{ background: fondo }}
            initial={false}
            animate={{ scale: 1 }}
            transition={{ duration: 0.3, delay: i * 0.06 }}
            aria-hidden="true"
          >
            <span className="h-7 w-7 rounded-lg" style={{ background: tono, opacity: 0.85 }} />
          </motion.span>
        ))}
      </div>
    </Ventana>
  );
}

/** Tareas: lista con palomeo animado. */
function UITareas() {
  const tareas: [string, boolean][] = [['Enviar propuesta de flotillas', true], ['Llamar a renovación de marzo', false]];
  return (
    <Ventana titulo="Tareas">
      <ul className="space-y-2.5">
        {tareas.map(([t, hecha], i) => (
          <motion.li
            key={t}
            className="flex items-center gap-2.5"
            initial={false}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: i * 0.08 }}
          >
            <span
              className={`grid h-5 w-5 flex-none place-items-center rounded-md border ${hecha ? 'border-transparent' : 'border-[#D6DAE6]'}`}
              style={hecha ? { background: degradado.boton } : undefined}
              aria-hidden="true"
            >
              {hecha && (
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <path d="M2 5.6l2.3 2.3L9 3.2" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
            <span className={`text-[12px] ${hecha ? 'text-[#8A8F9C] line-through' : 'text-[#0B0F1A]'}`}>{t}</span>
          </motion.li>
        ))}
      </ul>
    </Ventana>
  );
}

/** Espacio JIRO: documentos institucionales. */
function UIEspacio() {
  const docs = [['PDF', 'Manual de marca'], ['XLS', 'Tarifario vigente'], ['DOC', 'Formatos de trámite']];
  return (
    <Ventana titulo="Espacio JIRO · recursos">
      <ul className="space-y-2">
        {docs.map(([tipo, nombre]) => (
          <li key={nombre} className="flex items-center gap-2.5">
            <span className="grid h-6 w-9 flex-none place-items-center rounded-md bg-[#ECF2FE] text-[9.5px] font-medium text-[#0E23E2]">
              {tipo}
            </span>
            <span className="truncate text-[11.5px] text-[#0B0F1A]">{nombre}</span>
          </li>
        ))}
      </ul>
    </Ventana>
  );
}

/** Store: piezas y herramientas para el negocio. */
function UIStore() {
  const items = [['Plantilla', 'Recibo de pago'], ['Diseño', 'Post de renovación'], ['Herramienta', 'Calculadora de prima']];
  return (
    <Ventana titulo="MOVI Store">
      <ul className="grid grid-cols-3 gap-2">
        {items.map(([tipo, nombre]) => (
          <li key={nombre} className="rounded-xl border border-[#EEF0F6] p-2">
            <span className="block h-10 rounded-lg bg-[#F4F7FD]" aria-hidden="true" />
            <p className="mt-1.5 text-[9.5px] text-[#6C7280]">{tipo}</p>
            <p className="text-[10.5px] font-medium leading-tight text-[#0B0F1A]">{nombre}</p>
          </li>
        ))}
      </ul>
    </Ventana>
  );
}

/* ── Contenido (del sitio en vivo, sin cambios) ───────────────────────────── */

const NAV = [
  { label: 'Inicio', href: '#inicio' },
  { label: 'Módulos', href: '#modulos' },
  { label: 'Beneficios', href: '#beneficios' },
  { label: 'Ecosistema', href: '#ecosistema' },
  { label: 'Ayuda', href: '#ayuda' },
];

type Modulo = {
  t: string;
  d: string;
  tamano: 'ancho' | 'alto' | 'normal';
  tinte: string;
  visual: ReactNode;
};

const MODULOS: Modulo[] = [
  { t: 'Control de trámites', d: 'Monitorea cotizaciones, emisiones, cancelaciones y endosos con asignación directa al equipo de operaciones de Grupo JIRO.', tamano: 'ancho', tinte: color.tinteAzul, visual: <UITramites /> },
  { t: 'Notificaciones por WhatsApp y correo', d: 'Avisos automáticos a tus clientes cuando su póliza o su recibo cambia de estado.', tamano: 'normal', tinte: color.tinteMenta, visual: <UINotificaciones /> },
  { t: 'Mi CRM', d: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.', tamano: 'normal', tinte: color.tinteCielo, visual: <UICRM /> },
  { t: 'Central de producción y comisiones', d: 'Consulta tus comisiones quincenales, recibos cobrados y bonos con total claridad y exactitud.', tamano: 'alto', tinte: color.tinteAzul, visual: <UIProduccion /> },
  { t: 'Mi página web', d: 'Sitio web profesional con tu nombre y cotizadores integrados que envían los leads directo a tu CRM.', tamano: 'normal', tinte: color.tinteCielo, visual: <UIWeb /> },
  { t: 'Comunicados JIRO', d: 'Circulares oficiales, incentivos y campañas comerciales emitidas directamente por Grupo JIRO.', tamano: 'normal', tinte: color.tinteLavanda, visual: <UIComunicados /> },
  { t: 'Inteligencia artificial', d: 'Asistentes y herramientas para ser más productivo.', tamano: 'normal', tinte: color.tinteLavanda, visual: <UIIA /> },
  { t: 'Publicidad', d: 'Materiales y campañas listos para tus redes.', tamano: 'normal', tinte: color.tinteAzul, visual: <UIPublicidad /> },
  { t: 'Tareas', d: 'Organiza y da seguimiento a tus actividades.', tamano: 'normal', tinte: color.tinteMenta, visual: <UITareas /> },
  { t: 'Espacio JIRO', d: 'Recursos, documentos y material institucional.', tamano: 'normal', tinte: color.tinteCielo, visual: <UIEspacio /> },
];

/** Store cierra la sección como banda a todo lo ancho: la retícula queda llena
 *  (una tarjeta doble + diez sencillas = tres filas exactas de cuatro). */
const MODULO_CIERRE: Modulo = {
  t: 'Store',
  d: 'Plantillas, diseños y herramientas para tu negocio.',
  tamano: 'ancho',
  tinte: color.tinteAzul,
  visual: <UIStore />,
};

const PANTALLAS = [
  { clave: 'oficina', titulo: 'Tu oficina, en el bolsillo', bajada: 'Producción, metas y convención de un vistazo.' },
  { clave: 'tramites', titulo: 'Todos tus trámites, en tiempo real', bajada: 'Emisiones, endosos y renovaciones con seguimiento.' },
  { clave: 'colaboracion', titulo: 'Colabora con Mesa de Control', bajada: 'Comentarios, archivos y menciones en cada trámite.' },
  { clave: 'comisiones', titulo: 'Tus comisiones, claras y a tiempo', bajada: 'Detalle por aseguradora y por póliza.' },
  { clave: 'cotizador', titulo: 'Cotiza y comparte en minutos', bajada: 'Compara aseguradoras y envía el comparativo a tu cliente.' },
];

const PREGUNTAS: { q: string; a: string; enlace?: string }[] = [
  {
    q: '¿Cómo accedo a MOVI Digital / Mi Oficina Virtual?',
    a: 'Si eres agente activo de Grupo JIRO, tu cuenta ya se encuentra habilitada. Puedes ingresar directamente desde',
    enlace: '/login',
  },
  { q: '¿Tiene algún costo para los asesores de Grupo JIRO?', a: 'No. MOVI Digital, tu página web personalizada, Seguwallet y Seguros Education son beneficios tecnológicos 100% gratuitos y exclusivos para la fuerza de ventas de Grupo JIRO.' },
  { q: '¿Cómo obtengo y configuro mi Página Web personalizada?', a: 'Dentro de tu Oficina Virtual en MOVI, ingresa a «Mi Marca» y «Mi Página Web». Podrás elegir tu slug personalizado (ej. agentedeseguros.website/tu-nombre) y seleccionar tus ramos.' },
  { q: '¿Cómo recibo las alertas de prospectos y cambios de trámites?', a: 'El sistema está conectado a un Gateway automático de WhatsApp y correo. Cuando un cliente cotiza en tu web o cuando un trámite es emitido, recibes una notificación inmediata.' },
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

/* ── Logos oficiales (sin redibujar) ──────────────────────────────────────── */

export function MoviOfficialLogo({ className = 'h-10 w-auto', fondoOscuro = false }: { className?: string; fondoOscuro?: boolean }) {
  return <img src={fondoOscuro ? '/movirecurso_2.png' : '/movirecurso_1.png'} alt="movi.digital" className={`${className} object-contain`} />;
}

export function GrupoJiroLogo({ className = 'h-8 w-auto', claro = false }: { className?: string; claro?: boolean }) {
  return <img src="/logojiro.png" alt="Grupo JIRO" className={`${className} object-contain ${claro ? 'brightness-0 invert' : ''}`} />;
}

/* ── Página ───────────────────────────────────────────────────────────────── */

export default function MoviProductLanding() {
  const reduce = useReducedMotion();
  useRevelar();
  useFocoCursor();
  useEntornoLanding();

  const [cabeceraSolida, setCabeceraSolida] = useState(false);
  const { scrollY, scrollYProgress } = useScroll();
  const progreso = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.3 });
  useMotionValueEvent(scrollY, 'change', (v) => setCabeceraSolida(v > 24));

  /** Narrativa del scroll: la sección del producto fija el teléfono y cambia de
   *  pantalla según el avance. El desplazamiento sigue siendo del usuario. */
  const productoRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceProducto } = useScroll({ target: productoRef, offset: ['start center', 'end center'] });
  const [pantalla, setPantalla] = useState(0);
  useMotionValueEvent(avanceProducto, 'change', (v) => {
    const i = Math.min(PANTALLAS.length - 1, Math.max(0, Math.floor(v * PANTALLAS.length)));
    setPantalla(i);
  });

  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: avanceHero } = useScroll({ target: heroRef, offset: ['start end', 'end start'] });
  const sube = useTransform(avanceHero, [0, 1], [ambiente.parallax, -ambiente.parallax]);
  const gira = useTransform(avanceHero, [0, 0.5, 1], [6, 0, -4]);
  const escala = useTransform(avanceHero, [0, 0.5, 1], [0.97, 1, 0.99]);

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
        .landing-anim .landing-reveal{opacity:0;transform:translateY(18px);transition:opacity ${tok.aparicion}s cubic-bezier(.2,.7,.3,1),transform ${tok.aparicion}s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-reveal.is-in{opacity:1;transform:none}
        .landing-anim .landing-linea-int{transform:translateY(108%);transition:transform ${tok.entradaHero}s cubic-bezier(.2,.7,.3,1)}
        .landing-anim .landing-linea.is-in .landing-linea-int{transform:none}
        .landing-marquesina-track{animation:landing-marquesina 44s linear infinite}
        .landing-marquesina:hover .landing-marquesina-track{animation-play-state:paused}
        @keyframes landing-marquesina{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        .landing-aurora{animation:landing-aurora 26s ease-in-out infinite}
        .landing-aurora-2{animation:landing-aurora 34s ease-in-out infinite reverse}
        @keyframes landing-aurora{0%,100%{transform:translate3d(-5%,0,0) scale(1)}50%{transform:translate3d(7%,-5%,0) scale(1.16)}}
        .landing-flota{animation:landing-flota ${ambiente.flotacion} ease-in-out infinite}
        @keyframes landing-flota{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
        .landing-flota-2{animation:landing-flota ${ambiente.flotacionLenta} ease-in-out infinite reverse}
        .landing-orbita{transform-origin:200px 200px;animation:landing-giro 22s linear infinite}
        .landing-orbita-2{transform-origin:200px 200px;animation:landing-giro 34s linear infinite reverse}
        @keyframes landing-giro{from{transform:rotate(0)}to{transform:rotate(360deg)}}
        .landing-ola{animation:landing-ola 16s ease-in-out infinite}
        @keyframes landing-ola{0%,100%{transform:translateX(0)}50%{transform:translateX(-20px)}}
        .landing-latido{animation:landing-latido 2.6s ease-in-out infinite}
        @keyframes landing-latido{0%,100%{opacity:.4;transform:scale(1)}50%{opacity:1;transform:scale(1.35)}}
        .landing-barrido{animation:landing-barrido 7.5s ease-in-out infinite}
        @keyframes landing-barrido{0%,62%{transform:translateX(0);opacity:0}70%{opacity:.8}100%{transform:translateX(540%);opacity:0}}
        .landing-sello{transform-origin:52px 52px;animation:landing-sello 18s linear infinite}
        @keyframes landing-sello{from{transform:rotate(0)}to{transform:rotate(360deg)}}
        .landing-foco{background:radial-gradient(560px circle at var(--foco-x,50%) var(--foco-y,30%),rgba(53,214,240,0.13),transparent 62%)}
        @media (prefers-reduced-motion:reduce){
          .landing-marquesina-track,.landing-aurora,.landing-aurora-2,.landing-flota,.landing-flota-2,.landing-orbita,.landing-orbita-2,.landing-ola,.landing-latido,.landing-barrido,.landing-sello{animation:none}
          .landing-foco{display:none}
        }
      `}</style>

      <div className="movi-landing min-h-screen overflow-x-hidden bg-[#FBFBFD] font-sans text-[#0B0F1A] antialiased">
        <motion.div aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-[2px] origin-left" style={{ background: degradado.boton, ...(reduce ? {} : { scaleX: progreso }) }} />
        <div aria-hidden="true" className="landing-foco pointer-events-none fixed inset-0 z-0" />

        {/* ═══ Hero editorial ═════════════════════════════════════════════ */}
        <div className="relative overflow-hidden" style={{ background: degradado.profundo }}>
          <Cintas className="pointer-events-none absolute inset-0 h-full w-full opacity-90" />
          <MallaPuntos className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]" color="rgba(255,255,255,0.6)" />
          <Orbitas className="landing-pulso pointer-events-none absolute -right-[18%] top-[-6%] h-[46rem] w-[46rem] opacity-40" />
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute -left-40 -top-40 h-[44rem] w-[44rem] rounded-full blur-[110px]" style={{ background: degradado.auroraCian }} />
          <div aria-hidden="true" className="landing-aurora-2 pointer-events-none absolute -right-32 top-24 h-[36rem] w-[36rem] rounded-full blur-[120px]" style={{ background: degradado.auroraAzul }} />

          {/* Cabecera: sticky con transición de fondo al hacer scroll */}
          <header
            className={`sticky top-0 z-40 transition-[background-color,backdrop-filter,border-color] duration-300 ${
              cabeceraSolida ? 'border-b border-white/12 bg-[rgba(4,16,63,0.82)] backdrop-blur-xl' : 'border-b border-transparent'
            }`}
          >
            <div className={`${espacio.contenedor} flex h-[74px] items-center gap-5 lg:gap-9`}>
              <a href="#inicio" className={`flex items-center gap-3 ${foco}`} aria-label="MOVI Digital, inicio">
                <MoviOfficialLogo className="h-[30px] w-auto" fondoOscuro={cabeceraSolida} />
                <Chispas className="h-[16px] w-auto" />
                <span className="h-5 w-px bg-white/25" aria-hidden="true" />
                <GrupoJiroLogo className="h-[24px] w-auto" claro />
              </a>
              <nav className="ml-auto hidden items-center gap-7 lg:flex" aria-label="Secciones">
                {NAV.map((n) => (
                  <a key={n.href} href={n.href} className={`relative py-3 text-[14.5px] font-medium text-white/80 transition-colors duration-200 hover:text-white ${foco}`}>
                    {n.label}
                  </a>
                ))}
              </nav>
              <a href="/login" className={`ml-auto hidden rounded-full px-[18px] py-3 text-[14.5px] font-medium text-white lg:inline-flex ${foco}`} style={{ background: degradado.boton, boxShadow: sombra.boton }}>
                Ingresar <Flecha />
              </a>
              <details className="group relative ml-auto lg:hidden">
                <summary className={`flex cursor-pointer list-none items-center gap-2 rounded-full border border-white/30 bg-white/10 px-[18px] py-3 text-[14.5px] font-medium text-white backdrop-blur-sm [&::-webkit-details-marker]:hidden ${foco}`}>
                  Menú
                  <span className="relative inline-block h-2 w-3.5" aria-hidden="true">
                    <span className="absolute left-0 top-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:translate-y-[3.2px] group-open:rotate-45" />
                    <span className="absolute bottom-0 left-0 h-[1.5px] w-3.5 bg-current transition-transform duration-200 group-open:-translate-y-[3.2px] group-open:-rotate-45" />
                  </span>
                </summary>
                <nav className="absolute left-0 right-0 top-full grid border-t border-white/15 bg-[#04103F] px-[clamp(20px,5vw,64px)] pb-5 pt-3" aria-label="Secciones">
                  {NAV.map((n) => (
                    <a key={n.href} href={n.href} className={`border-b border-white/10 py-3.5 text-[16px] font-medium text-white ${foco}`}>
                      {n.label}
                    </a>
                  ))}
                  <a href="/login" className={`py-3.5 text-[16px] font-medium text-[#35D6F0] ${foco}`}>
                    Ingresar
                  </a>
                </nav>
              </details>
            </div>
          </header>

          <section id="inicio" className={`${espacio.contenedor} relative z-20 grid items-center gap-[clamp(36px,5vw,80px)] pb-[clamp(72px,9vw,124px)] pt-[clamp(20px,3vw,48px)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]`}>
            <div className="relative">
              <Reveal>
                <p className="text-[13.5px] font-medium tracking-[0.02em] text-[#8DE9FA]">MOVI Digital</p>
              </Reveal>

              <TituloAnimado
                como="h1"
                reducir={!!reduce}
                className={`mt-4 font-display font-medium text-white ${tipografia.h1} ${tipografia.titular}`}
                lineas={[
                  'Tu oficina virtual.',
                  <>
                    Todo en un{' '}
                    <span className="relative inline-block rounded-[0.9rem] px-3 py-1 align-middle text-[0.92em] text-[#04103F]" style={{ background: degradado.resalte }}>
                      solo lugar.
                    </span>
                  </>,
                ]}
              />

              <Reveal delay={0.24}>
                <p className="mt-6 max-w-[40ch] text-[clamp(1rem,1.3vw,1.15rem)] leading-[1.55] text-white/75">
                  La plataforma exclusiva de Grupo JIRO para agentes de seguros.
                </p>
              </Reveal>

              <Reveal delay={0.32}>
                <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-3">
                  <BotonResorte href="/login" className={`inline-flex items-center justify-center gap-2.5 rounded-full px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white ${foco}`} estilo={{ background: degradado.boton, boxShadow: sombra.boton }}>
                    Ingresar <Flecha />
                  </BotonResorte>
                  <BotonResorte href="https://agentedeseguros.website/ejemplo" externo className={`inline-flex items-center justify-center gap-2.5 rounded-full border border-white/30 bg-white/10 px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white backdrop-blur-sm hover:bg-white/20 ${foco}`}>
                    Ver página web de ejemplo <FlechaSalida />
                  </BotonResorte>
                </div>
              </Reveal>
            </div>

            {/* Composición: interfaces reales flotando alrededor del teléfono;
                el conjunto se inclina con el ratón y baja con el scroll */}
            <TiltRaton className="relative mx-auto w-full max-w-[340px] lg:max-w-[380px]">
              <div ref={heroRef} className="relative [perspective:1500px]">
              <Reveal delay={0.1}>
                <motion.div style={reduce ? undefined : { y: sube, rotateX: gira, scale: escala, transformStyle: 'preserve-3d' }}>
                  <div className="rounded-[2.4rem] border border-white/25 bg-[#0B0F1A] p-[6px] shadow-[0_40px_90px_-30px_rgba(4,16,63,0.9)]">
                    <div className="relative overflow-hidden rounded-[2rem] bg-white">
                      <img
                        src="/capturas/movi/oficina.webp"
                        alt="Pantalla de inicio de MOVI Digital"
                        width={810}
                        height={1352}
                        className="block h-auto w-full"
                        loading="eager"
                        decoding="async"
                      />
                      <span aria-hidden="true" className="landing-barrido pointer-events-none absolute inset-y-0 -left-1/3 w-1/3" style={{ background: 'linear-gradient(100deg,transparent,rgba(255,255,255,0.5),transparent)' }} />
                    </div>
                  </div>
                </motion.div>
              </Reveal>

              <Reveal delay={0.4} className="absolute -left-10 top-[8%] hidden w-[178px] sm:block lg:-left-40">
                <div className="landing-flota">
                  <Ventana titulo="Trámite TK7C11B" className={sombra.flotante}>
                    <p className="text-[11px] font-medium text-[#0B0F1A]">En revisión de operaciones</p>
                    <ProgresoMeta pct={62} className="mt-2" />
                  </Ventana>
                </div>
              </Reveal>
              <Reveal delay={0.5} className="absolute -right-6 top-[26%] hidden w-[168px] sm:block lg:-right-24">
                <div className="landing-flota-2">
                  <Ventana titulo="Aviso automático" className={sombra.flotante}>
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#0B0F1A]">
                      <i className="landing-latido block h-1.5 w-1.5 rounded-full" style={{ background: color.ok }} aria-hidden="true" />
                      Póliza emitida
                    </p>
                    <p className="mt-1 text-[10.5px] leading-[1.4] text-[#4A5060]">Enviado por WhatsApp y correo</p>
                  </Ventana>
                </div>
              </Reveal>
              <Reveal delay={0.6} className="absolute -left-8 bottom-[10%] hidden w-[176px] sm:block lg:-left-32">
                <div className="landing-flota-2">
                  <Ventana titulo="Comisiones · ejemplo" className={sombra.flotante}>
                    <p className="text-[10.5px] text-[#6C7280]">Por aseguradora</p>
                    <GraficaBarras valores={[46, 72, 38, 88]} className="mt-1.5 h-[54px]" />
                  </Ventana>
                </div>
              </Reveal>
              <Reveal delay={0.7} className="absolute -right-4 bottom-[2%] hidden w-[170px] sm:block lg:-right-16">
                <div className="landing-flota">
                  <Ventana titulo="Cartera" className={sombra.flotante}>
                    <p className="text-[11px] font-medium text-[#0B0F1A]">Renovaciones del mes</p>
                    <p className="mt-1 text-[10.5px] text-[#4A5060]">Recordatorios listos para tu CRM</p>
                  </Ventana>
                </div>
              </Reveal>
              </div>
            </TiltRaton>
          </section>

          <Ola className="landing-ola relative z-10 -mb-px block w-[104%] max-w-none" />
        </div>

        {/* ═══ Marquesina de módulos ═══════════════════════════════════════ */}
        <div className="relative -mt-2 overflow-hidden bg-[#04103F] py-7">
          <div className="landing-marquesina -rotate-1 scale-[1.06]">
            <div className="landing-marquesina-track flex w-max items-center">
              {[0, 1].map((copia) => (
                <div key={copia} className="flex items-center" aria-hidden={copia === 1}>
                  {['Control de Trámites', 'Notificaciones', 'Mi CRM', 'Producción', 'Comisiones', 'Mi página web', 'Comunicados JIRO', 'Inteligencia artificial', 'Publicidad', 'Tareas', 'Espacio JIRO', 'Store'].map((t) => (
                    <span key={`${copia}-${t}`} className="flex items-center whitespace-nowrap">
                      <span className="px-7 font-display text-[clamp(0.95rem,1.7vw,1.35rem)] font-medium uppercase tracking-[0.01em] text-white/90">{t}</span>
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path d="M7 1.5l1.6 3.9L12.5 7 8.6 8.6 7 12.5 5.4 8.6 1.5 7l3.9-1.6L7 1.5z" fill={color.cian} />
                      </svg>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ═══ Bento editorial de módulos ══════════════════════════════════ */}
        <section id="modulos" className={`relative z-10 -mt-10 rounded-t-[2.5rem] bg-[#FBFBFD] sm:rounded-t-[4rem] ${espacio.seccion}`}>
          <div className={espacio.contenedor}>
            <div className="mb-[clamp(32px,4vw,52px)] grid items-end gap-[clamp(20px,4vw,64px)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
              <Reveal>
                <TituloAnimado
                  reducir={!!reduce}
                  trazo
                  className={`${tipografia.h2} ${tipografia.display} text-[#0B0F1A]`}
                  lineas={['Todo lo que necesitas', 'para gestionar tu negocio']}
                />
              </Reveal>
              <Reveal delay={tok.desfase}>
                <p className={`${tipografia.cuerpo} max-w-[52ch] text-[#4A5060]`}>
                  Herramientas integradas que te ayudan a dar seguimiento, vender más y tener el control de tu operación.
                </p>
              </Reveal>
            </div>

            <div className="grid grid-flow-row-dense grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {MODULOS.map((m, i) => (
                <Reveal
                  key={m.t}
                  delay={(i % 4) * tok.desfase}
                  className={m.tamano === 'ancho' ? 'lg:col-span-2' : ''}
                >
                  <motion.article
                    className={`group/mod flex h-full flex-col gap-5 ${radio.lg} border border-transparent p-[clamp(18px,2.4vw,26px)] transition-[box-shadow,border-color,transform] duration-300 hover:-translate-y-1 hover:border-[#D8E2F5] ${sombra.tarjeta}`}
                    style={{ background: m.tinte }}
                    whileHover={reduce ? undefined : { y: -8 }}
                    transition={{ duration: tok.hoverTarjeta, ease: tok.curva }}
                  >
                    <div className="transition-transform duration-300 group-hover/mod:scale-[1.02]">{m.visual}</div>
                    <div className="mt-auto">
                      <h3 className={`${tipografia.h3} ${tipografia.display} text-[#0B0F1A]`}>{m.t}</h3>
                      <p className="mt-1.5 text-[14px] leading-[1.55] text-[#4A5060]">{m.d}</p>
                    </div>
                  </motion.article>
                </Reveal>
              ))}
            </div>

            {/* Cierre de la sección: Store a todo lo ancho */}
            <Reveal delay={0.1} className="mt-4">
              <motion.article
                className={`group/mod grid items-center gap-[clamp(20px,3vw,44px)] ${radio.lg} border border-transparent p-[clamp(20px,2.6vw,30px)] transition-[box-shadow,border-color] duration-300 hover:border-[#D8E2F5] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] ${sombra.tarjeta}`}
                style={{ background: MODULO_CIERRE.tinte }}
                whileHover={reduce ? undefined : { y: -3 }}
                transition={{ duration: tok.hoverTarjeta, ease: tok.curva }}
              >
                <div className="transition-transform duration-300 group-hover/mod:scale-[1.01]">{MODULO_CIERRE.visual}</div>
                <div>
                  <h3 className={`${tipografia.h3} ${tipografia.display} text-[#0B0F1A]`}>{MODULO_CIERRE.t}</h3>
                  <p className="mt-1.5 max-w-[46ch] text-[14px] leading-[1.55] text-[#4A5060]">{MODULO_CIERRE.d}</p>
                </div>
              </motion.article>
            </Reveal>

            <Reveal delay={0.1}>
              <p className="mt-5 flex items-center gap-2 text-[12.5px] text-[#6C7280]">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: color.cian }} aria-hidden="true" />
                Las vistas son demostraciones de la interfaz; los folios y estados son los de la app publicada.
              </p>
            </Reveal>
          </div>
        </section>

        {/* ═══ Narrativa: el producto, pantalla por pantalla ═══════════════ */}
        <section className="relative border-y border-[#EFEFF5] bg-white">
          <div ref={productoRef} className={`${espacio.contenedor} relative grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]`}>
            <div className="py-[clamp(56px,7vw,96px)] lg:sticky lg:top-[104px] lg:h-fit lg:py-[clamp(72px,9vw,120px)]">
              <Reveal>
                <h2 className={`${tipografia.h2} ${tipografia.display} max-w-[18ch] text-[#0B0F1A]`}>
                  <Linea>La app, pantalla</Linea>
                  <Linea delay={tok.desfase}>por pantalla</Linea>
                </h2>
              </Reveal>
              <div className="mt-8 min-h-[168px]">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={PANTALLAS[pantalla].clave}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? undefined : { opacity: 0, y: -10 }}
                    transition={{ duration: tok.hoverTarjeta, ease: tok.curva }}
                  >
                    <p className="text-[13px] font-medium tabular-nums" style={{ color: color.azul }}>
                      {String(pantalla + 1).padStart(2, '0')} / 05
                    </p>
                    <h3 className={`mt-2 ${tipografia.h3} ${tipografia.display} text-[#0B0F1A]`}>{PANTALLAS[pantalla].titulo}</h3>
                    <p className="mt-2 max-w-[42ch] text-[15px] leading-[1.6] text-[#4A5060]">{PANTALLAS[pantalla].bajada}</p>
                  </motion.div>
                </AnimatePresence>
              </div>
              <div className="mt-6 flex items-center gap-2" role="tablist" aria-label="Pantallas de la app">
                {PANTALLAS.map((p, i) => (
                  <button
                    key={p.clave}
                    type="button"
                    role="tab"
                    aria-selected={i === pantalla}
                    aria-label={p.titulo}
                    className={`h-1.5 rounded-full transition-all duration-300 ${i === pantalla ? 'w-9' : 'w-4 bg-[#DDE1EC] hover:bg-[#C4CADE]'} ${focoClaro}`}
                    style={i === pantalla ? { background: color.azul } : undefined}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col items-center gap-10 py-[clamp(40px,6vw,80px)]">
              {PANTALLAS.map((p, i) => (
                <Reveal key={`${p.clave}-visual`} delay={0.05} className="w-full max-w-[300px]">
                  <motion.div
                    className="relative rounded-[2.2rem] border border-[#E6E6EE] bg-[#0B0F1A] p-[6px]"
                    initial={false}
                    animate={reduce ? { opacity: 1 } : { opacity: i === pantalla ? 1 : 0.45, scale: i === pantalla ? 1 : 0.97 }}
                    transition={{ duration: tok.seccion, ease: tok.curva }}
                    style={{ boxShadow: i === pantalla ? sombra.alta : 'none' }}
                  >
                    <div className="overflow-hidden rounded-[1.85rem] bg-white">
                      <img
                        src={`/capturas/movi/${p.clave}.webp`}
                        alt={`Pantalla de MOVI Digital: ${p.titulo}`}
                        width={810}
                        height={1352}
                        className="block h-auto w-full"
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                  </motion.div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ═══ Página web conectada al CRM ═════════════════════════════════ */}
        <section id="beneficios" className="relative overflow-hidden" style={{ background: degradado.profundo }}>
          <Ola className="landing-ola absolute -top-px left-0 block w-[104%] max-w-none" relleno="#FFFFFF" />
          <Sello className="pointer-events-none absolute bottom-16 left-[6%] hidden lg:block" />
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute -left-24 bottom-0 h-[34rem] w-[34rem] rounded-full blur-[110px]" style={{ background: degradado.auroraCian }} />
          <Conector className="pointer-events-none absolute left-0 right-0 top-[26%] hidden h-10 w-full opacity-40 lg:block" />

          <div className={`${espacio.contenedor} relative grid items-center gap-[clamp(36px,5vw,72px)] py-[clamp(96px,10vw,150px)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)]`}>
            <div>
              <Reveal>
                <h2 className={`${tipografia.h2} ${tipografia.display} text-white`}>
                  <Linea>Tu página web</Linea>
                  <Linea delay={tok.desfase}>
                    conectada al{' '}
                    <span className="inline-block rounded-[0.85rem] px-2.5 py-0.5 align-middle text-[0.9em] text-[#04103F]" style={{ background: degradado.resalte }}>
                      CRM
                    </span>
                  </Linea>
                </h2>
              </Reveal>
              <Reveal delay={0.14}>
                <p className="mt-5 max-w-[46ch] text-[clamp(1rem,1.25vw,1.1rem)] leading-[1.6] text-white/75">
                  Cada asesor de Grupo JIRO cuenta con su propio sitio web oficial para captar prospectos y cotizar seguros.
                </p>
              </Reveal>
              <Reveal delay={0.2}>
                <div className="mt-8">
                  <Magnetico href="https://agentedeseguros.website/ejemplo" externo className={`inline-flex items-center justify-center gap-2.5 rounded-full border border-white/30 bg-white/10 px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white backdrop-blur-sm transition-colors duration-200 hover:bg-white/20 ${foco}`}>
                    Abrir Página Web de Ejemplo <FlechaSalida />
                  </Magnetico>
                </div>
              </Reveal>
            </div>

            <Reveal delay={0.1}>
              <figure className={`overflow-hidden ${radio.lg} border border-white/20 bg-white`} style={{ boxShadow: sombra.alta }}>
                <div className="flex items-center gap-[9px] border-b border-[#EEEEE9] bg-[#FAFAF8] px-[18px] py-3 text-[12.5px] text-[#6C7280]">
                  <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                  <span className="h-[7px] w-[7px] rounded-full bg-[#E2E2DC]" />
                  agentedeseguros.website/ejemplo
                </div>
                <img src="/capturas/pagina-asesor.webp" alt="Página web de un asesor de seguros de Grupo JIRO" width={1280} height={900} className="block h-auto w-full" loading="lazy" decoding="async" />
              </figure>
            </Reveal>
          </div>
        </section>

        {/* ═══ Ecosistema ══════════════════════════════════════════════════ */}
        <section id="ecosistema" className={`relative z-10 -mt-10 rounded-t-[2.5rem] bg-[#FBFBFD] sm:rounded-t-[4rem] ${espacio.seccion}`}>
          <div className={espacio.contenedor}>
            <Reveal>
              <h2 className={`${tipografia.h2} ${tipografia.display} max-w-[24ch] text-[#0B0F1A]`}>
                <Linea>Un ecosistema</Linea>
                <Linea delay={tok.desfase}>con más valor para ti</Linea>
                <Linea delay={0.14}>y tus clientes</Linea>
              </h2>
            </Reveal>

            <div className="mt-[clamp(32px,4vw,52px)] grid gap-5 lg:grid-cols-2">
              <Reveal>
                <article className={`flex h-full flex-col gap-6 ${radio.xl} bg-[#D3F0FC] p-[clamp(22px,3vw,34px)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1`} style={{ boxShadow: sombra.tarjeta }}>
                  <div className="flex items-start justify-between gap-4">
                    <img src="/seguwallet-logo.png" alt="Seguwallet" className="h-[52px] w-auto object-contain" />
                    <span className="rounded-full bg-white/70 px-3 py-1 text-[12px] font-medium" style={{ color: color.azul }}>App para clientes</span>
                  </div>
                  <div>
                    <h3 className={`${tipografia.h3} ${tipografia.display} text-[#0B0F1A]`}>Seguwallet: La Cartera Digital de tus Clientes</h3>
                    <p className="mt-3 text-[15px] leading-[1.6] text-[#4A5060]">
                      Tus clientes consultan pólizas, descargan recibos en PDF y reportan siniestros directamente sin contraseñas (acceso OTP por WhatsApp).
                    </p>
                  </div>
                  <figure className="overflow-hidden rounded-[16px] border border-white/70">
                    <img src="/capturas/seguwallet-sitio.webp" alt="Sitio de Seguwallet" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                  </figure>
                  <div className="mt-auto">
                    <a href="https://seguwallet.mx" target="_blank" rel="noopener noreferrer" className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white transition-colors duration-200 hover:bg-[#0A1AB8] ${focoClaro}`}>
                      Conocer Seguwallet <FlechaSalida />
                    </a>
                  </div>
                </article>
              </Reveal>

              <Reveal delay={tok.desfase}>
                <article className={`flex h-full flex-col gap-6 ${radio.xl} bg-[#E9E4FE] p-[clamp(22px,3vw,34px)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1`} style={{ boxShadow: sombra.tarjeta }}>
                  <div className="flex items-start justify-between gap-4">
                    <img src="/movirecurso_11.png" alt="Seguros Education" className="h-[48px] w-auto object-contain" />
                    <span className="rounded-full bg-white/70 px-3 py-1 text-[12px] font-medium" style={{ color: color.azul }}>Formación continua</span>
                  </div>
                  <div>
                    <h3 className={`${tipografia.h3} ${tipografia.display} text-[#0B0F1A]`}>Seguros Education: Academia y Certificaciones</h3>
                    <p className="mt-3 text-[15px] leading-[1.6] text-[#4A5060]">
                      Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con aseguradoras y diplomados universitarios con UTEL.
                    </p>
                  </div>
                  <figure className="overflow-hidden rounded-[16px] border border-white/70">
                    <img src="/capturas/education-sitio.webp" alt="Sitio de Seguros Education" width={1200} height={750} className="block h-auto w-full" loading="lazy" decoding="async" />
                  </figure>
                  <div className="mt-auto">
                    <a href="https://seguros.education" target="_blank" rel="noopener noreferrer" className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0E23E2] px-[22px] py-3.5 text-[14.5px] font-medium leading-none text-white transition-colors duration-200 hover:bg-[#0A1AB8] ${focoClaro}`}>
                      Ir a Seguros Education <FlechaSalida />
                    </a>
                  </div>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ═══ Preguntas frecuentes ════════════════════════════════════════ */}
        <section id="ayuda" className={`${espacio.seccion} border-t border-[#EFEFF5]`}>
          <div className={`${espacio.contenedor} grid gap-[clamp(28px,4vw,64px)] lg:grid-cols-[minmax(0,0.55fr)_minmax(0,1fr)]`}>
            <Reveal>
              <h2 className={`${tipografia.h2} ${tipografia.display} max-w-[14ch] text-[#0B0F1A]`}>
                <Linea>Preguntas</Linea>
                <Linea delay={tok.desfase}>frecuentes</Linea>
              </h2>
            </Reveal>

            <div>
              {PREGUNTAS.map((p, i) => {
                const abierto = abierta === i;
                return (
                  <Reveal key={p.q} delay={(i % 4) * tok.desfase}>
                    <div className="border-b border-[#E7E7EE]">
                      <h3>
                        <button
                          type="button"
                          aria-expanded={abierto}
                          onClick={() => setAbierta(abierto ? null : i)}
                          className={`flex w-full items-center gap-6 py-[22px] text-left text-[clamp(1rem,1.5vw,1.15rem)] font-medium tracking-[-0.015em] text-[#0B0F1A] transition-colors duration-200 hover:text-[#0E23E2] ${focoClaro}`}
                        >
                          {p.q}
                          <span className={`ml-auto grid h-8 w-8 flex-none place-items-center rounded-full transition-colors duration-300 ${abierto ? 'text-white' : 'bg-[#EFF1F7] text-[#6C7280]'}`} style={abierto ? { background: color.azul } : undefined}>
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
                            transition={{ duration: tok.hoverTarjeta, ease: tok.curva }}
                            className="overflow-hidden"
                          >
                            <p className="max-w-[68ch] pb-6 text-[15px] leading-[1.65] text-[#4A5060]">
                              {p.a}{' '}
                              {p.enlace ? (
                                <a href={p.enlace} className={`underline underline-offset-2 ${focoClaro}`} style={{ color: color.azul, textDecorationColor: 'rgba(14,35,226,0.35)' }}>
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

        {/* ═══ Cierre ══════════════════════════════════════════════════════ */}
        <section className="relative overflow-hidden" style={{ background: degradado.profundo }}>
          <Orbitas className="pointer-events-none absolute -left-[16%] top-[-30%] h-[40rem] w-[40rem] opacity-30" />
          <div aria-hidden="true" className="landing-aurora pointer-events-none absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px]" style={{ background: degradado.auroraCian }} />
          <div className={`${espacio.contenedor} relative grid items-center gap-[clamp(28px,5vw,72px)] py-[clamp(80px,10vw,132px)] lg:grid-cols-[minmax(0,1fr)_auto]`}>
            <Reveal>
              <h2 className={`max-w-[24ch] ${tipografia.h2} ${tipografia.display} text-white`}>
                <Linea>Haz crecer tu despacho</Linea>
                <Linea delay={tok.desfase}>con la tecnología de Grupo JIRO</Linea>
              </h2>
              <p className="mt-5 max-w-[52ch] text-[15.5px] leading-[1.6] text-white/75">
                Ingresa hoy a tu Oficina Virtual y aprovecha todas las herramientas disponibles.
              </p>
            </Reveal>
            <Reveal delay={0.1}>
              <BotonResorte href="/login" className={`inline-flex items-center justify-center gap-2.5 rounded-full px-[26px] py-[17px] text-[15px] font-medium leading-none text-white ${foco}`} estilo={{ background: degradado.boton, boxShadow: sombra.boton }}>
                Ingresar <Flecha />
              </BotonResorte>
            </Reveal>
          </div>
        </section>

        {/* ═══ Pie ═════════════════════════════════════════════════════════ */}
        <footer className="relative overflow-hidden bg-[#04103F] pt-[clamp(48px,6vw,72px)]">
          <MallaPuntos className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.10]" color="rgba(255,255,255,0.7)" />
          <div className={`${espacio.contenedor} relative`}>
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
                  MOVI.Digital · Mi Oficina Virtual es la plataforma de gestión operativa y comercial exclusiva de Grupo JIRO para su red de agentes de seguros.
                </p>
                <a href="https://www.grupojiro.com" target="_blank" rel="noopener noreferrer" className={`mt-4 inline-flex text-[14.5px] transition-colors duration-200 hover:text-white ${foco}`} style={{ color: color.cian }}>
                  www.grupojiro.com
                </a>
              </div>

              <div>
                <h4 className="mb-4 font-display text-[14px] font-medium tracking-[0.02em] text-white/50">MÓDULOS</h4>
                <ul className="grid gap-[11px]">
                  {PIE_MODULOS.map(([t, h]) => (
                    <li key={t}>
                      <a href={h} className={`text-[14.5px] text-white/75 transition-colors duration-200 hover:text-white ${foco}`}>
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
                      <a href={h} {...(h.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`text-[14.5px] text-white/75 transition-colors duration-200 hover:text-white ${foco}`}>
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
                <a href="/legal/privacidad-movi.html" className={`transition-colors duration-200 hover:text-white ${foco}`}>Aviso de Privacidad</a>
                <a href="/legal/soporte.html" className={`transition-colors duration-200 hover:text-white ${foco}`}>Soporte</a>
                <a href="https://mekate.mx" target="_blank" rel="noopener noreferrer" className={`transition-colors duration-200 hover:text-white ${foco}`}>Mekate Studio</a>
              </nav>
            </div>
          </div>
          <Ola className="landing-ola block w-[104%] max-w-none rotate-180" />
        </footer>
      </div>
    </>
  );
}
