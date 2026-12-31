// El catálogo AMIS guarda Chevrolet como «GENERAL MOTORS» y quien captura la
// busca por la C. Solo cambia la etiqueta: el valor guardado sigue igual.
const ETIQUETAS: Record<string, string> = {
  'GENERAL MOTORS': 'CHEVROLET (General Motors)',
};

export function opcionesDeMarca(marcas: string[]): { valor: string; etiqueta: string }[] {
  return marcas
    .map(valor => ({ valor, etiqueta: ETIQUETAS[valor] ?? valor }))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
}
