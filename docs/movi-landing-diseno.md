# MOVI Digital — sistema de diseño del sitio público

Documento del rediseño del home (`src/landings/movi/MoviProductLanding.tsx`).
Los valores viven en `src/landings/movi/tokens.ts` y se consumen desde ahí: si
cambia un token, cambia el sitio.

## 1. Principios

1. **El producto es el protagonista.** Nada de personajes, mascotas ni stock: lo
   que se anima son interfaces reales de MOVI Digital.
2. **Un solo motor de animación.** `motion` (framer-motion), que ya estaba en el
   proyecto. No se instaló GSAP, Lenis ni kits de componentes: cubriría lo mismo
   y duplicaría motores. El scroll nativo se conserva (nada de scroll hijacking).
3. **Nada inventado.** El contenido sale de `https://movi.digital/`; las capturas
   son las de App Store y Google Play (`store/movi/capturas/` → `public/capturas/`),
   y lo ilustrativo va rotulado como ejemplo.
4. **Movimiento que se apaga.** Con `prefers-reduced-motion` no hay marquesina,
   auroras, órbitas, flotantes, barridos ni foco de cursor, y el contenido se ve
   igual porque nunca depende de JS.

## 2. Color

| Token | Valor | Uso |
| --- | --- | --- |
| `color.azul` | `#0E23E2` | Azul MOVI del logotipo. Botones, acentos. |
| `color.azulElectrico` | `#2F6BFF` | Acento luminoso sobre fondos oscuros. |
| `color.cian` | `#35D6F0` | Detalles, progreso, foco accesible. |
| `color.marino` | `#04103F` | Hero, bandas profundas y pie. |
| `color.lienzo` | `#FBFBFD` | Fondo del documento. |
| `color.tinta` / `tintaSuave` | `#0B0F1A` / `#4A5060` | Texto principal y secundario. |
| Tintes de bento | `#EEF5FC` `#ECF2FE` `#E9E4FE` `#EAF7EF` | Fondo de las tarjetas, por familia. |

Contraste: blanco sobre el azul MOVI 8.9:1; `#4A5060` sobre blanco 7.8:1;
`#6C7280` sobre blanco 4.6:1 — todos AA o mejor.

⚠️ La clase `accent` de Tailwind **no** sirve para las landings: resuelve a
`#164281`, el azul de la interfaz de la app, no el de marca.

## 3. Tipografía

Sora (display) y Manrope (texto), las de la plataforma. Titulares con tracking
negativo (−0.03 a −0.04 em) e interlineado cerrado (1.02–1.06); escala fluida con
`clamp()` para no saltar entre breakpoints.

## 4. Retícula y radios

Contenedor `max-w-[1200px]` con padding fluido. Bento de 4 columnas en escritorio,
2 en tablet, 1 en móvil, con `grid-flow-row-dense` y una sola tarjeta doble: la
retícula cierra exacta, sin huecos. Radios: 12 / 18 / 22 / 26 px y pastilla.

## 5. Movimiento

| Animación | Valor |
| --- | --- |
| Hover de botones | 200 ms |
| Hover de tarjetas | 300 ms |
| Aparición de elementos | 620 ms |
| Entrada del hero | 900 ms |
| Desfase entre elementos | 70 ms |
| Transición entre secciones | 700 ms |
| Flotación ambiental | 7 s / 9.5 s |
| Parallax | ±40 px |

Curva estándar `cubic-bezier(.2,.7,.3,1)`. Todo con `transform`/`opacity`;
ninguna animación provoca desplazamiento de layout.

## 6. Lenguaje gráfico

Todo SVG/CSS, sin imágenes de adorno: malla de puntos, órbitas con nodo girando,
olas de transición entre secciones, líneas de conexión con nodo que las recorre,
gráficas de barras y barras de progreso animadas.

## 7. Estructura

Hero editorial (con interfaces flotantes reales) → marquesina de módulos → bento
de 11 módulos, cada uno con su propia mini-interfaz → narrativa del producto
(sticky: el teléfono cambia de pantalla según el scroll) → página web conectada
al CRM (banda azul) → ecosistema → FAQ → cierre → pie.

## 8. Accesibilidad y rendimiento

Foco visible propio (`foco` sobre oscuro, `focoClaro` sobre claro), navegación por
teclado en acordeón y selectores de pantalla (`role="tab"`), `aria-expanded` y
`aria-pressed` donde aplica, `alt` en todas las imágenes, `width`/`height`
declarados para evitar CLS, `loading="lazy"` salvo la del hero, y capturas en WebP.
