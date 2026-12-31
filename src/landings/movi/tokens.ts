/* ═══════════════════════════════════════════════════════════════════════════
   MOVI Digital — design tokens del sitio público
   ───────────────────────────────────────────────────────────────────────────
   Sistema reutilizable para el home (`MoviProductLanding`) y cualquier pieza
   pública que se sume después. Los colores salen de la identidad oficial: el
   azul MOVI (#0E23E2) se toma de los assets de marca (`public/movirecurso_1.png`)
   y el azul marino del pie del mockup aprobado.

   🔴 La clase `accent` de Tailwind NO usa estos valores (resuelve a #164281, el
   azul de la interfaz de la app). En las landings el color va literal o vía
   `style` con estos tokens.

   Tailwind necesita clases escritas como literales en el código fuente: los
   tokens que son color/medida completa se consumen con `style`, y los que se
   usan como clase están escritos a mano en los componentes.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Color: identidad y superficies. */
export const color = {
  /** Azul MOVI oficial (logotipo). */
  azul: '#0E23E2',
  azulHover: '#0A1AB8',
  /** Azul eléctrico: acento luminoso sobre fondos oscuros. */
  azulElectrico: '#2F6BFF',
  /** Cian tecnológico: resaltados y detalles. */
  cian: '#35D6F0',
  cianClaro: '#8DE9FA',
  /** Azul marino: fondos profundos, hero y pie. */
  marino: '#04103F',
  marinoMedio: '#0A1E86',
  /** Superficies claras. */
  lienzo: '#FBFBFD',
  blanco: '#FFFFFF',
  /** Tinta. */
  tinta: '#0B0F1A',
  tintaSuave: '#4A5060',
  tintaTenue: '#6C7280',
  linea: '#E7E7EE',
  /** Tintes de tarjeta (bento). */
  tinteAzul: '#EEF5FC',
  tinteCielo: '#ECF2FE',
  tinteLavanda: '#E9E4FE',
  tinteMenta: '#EAF7EF',
  /** Estados del producto (los mismos de la app). */
  ok: '#12A150',
  aviso: '#C2760A',
} as const;

/** Gradientes. */
export const degradado = {
  /** Fondo profundo del hero y de las bandas oscuras. */
  profundo: 'linear-gradient(158deg,#04103F 0%,#0A1E86 42%,#0E23E2 78%,#2F6BFF 100%)',
  /** Botón principal. */
  boton: 'linear-gradient(100deg,#0E23E2 0%,#2F6BFF 55%,#35D6F0 100%)',
  /** Resaltado de titular. */
  resalte: 'linear-gradient(100deg,#35D6F0,#8DE9FA)',
  /** Auroras ambientales. */
  auroraCian: 'radial-gradient(closest-side,rgba(53,214,240,0.34),transparent 70%)',
  auroraAzul: 'radial-gradient(closest-side,rgba(47,107,255,0.5),transparent 70%)',
} as const;

/** Tipografía: la plataforma usa Sora (display) y Manrope (texto). */
export const tipografia = {
  display: 'font-display',
  texto: 'font-sans',
  /** Titular editorial: interlineado cerrado y tracking negativo. */
  titular: 'leading-[1.02] tracking-[-0.04em]',
  /** Escala fluida. */
  h1: 'text-[clamp(2.4rem,5.6vw,4.4rem)]',
  h2: 'text-[clamp(1.8rem,3.6vw,2.9rem)] leading-[1.06] tracking-[-0.03em]',
  h3: 'text-[clamp(1.05rem,1.5vw,1.25rem)] tracking-[-0.02em]',
  cuerpo: 'text-[15.5px] leading-[1.6]',
  micro: 'text-[12.5px]',
} as const;

/** Espaciado: contenedor y secciones. */
export const espacio = {
  contenedor: 'mx-auto w-full max-w-[1200px] px-[clamp(20px,5vw,64px)]',
  seccion: 'py-[clamp(64px,8vw,112px)]',
} as const;

/** Radios. */
export const radio = {
  sm: 'rounded-xl',
  md: 'rounded-[18px]',
  lg: 'rounded-[22px]',
  xl: 'rounded-[26px]',
  /** Pastillas (botones, chips, resaltados de titular). */
  pill: 'rounded-full',
} as const;

/** Sombras: elevaciones suaves, sin dramatismo. */
export const sombra = {
  tarjeta: 'shadow-[0_1px_2px_rgba(11,15,26,0.05),0_24px_50px_-30px_rgba(4,16,63,0.42)]',
  flotante: 'shadow-[0_18px_40px_-20px_rgba(4,16,63,0.6)]',
  alta: 'shadow-[0_40px_90px_-40px_rgba(4,16,63,0.85)]',
  boton: 'shadow-[0_10px_30px_-12px_rgba(14,35,226,0.9)]',
} as const;

/** Movimiento. Duraciones y curvas alineadas al brief de diseño. */
export const motion = {
  /** Hover de botones (180–250 ms). */
  hoverBoton: 0.2,
  /** Hover de tarjetas (250–350 ms). */
  hoverTarjeta: 0.3,
  /** Aparición de elementos (500–800 ms). */
  aparicion: 0.62,
  /** Entrada del hero (800–1,200 ms). */
  entradaHero: 0.9,
  /** Desfase entre elementos (60–100 ms). */
  desfase: 0.07,
  /** Transición entre secciones (600–900 ms). */
  seccion: 0.7,
  /** Curva estándar del sitio: la misma de la referencia que pide el brief. */
  curva: [0.22, 1, 0.36, 1] as [number, number, number, number],
  /** Curva de salida suave. */
  salida: [0.4, 0, 0.2, 1] as [number, number, number, number],
  /** Rebote para micro-interacciones (pop, imán, botones). */
  resorte: { type: 'spring', stiffness: 260, damping: 16 } as const,
} as const;

/** Variantes reutilizables de `motion` (mismas formas que la referencia). */
export const variantes = {
  /** Entrada base: sube 44 px y aparece. */
  fadeUp: {
    oculto: { opacity: 0, y: 44 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.75, ease: motion.curva } },
  },
  /** Pop con resorte: para sellos, fichas y chips. */
  pop: {
    oculto: { opacity: 0, scale: 0.6 },
    visible: { opacity: 1, scale: 1, transition: { ...motion.resorte } },
  },
  /** Contenedor escalonado. */
  escalonado: {
    oculto: {},
    visible: { transition: { staggerChildren: 0.11, delayChildren: 0.1 } },
  },
  /** Cómo se dispara: una sola vez, cuando asoma un 30 %. */
  disparo: { once: true, amount: 0.3 } as const,
  /** Palabra de titular: sube desde su propia altura con una pizca de giro. */
  palabra: {
    oculto: { y: '110%', rotate: 6 },
    visible: { y: '0%', rotate: 0, transition: { duration: 0.75, ease: motion.curva } },
  },
} as const;

/** Flotación ambiental y parallax (5–9 s; 20–60 px). */
export const ambiente = {
  flotacion: '7s',
  flotacionLenta: '9.5s',
  parallax: 40,
} as const;

/** Foco accesible único para todo el sitio. */
export const foco =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#35D6F0]';

/** Foco sobre fondo claro (el cian se pierde en blanco). */
export const focoClaro =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[#0E23E2]';
