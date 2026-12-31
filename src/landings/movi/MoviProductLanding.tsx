import { Fragment, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import './landing.css';

/* Home público de `movi.digital`. Los textos son los publicados en el sitio:
   no se agregan ni se reescriben. Estilos en `./landing.css`, todo bajo `.mh`. */

const EJEMPLO = 'https://agentedeseguros.website/ejemplo';

const v = (vars: Record<string, string>) => vars as CSSProperties;

const ICONOS: Record<string, ReactNode> = {
  tramites: (
    <svg viewBox="0 0 64 64"><rect x="10" y="10" width="44" height="50" rx="9" className="f"/><rect x="22" y="4" width="20" height="12" rx="5" className="f2"/><path className="tick" pathLength="1" d="M20 36l8 8 16-17"/></svg>
  ),
  wa: (
    <svg viewBox="0 0 64 64"><g className="bub"><path className="g" d="M32 6C18 6 7 16.6 7 30c0 4.6 1.3 8.8 3.6 12.4L7 57l15-4.4c3 1.5 6.400 2.400 10 2.400 14 0 25-11 25-25S46 6 32 6z"/><circle className="d d1" cx="21" cy="31" r="4"/><circle className="d d2" cx="32" cy="31" r="4"/><circle className="d d3" cx="43" cy="31" r="4"/></g></svg>
  ),
  crm: (
    <svg viewBox="0 0 64 64"><g className="p1"><circle className="f" cx="23" cy="21" r="11"/><path className="f" d="M4 54c0-11 8-18 19-18s19 7 19 18z"/></g><g className="p2"><circle className="f2" cx="45" cy="24" r="8.500"/><path className="f2" d="M43 38c10-1 18 5 18 15H47c0-6-1-11-4-15z"/></g></svg>
  ),
  prod: (
    <svg viewBox="0 0 64 64"><rect className="f2 col b1" x="8" y="34" width="12" height="24" rx="4"/><rect className="f col b2" x="26" y="22" width="12" height="36" rx="4"/><rect className="c col b3" x="44" y="8" width="12" height="50" rx="4"/></svg>
  ),
  web: (
    <svg viewBox="0 0 64 64"><rect className="f" x="5" y="10" width="54" height="44" rx="9"/><rect className="w1" x="11" y="23" width="42" height="25" rx="4"/><circle className="w1" cx="14" cy="17" r="2.200"/><circle className="w1" cx="21" cy="17" r="2.200"/><path className="cur" d="M34 30l17 8-7 2-3 8z"/></svg>
  ),
  com: (
    <svg viewBox="0 0 64 64"><g className="horn"><path className="v" d="M10 26l34-17v44L10 38a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4z"/><path className="v2" d="M16 40l5 15a4 4 0 0 0 4 3h3a3 3 0 0 0 3-4l-4-10z"/></g><path className="ray r1" d="M51 18l8-5"/><path className="ray r2" d="M52 31h10"/><path className="ray r3" d="M51 44l8 5"/></svg>
  ),
};

const MODULOS = [
  { icono: 'tramites', tono: 't1', titulo: 'Control de Trámites', texto: 'Monitorea cotizaciones, emisiones, cancelaciones y endosos con asignación directa al equipo de operaciones de Grupo JIRO.' },
  { icono: 'wa', tono: 't2', titulo: 'Notificaciones en Vivo', texto: 'Avisos automáticos por WhatsApp y correo a tus clientes cuando su póliza o recibo cambia de estado.' },
  { icono: 'crm', tono: 't3', titulo: 'Mi CRM Integrado', texto: 'Historial de prospectos, clientes y vigencias para asegurar renovaciones y ventas cruzadas.' },
  { icono: 'prod', tono: 't4', titulo: 'Central de Producción', texto: 'Consulta tus comisiones quincenales, recibos cobrados y bonos con total claridad y exactitud.' },
  { icono: 'web', tono: 't1', titulo: 'Tu Propia Página Web', texto: 'Sitio web profesional con tu nombre y cotizadores integrados que envían los leads directo a tu CRM.' },
  { icono: 'com', tono: 't5', titulo: 'Comunicados JIRO', texto: 'Circulares oficiales, incentivos y campañas comerciales emitidas directamente por Grupo JIRO.' },
];

const STATS = [
  ['100%', 'Control de Trámites', 'Emisión en línea'],
  ['WhatsApp', 'Notificaciones', 'Alertas automáticas'],
  ['Mi CRM', 'Cartera 360°', 'Historial centralizado'],
  ['Mi Web', 'Sitio Profesional', 'Cotizadores listos'],
];

const TABS = ['Control de Trámites', 'Mi CRM y Prospectos', 'Central de Producción', 'WhatsApp & Correo', 'Comunicados JIRO'];

const PANELES: ReactNode[] = [
  <><header className="ph"><h3>Mesa de Control de Trámites</h3><em className="blue">14 Trámites en Curso</em></header><div className="row" style={v({ '--i': '1' })}><div><b>Emisión Auto Cobertura Amplia · Folio #TR-8821</b><span>Cliente: Mariana Ríos · GNP Seguros · Póliza Anual</span></div><em className="ok">Póliza Emitida ✓</em></div><div className="row" style={v({ '--i': '2' })}><div><b>Endoso Aumento de Suma · Folio #TR-8822</b><span>Cliente: Constructora del Centro · Quálitas Flotillas</span></div><em className="wait">En Revisión Mesa JIRO</em></div><div className="row" style={v({ '--i': '3' })}><div><b>Cotización Gastos Médicos · Folio #TR-8823</b><span>Cliente: Dr. Esteban Garza · Plan Familiar</span></div><em className="blue">Cotización Lista</em></div></>,
  <><header className="ph"><h3>Mi CRM de Asesor</h3><em className="blue">48 Clientes Registrados</em></header><div className="row" style={v({ '--i': '1' })}><div><b>Lic. Roberto Sánchez</b><span>Cotizó Seguro de Auto desde tu web<br />55 4920 1823 · WhatsApp Activo</span></div><em className="blue">Lead Web</em></div><div className="row" style={v({ '--i': '2' })}><div><b>Dra. Claudia Morales</b><span>Póliza GMM Quálitas · Renovación en 28 días<br />Recibo 1/4 Validado ✓</span></div><em className="ok">Cliente Vigente</em></div></>,
  <><header className="ph"><h3>COMISIONES QUINCENALES</h3></header><div className="money row" style={v({ '--i': '1' })}><strong data-count="48920">$48,920.00</strong> <span>MXN</span><p>Dispersión programada por aseguradora</p></div><div className="meter row" style={v({ '--i': '2' })}><span>GNP Seguros (Emisiones)</span><b>$26,400.00</b><i style={v({ '--v': '.54' })}></i></div><div className="meter row" style={v({ '--i': '3' })}><span>Quálitas Compañía de Seguros</span><b>$14,820.00</b><i style={v({ '--v': '.30' })}></i></div></>,
  <><header className="ph"><h3>Avisos automáticos sin trabajo manual</h3></header><p className="lead row" style={v({ '--i': '1' })}>Alertas por WhatsApp al cambiar el estado de la póliza.</p><div className="chat row" style={v({ '--i': '2' })}><small>WhatsApp enviado automáticamente:</small><p>"Hola Mariana, tu asesor Carlos Méndez (Grupo JIRO) te informa que tu póliza de auto GNP #9281-9920 ya fue emitida. Puedes descargar tu recibo en Seguwallet."</p></div></>,
  <><header className="ph"><h3>Comunicados y Campañas Grupo JIRO</h3><em className="violet">Oficial</em></header><div className="note row" style={v({ '--i': '1' })}><b>Campaña de Autos GNP &amp; Quálitas 2026</b><p>Conoce la tabla de bonos especiales por volumen de pólizas emitidas para toda la red de agentes de Grupo JIRO.</p></div></>,
];

const FAQ: [string, ReactNode][] = [
  ['¿Cómo accedo a MOVI Digital / Mi Oficina Virtual?', <>Si eres agente activo de Grupo JIRO, tu cuenta ya se encuentra habilitada. Puedes ingresar directamente desde <a href="/login">https://movi.digital/login</a> con tu correo y contraseña registrados.</>],
  ['¿Tiene algún costo para los asesores de Grupo JIRO?', 'No. MOVI Digital, tu página web personalizada, Seguwallet y Seguros Education son beneficios tecnológicos 100% gratuitos y exclusivos para la fuerza de ventas de Grupo JIRO.'],
  ['¿Cómo obtengo y configuro mi Página Web personalizada?', 'Dentro de tu Oficina Virtual en MOVI, ingresa a "Mi Marca" y "Mi Página Web". Podrás elegir tu slug personalizado (ej. agentedeseguros.website/tu-nombre) y seleccionar tus ramos.'],
  ['¿Cómo recibo las alertas de prospectos y cambios de trámites?', 'El sistema está conectado a un Gateway automático de WhatsApp y correo. Cuando un cliente cotiza en tu web o cuando un trámite es emitido, recibes una notificación inmediata.'],
];

const calmado = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const conRaton = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** `#root` es height:100vh/overflow:hidden: sin `public-page` la página NO se desplaza. */
function useEntorno() {
  useEffect(() => {
    const root = document.getElementById('root');
    const teniaClase = root?.classList.contains('public-page') ?? false;
    root?.classList.add('public-page');
    const fondo = document.body.style.backgroundColor;
    const scroll = document.documentElement.style.scrollBehavior;
    document.body.style.backgroundColor = '#F7F9FF';
    if (!calmado()) document.documentElement.style.scrollBehavior = 'smooth';
    return () => {
      if (!teniaClase) root?.classList.remove('public-page');
      document.body.style.backgroundColor = fondo;
      document.documentElement.style.scrollBehavior = scroll;
    };
  }, []);
}

/** Apariciones, cabecera, barra de avance, sección activa y parallax. */
function useScrollLanding(raiz: React.RefObject<HTMLDivElement | null>, setActual: (h: string) => void) {
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const pendientes = new Set(el.querySelectorAll('.rv, .draw'));
    const mostrar = (n: Element) => { n.classList.add('in'); pendientes.delete(n); };
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { mostrar(e.target); io?.unobserve(e.target); } }), { threshold: 0.15 })
      : null;
    if (io) pendientes.forEach((n) => io.observe(n));
    else pendientes.forEach(mostrar);

    const top = el.querySelector('.top');
    const barra = el.querySelector<HTMLElement>('.progress');
    const capas = el.querySelectorAll<HTMLElement>('[data-par]');
    const quieto = calmado();
    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      // Red de seguridad: nada queda invisible aunque el observador no dispare.
      pendientes.forEach((n) => { if (n.getBoundingClientRect().top < window.innerHeight * 0.9) mostrar(n); });
      top?.classList.toggle('scrolled', window.scrollY > 12);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (barra) barra.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;
      let actual = '';
      ['#funciones', '#mi-web', '#ecosistema', '#faq'].forEach((h) => {
        const s = el.querySelector(h);
        if (s && s.getBoundingClientRect().top < window.innerHeight * 0.4) actual = h;
      });
      setActual(actual);
      if (!quieto && window.innerWidth > 960) capas.forEach((c) => {
        const r = c.parentElement!.getBoundingClientRect();
        const t = Math.max(-1, Math.min(1, (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight));
        c.style.setProperty('--par', `${(-t * Number(c.dataset.par)).toFixed(1)}px`);
      });
    };
    const alMover = () => { if (!cuadro) cuadro = requestAnimationFrame(medir); };
    window.addEventListener('scroll', alMover, { passive: true });
    window.addEventListener('resize', alMover);
    medir();
    return () => {
      io?.disconnect();
      cancelAnimationFrame(cuadro);
      window.removeEventListener('scroll', alMover);
      window.removeEventListener('resize', alMover);
    };
  }, [raiz, setActual]);
}

