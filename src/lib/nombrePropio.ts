// Formato Propio (Mayúsculas y minúsculas) para nombres de persona.
//
// Módulo puro (sin imports) para poder probarlo con `node nombrePropio.test.mjs`.
// El mismo criterio vive en SQL en `public.titulo_persona(text)`, que normaliza
// el nombre al servir la página pública; aquí normalizamos lo que el usuario ve
// y edita en Mi Marca para que coincidan.

/** Partículas que van en minúscula cuando NO abren el nombre. */
const PARTICULAS = new Set([
  'de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'das', 'do', 'dos',
  'van', 'von', 'der', 'den', 'san', 'santa', 'mc', 'mac', 'le', 'di', 'du',
]);

/**
 * Pone en mayúscula la inicial de la palabra y tras cada separador
 * (espacio, guion, apóstrofo o punto): "o'brien" -> "O'Brien", "maría-josé" -> "María-José".
 */
function capitalizarPalabra(palabra: string): string {
  return palabra.replace(
    /(^|[^\p{L}]+)(\p{L})/gu,
    (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase('es-MX'),
  );
}

/**
 * Devuelve el texto en Formato Propio: primera letra en mayúscula, resto en
 * minúscula, respetando las partículas del español.
 *
 *   nombrePropio('JUAN PÉREZ')            // 'Juan Pérez'
 *   nombrePropio('MARÍA DE LA CRUZ')      // 'María de la Cruz'
 *   nombrePropio('  juan   pérez  ')      // 'Juan Pérez'
 */
export function nombrePropio(value: string | null | undefined): string {
  if (!value) return '';
  const limpio = value.replace(/\s+/g, ' ').trim();
  if (!limpio) return '';

  return limpio
    .split(' ')
    .map((palabra, i) => {
      const lower = palabra.toLocaleLowerCase('es-MX');
      if (i > 0 && PARTICULAS.has(lower)) return lower;
      return capitalizarPalabra(lower);
    })
    .join(' ');
}
