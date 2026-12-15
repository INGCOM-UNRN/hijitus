import { describe, expect, it } from 'vitest';
import { keyParts, SHORTCUT_GROUPS } from '../src/app/shortcuts.js';

const show = (s: string) => keyParts(s).map((p) => ('key' in p ? `[${p.key}]` : p.text)).join('');

describe('atajos de teclado', () => {
  it('separa las combinaciones en teclas', () => {
    expect(show('Ctrl+Shift+/ o Ctrl+Alt+D')).toBe('[Ctrl]+[Shift]+[/] o [Ctrl]+[Alt]+[D]');
    expect(show('Ctrl+`')).toBe('[Ctrl]+[`]');
    expect(show('D / Ctrl+C / Ctrl+V')).toBe('[D] / [Ctrl]+[C] / [Ctrl]+[V]');
    expect(show('M, Flechas, Enter')).toBe('[M], [Flechas], [Enter]');
    expect(show('F12 o Ctrl+clic')).toBe('[F12] o [Ctrl]+clic');
    expect(show('+')).toBe('[+]');
  });

  it('cada categoría tiene atajos y ninguno se repite dentro de su categoría', () => {
    for (const g of SHORTCUT_GROUPS) {
      expect(g.rows.length).toBeGreaterThan(0);
      expect(new Set(g.rows.map(([k]) => k)).size).toBe(g.rows.length);
    }
  });
});