/** Profundidad del hero y botones magnéticos (solo con ratón). */
function useRaton(raiz: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = raiz.current;
    if (!el || calmado() || !conRaton()) return;
    const limpiar: (() => void)[] = [];
    const escuchar = (n: HTMLElement, mover: (e: globalThis.PointerEvent) => void, salir: () => void) => {
      n.addEventListener('pointermove', mover);
      n.addEventListener('pointerleave', salir);
      limpiar.push(() => { n.removeEventListener('pointermove', mover); n.removeEventListener('pointerleave', salir); });
    };
    const hero = el.querySelector<HTMLElement>('.hero');
    const capas = el.querySelectorAll<HTMLElement>('[data-depth]');
    if (hero) escuchar(hero, (e) => {
      const x = e.clientX / window.innerWidth - 0.5;
      const y = e.clientY / window.innerHeight - 0.5;
      capas.forEach((c) => {
        c.style.setProperty('--px', `${(x * Number(c.dataset.depth)).toFixed(1)}px`);
        c.style.setProperty('--py', `${(y * Number(c.dataset.depth)).toFixed(1)}px`);
      });
    }, () => capas.forEach((c) => { c.style.removeProperty('--px'); c.style.removeProperty('--py'); }));
    el.querySelectorAll<HTMLElement>('.mag').forEach((b) => escuchar(b, (e) => {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--mx', `${((e.clientX - r.left - r.width / 2) * 0.12).toFixed(1)}px`);
      b.style.setProperty('--my', `${((e.clientY - r.top - r.height / 2) * 0.2).toFixed(1)}px`);
    }, () => { b.style.removeProperty('--mx'); b.style.removeProperty('--my'); }));
    return () => limpiar.forEach((f) => f());
  }, [raiz]);
}

