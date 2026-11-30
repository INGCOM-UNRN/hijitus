import { describe, expect, it } from 'vitest';
import { contrast, GREY, HSV_SATURATION, HSV_VALUE, HUE, hsvToHex } from '../src/blocks/palette.js';

describe('contraste de los bloques (SPEC §6.2, WCAG AA)', () => {
  for (const [name, hue] of Object.entries(HUE)) {
    it(`${name}: texto blanco sobre el color del bloque ≥ 4,5:1`, () => {
      expect(contrast(hsvToHex(hue, HSV_SATURATION, HSV_VALUE), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    });
  }
  for (const [name, hex] of Object.entries(GREY)) {
    it(`${name}: texto blanco sobre ${hex} ≥ 4,5:1`, () => {
      expect(contrast(hex, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('el cálculo coincide con valores conocidos', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(hsvToHex(0, 0, 1)).toBe('#ffffff');
  });
});
