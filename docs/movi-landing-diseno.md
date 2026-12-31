# Home público de movi.digital

Código: `src/landings/movi/MoviProductLanding.tsx` y `landing.css` (todo bajo `.mh`).

## Reglas
- Los textos son los publicados en el sitio: no se agregan ni se reescriben.
- Accesos a `/login` relativo; el dominio es `movi.digital`.
- Línea visual: hero azul marino con ola, pastilla cian, tarjetas pastel redondeadas. Sin personajes.
- Tipografía Gotham (la declarada en `index.css`). Logos oficiales de `public/`
  (Seguwallet: `movirecurso_5.png`).
- Sin dependencias de animación: CSS y unos pocos efectos en el componente.
- Con `prefers-reduced-motion` todo queda visible y quieto.
- El contenido no puede depender del `IntersectionObserver`: hay red de seguridad al hacer scroll.

## Comprobar
Sin desborde horizontal a 360, 390, 768, 1024, 1440 y 1920; las cinco pestañas, el FAQ
y el menú móvil funcionan; la página se desplaza (`#root.public-page`).