/** Luz que sigue al cursor dentro de cada módulo. */
function brillo(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--sx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--sy', `${e.clientY - r.top}px`);
}

export default function MoviProductLanding() {
  const raiz = useRef<HTMLDivElement>(null);
  const ventanaRef = useRef<HTMLDivElement>(null);
  const encima = useRef(false);
  const manual = useRef(false);
  const visible = useRef(false);
  const [tab, setTab] = useState(0);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [actual, setActual] = useState('');

  useEntorno();
  useScrollLanding(raiz, setActual);
  useRaton(raiz);

  // Las pestañas avanzan solas hasta que el usuario interviene.
  useEffect(() => {
    const ventana = ventanaRef.current;
    if (!ventana || calmado() || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((es) => { visible.current = es[0].isIntersecting; }, { threshold: 0.4 });
    io.observe(ventana);
    const reloj = setInterval(() => {
      if (!manual.current && visible.current && !encima.current && !document.hidden) setTab((t) => (t + 1) % TABS.length);
    }, 4200);
    return () => { io.disconnect(); clearInterval(reloj); };
  }, []);

  useEffect(() => {
    const alTeclear = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, []);

  // En móvil la pestaña activa se centra en su fila, sin mover la página.
  useEffect(() => {
    const b = ventanaRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[tab];
    const fila = b?.parentElement;
    if (b && fila) fila.scrollTo({ left: b.offsetLeft - fila.clientWidth / 2 + b.offsetWidth / 2, behavior: calmado() ? 'auto' : 'smooth' });
  }, [tab]);

  const elegir = (i: number) => { manual.current = true; setTab(i); };
  const teclas = (e: KeyboardEvent, i: number) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const n = (i + paso + TABS.length) % TABS.length;
    elegir(n);
    ventanaRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[n]?.focus({ preventScroll: true });
  };

  const enlacesNav = (
    <><a href="#funciones" className={actual === '#funciones' ? 'on' : undefined}>Beneficios y Módulos</a><a href="#mi-web" className={actual === '#mi-web' ? 'on' : undefined}>Tu Página Web</a><a href="#ecosistema" className={actual === '#ecosistema' ? 'on' : undefined}>Herramientas</a><a href="#faq" className={actual === '#faq' ? 'on' : undefined}>Preguntas Frecuentes</a></>
  );

  return (
    <div className="mh" ref={raiz}>
      <Helmet>
        <title>MOVI Digital · Mi Oficina Virtual | Grupo JIRO</title>
        <meta name="description" content="MOVI Digital es la plataforma de gestión operativa y comercial exclusiva de Grupo JIRO para su red de agentes de seguros." />
        <link rel="canonical" href="https://movi.digital/" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="MOVI Digital · Mi Oficina Virtual" />
        <meta property="og:url" content="https://movi.digital/" />
      </Helmet>
      <div className="progress" aria-hidden="true"></div>
<header className="top" id="top"><div className="wrap bar">
  <a href="#inicio" className="brand"><img src="/movirecurso_1.png" alt="movi.digital" /></a>
  <nav aria-label="Principal">{enlacesNav}</nav>
  <a className="jiro" href="https://www.grupojiro.com" target="_blank" rel="noopener"><img src="/logojiro.png" alt="Grupo JIRO" /></a>
  <a className="btn solid sm mag" href="/login"><svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>Ingresar</a>
  <button type="button" className="burger" aria-label="Menú" aria-expanded={menu} aria-controls="mnav" onClick={() => setMenu(!menu)}><i></i><i></i></button>
</div><nav id="mnav" className={menu ? 'mnav open' : 'mnav'} aria-label="Móvil" onClick={() => setMenu(false)}>{enlacesNav}</nav></header>

<main id="inicio">
<section className="hero">
  <div className="aur a1"></div><div className="aur a2"></div><div className="grid-bg"></div>
  <div className="wrap hgrid">
    <div className="hcopy">
      <h1 aria-label="Plataforma Digital Exclusiva para Asesores de Grupo JIRO"><span aria-hidden="true"><span className="w"><span style={v({ '--i': '0' })}>Plataforma</span></span>{' '} <span className="w"><span style={v({ '--i': '1' })}>Digital</span></span>{' '} <span className="w"><span style={v({ '--i': '2' })}>Exclusiva</span></span>{' '} <span className="w"><span style={v({ '--i': '3' })}>para</span></span>{' '} <span className="w"><span style={v({ '--i': '4' })}>Asesores</span></span>{' '} <span className="w"><span style={v({ '--i': '5' })}>de</span></span>{' '}<span className="pill"><span className="w"><span style={v({ '--i': '6' })}>Grupo JIRO</span></span></span></span><svg className="spark s1 draw" viewBox="0 0 60 60" aria-hidden="true"><path pathLength="1" d="M8 34l12 4"/><path pathLength="1" d="M22 10l6 17"/><path pathLength="1" d="M47 9l-9 19"/></svg></h1>
      <p className="fu" style={v({ '--d': '.55s' })}>Controla tus trámites en vivo, atiende prospectos en tu CRM, consulta tus comisiones y haz crecer tu cartera con tu propia página web profesional.</p>
      <div className="ctas fu" style={v({ '--d': '.7s' })}>
        <a className="btn cyan mag" href="/login"><svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>Ingresar<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a>
        <a className="btn ghost mag" href={EJEMPLO} target="_blank" rel="noopener">Ver Página Web de Ejemplo<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/></svg></a>
      </div>
    </div>
    <div className="stage" >
      <svg className="ribbon draw" viewBox="0 0 640 600" aria-hidden="true"><path className="r1" pathLength="1" d="M20 430C140 560 330 500 360 330S520 90 640 150"/><path className="r2" pathLength="1" d="M0 300C120 180 250 210 340 330S520 520 640 420"/></svg>
      <div className="ph-wrap left" data-depth="18"><img className="float f2x" src="/capturas/movi/tramites.webp" alt="Pantalla de Trámites de MOVI Digital" /></div>
      <div className="ph-wrap right" data-depth="30"><img className="float f3x" src="/capturas/movi/comisiones.webp" alt="Pantalla de Mis comisiones de MOVI Digital" /></div>
      <div className="ph-wrap mid" data-depth="10"><img className="float" src="/capturas/movi/oficina.webp" alt="Pantalla de inicio de MOVI Digital" /></div>
    </div>
  </div>
  <div className="wrap"><ul className="stats">{STATS.map(([valor, nombre, detalle], i) => (
          <li className="pop" key={nombre} style={v({ '--d': `${0.9 + i * 0.11}s` })}><b>{valor}</b><span>{nombre}</span><small>{detalle}</small></li>
        ))}</ul></div>
  <svg className="wave" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 62C180 118 360 110 600 74S1080 0 1440 46V120H0z"/></svg>
</section>

<section className="show">
  <div className="wrap">
    <div className="window rv" ref={ventanaRef} onPointerEnter={() => (encima.current = true)} onPointerLeave={() => (encima.current = false)}>
      <div className="wbar"><span className="dots"><i></i><i></i><i></i></span><span className="url">movi.digital · Grupo JIRO</span><span className="live"><i></i>Oficina Virtual Activa</span></div>
      <div className="tabs" role="tablist">{TABS.map((t, i) => (
          <button key={t} type="button" role="tab" id={`mh-t${i}`} aria-controls={`mh-p${i}`} aria-selected={i === tab} tabIndex={i === tab ? 0 : -1} onClick={() => elegir(i)} onKeyDown={(e) => teclas(e, i)}>{t}</button>
        ))}</div>
      <div className="panes">{PANELES.map((panel, i) => (
          <div key={TABS[i]} role="tabpanel" id={`mh-p${i}`} aria-labelledby={`mh-t${i}`} className={i === tab ? 'pane on' : 'pane'}>{panel}</div>
        ))}</div>
      <div className="wfoot"><span>Acceso exclusivo para agentes de Grupo JIRO</span><a href="/login">Ingresar<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a></div>
    </div>
  </div>
</section>

<div className="marq" aria-hidden="true"><div className="track">{[0, 1, 2, 3].flatMap((n) => MODULOS.map((m) => (
        <Fragment key={`${n}-${m.titulo}`}><span>{m.titulo}</span><i /></Fragment>
      )))}</div></div>

<section className="mods" id="funciones">
  <div className="wrap">
    <div className="shead rv">
      <div><span className="eyebrow">Diseñado para el Asesor de Éxito</span><h2>Módulos de Gestión<br /> de Grupo JIRO</h2><svg className="squig draw" viewBox="0 0 220 18" aria-hidden="true"><path pathLength="1" d="M4 12C50 4 120 3 216 9"/></svg></div>
      <p>Toda la fuerza comercial y operativa concentrada en tu oficina virtual.</p>
    </div>
    <div className="mgrid">{MODULOS.map((m, i) => (
        <article className={`mod ${m.tono} rv`} key={m.titulo} style={v({ '--d': `${(i % 3) * 0.11}s` })} onPointerMove={brillo}>
          <div className={`ico ${m.icono}`}>{ICONOS[m.icono]}</div><h3>{m.titulo}</h3><p>{m.texto}</p>
        </article>
      ))}</div>
  </div>
</section>

<section className="websec" id="mi-web">
  <svg className="blob b1" viewBox="0 0 600 500" aria-hidden="true"><path d="M82 120C160 20 300 80 390 50s210 40 180 160-10 190-130 240-220-40-320-20S-10 220 82 120z"/></svg>
  <div className="wrap wgrid">
    <div className="rv">
      <span className="eyebrow">Presencia Digital</span>
      <h2>Tu Página Web<br /> Conectada al <span className="pill">CRM</span></h2>
      <p>Cada asesor de Grupo JIRO cuenta con su propio sitio web oficial para captar prospectos y cotizar seguros.</p>
      <a className="btn solid mag" href={EJEMPLO} target="_blank" rel="noopener">Abrir Página Web de Ejemplo<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a>
    </div>
    <a className="laptop rv" href={EJEMPLO} target="_blank" rel="noopener" style={v({ '--d': '.15s' })} data-par="-34">
      <svg className="spark s2 draw" viewBox="0 0 60 60" aria-hidden="true"><path pathLength="1" d="M8 34l12 4"/><path pathLength="1" d="M22 10l6 17"/><path pathLength="1" d="M47 9l-9 19"/></svg>
      <div className="screen"><div className="lbar"><span className="dots"><i></i><i></i><i></i></span><span className="url">{EJEMPLO}</span><span className="live"><i></i>En Línea</span></div><img src="/capturas/pagina-asesor.webp" alt="Página web de ejemplo de un asesor" /></div>
      <div className="base"></div>
      <svg className="pointer" viewBox="0 0 48 48" aria-hidden="true"><path d="M8 6l32 16-13 4-6 14z"/></svg>
    </a>
  </div>
</section>

<section className="eco" id="ecosistema">
  <div className="wrap">
    <div className="shead rv">
      <div><span className="eyebrow">Ecosistema de Soluciones</span><h2>Herramientas Exclusivas<br /> para el Asesor</h2><svg className="squig draw" viewBox="0 0 220 18" aria-hidden="true"><path pathLength="1" d="M4 12C50 4 120 3 216 9"/></svg></div>
      <p>Tecnología móvil para tus clientes y formación continua para tu desarrollo profesional.</p>
    </div>
    <div className="egrid">
      <article className="card sw rv">
        <div className="chead"><img src="/movirecurso_5.png" alt="Seguwallet" /><span className="tag">App para Clientes</span></div>
        <h3>Seguwallet: La Cartera Digital de tus Clientes</h3>
        <p>Tus clientes consultan pólizas, descargan recibos en PDF y reportan siniestros directamente sin contraseñas (acceso OTP por WhatsApp).</p>
        <a className="btn solid mag" href="https://seguwallet.mx" target="_blank" rel="noopener">Conocer Seguwallet<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a>
        <div className="shot" data-par="18"><img src="/capturas/seguwallet-sitio.webp" alt="Sitio de Seguwallet" loading="lazy" /></div>
      </article>
      <article className="card ed rv" style={v({ '--d': '.12s' })}>
        <div className="chead"><span className="edulogo"><img src="/movirecurso_11.png" alt="Seguros Education" /></span><span className="tag">Campus Virtual JIRO</span></div>
        <h3>Seguros Education: Academia y Certificaciones</h3>
        <p>Cursos on-demand, simulador de examen para la Cédula A de la CNSF, certificaciones con aseguradoras y diplomados universitarios con UTEL.</p>
        <a className="btn solid mag" href="https://seguros.education" target="_blank" rel="noopener">Ir a Seguros Education<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a>
        <div className="shot" data-par="18"><img src="/capturas/education-sitio.webp" alt="Sitio de Seguros Education" loading="lazy" /></div>
      </article>
    </div>
  </div>
</section>

<section className="faq" id="faq">
  <div className="wrap fgrid">
    <div className="rv fhead"><span className="eyebrow">Dudas Comunes</span><h2>Preguntas<br /> Frecuentes</h2><svg className="squig draw" viewBox="0 0 220 18" aria-hidden="true"><path pathLength="1" d="M4 12C50 4 120 3 216 9"/></svg><img className="seal float" src="/movirecurso_7.png" alt="" /></div>
    <div>{FAQ.map(([pregunta, respuesta], i) => (
        <div className="qa rv" key={pregunta} style={v({ '--d': `${i * 0.08}s` })}>
          <button type="button" aria-expanded={abierta === i} aria-controls={`mh-a${i}`} onClick={() => setAbierta(abierta === i ? null : i)}><span>{pregunta}</span><i /></button>
          <div className="ans" id={`mh-a${i}`} role="region"><div><p>{respuesta}</p></div></div>
        </div>
      ))}</div>
  </div>
</section>

<section className="cta">
  <div className="aur a2"></div>
  <div className="wrap rv">
    <h2>Haz crecer tu despacho con la tecnología de Grupo JIRO</h2>
    <p>Ingresa hoy a tu Oficina Virtual y aprovecha todas las herramientas disponibles.</p>
    <a className="btn cyan lg mag" href="/login"><svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>Ingresar<svg className="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></a>
  </div>
</section>
</main>

<footer>
  <svg className="fwave" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H1440V20C1200 80 960 70 720 44S240 10 0 56z"/></svg>
  <div className="wrap foot">
    <div className="fbrand">
      <div className="logos"><a className="plate" href="https://www.grupojiro.com" target="_blank" rel="noopener"><img src="/logojiro.png" alt="Grupo JIRO" /></a><img src="/movirecurso_2.png" alt="movi.digital" /></div>
      <p>MOVI.Digital · Mi Oficina Virtual es la plataforma de gestión operativa y comercial exclusiva de Grupo JIRO para su red de agentes de seguros.</p>
      <a href="https://www.grupojiro.com" target="_blank" rel="noopener">www.grupojiro.com</a>
    </div>
    <div><h4>Módulos</h4><a href="#funciones">Control de Trámites</a><a href="#funciones">Mi CRM de Asesor</a><a href="#funciones">Central de Producción</a><a href="#mi-web">Mi Página Web</a></div>
    <div><h4>Ecosistema</h4><a href="/login">Ingresar al Portal</a><a href="https://seguwallet.mx" target="_blank" rel="noopener">Seguwallet</a><a href="https://seguros.education" target="_blank" rel="noopener">Seguros Education</a><a href="https://www.grupojiro.com" target="_blank" rel="noopener">Grupo JIRO</a></div>
  </div>
  <div className="wrap legal"><span>© 2026 MOVI Digital · Grupo JIRO. Todos los derechos reservados.</span><span>Desarrollado por <a href="https://mekate.mx" target="_blank" rel="noopener">Mekate Studio</a></span></div>
</footer>
    </div>
  );
}
