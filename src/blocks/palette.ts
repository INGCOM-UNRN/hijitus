/**
 * Paleta de los bloques (SPEC §6.2: contraste WCAG AA en ambos temas).
 *
 * Los bloques llevan texto blanco. Con los valores HSV por defecto de Blockly
 * (saturación 0,45, valor 0,65), varias categorías quedan por debajo de 4,5:1
 * contra el blanco; con valor 0,5 todas lo superan (lo verifica
 * test/palette.test.ts).
 */

export const HSV_SATURATION = 0.45;
export const HSV_VALUE = 0.5;

/** Tonos por categoría. */
export const HUE = {
  control: 210,
  fn: 290,
  vars: 330,
  data: 260,
  math: 230,
  logic: 190,
  text: 160,
  io: 30,
} as const;

/** Grises para opacos y comentarios (elegidos por contraste con texto blanco). */
export const GREY = {
  opaque: '#666666',
  comment: '#707070',
} as const;

/** Mismo cálculo que `Blockly.utils.colour.hsvToHex`. */
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

/** Relación de contraste WCAG entre dos colores `#rrggbb`. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
