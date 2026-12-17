import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Menu } from '../src/app/menubar.js';
import { KEYBOARD_ONLY, keyParts, shortcutHelp } from '../src/app/shortcuts.js';

const show = (s: string) => keyParts(s).map((p) => ('key' in p ? `[${p.key}]` : p.text)).join('');
const noop = () => {};

describe('atajos de teclado', () => {
  it('separa las combinaciones en teclas', () => {
    expect(show('Ctrl+Shift+/ o Ctrl+Alt+D')).toBe('[Ctrl]+[Shift]+[/] o [Ctrl]+[Alt]+[D]');
    expect(show('Ctrl+`')).toBe('[Ctrl]+[`]');
    expect(show('D / Ctrl+C / Ctrl+V')).toBe('[D] / [Ctrl]+[C] / [Ctrl]+[V]');
    expect(show('M, Flechas, Enter')).toBe('[M], [Flechas], [Enter]');
    expect(show('F12 o Ctrl+clic')).toBe('[F12] o [Ctrl]+clic');
    expect(show('+')).toBe('[+]');
  });

  it('la ayuda sale de los menús: cada atajo de un ítem aparece, y nada más (M97)', () => {
    const menus: Menu[] = [
      {
        label: 'Archivo',
        items: [
          { label: 'Nuevo', shortcut: 'Ctrl+Alt+N', action: noop },
          { label: 'Sin atajo', action: noop },
          'sep',
          { label: 'Descargar', shortcut: 'Ctrl+S', ayuda: 'Descargar el archivo activo', action: noop },
        ],
      },
      { label: 'Vacío', items: [{ label: 'Nada', action: noop }] },
    ];
    expect(shortcutHelp(menus, [])).toEqual([
      {
        title: 'Archivo',
        rows: [
          ['Ctrl+Alt+N', 'Nuevo'],
          ['Ctrl+S', 'Descargar el archivo activo'],
        ],
      },
    ]);
    expect(shortcutHelp(menus).slice(1)).toEqual(KEYBOARD_ONLY);
  });

  it('los atajos sin menú tienen quien los atienda, y ninguno se repite en su grupo', () => {
    for (const g of KEYBOARD_ONLY) {
      expect(g.rows.length).toBeGreaterThan(0);
      expect(new Set(g.rows.map(([k]) => k)).size).toBe(g.rows.length);
    }
    // Cada tecla que se lista se nombra en el código que la atiende (sin inventar atajos).
    const src = ['editor.ts', 'canvaskeys.ts', 'tabs.ts', 'run.ts', 'menus.ts', 'dock.ts', 'canvas.ts']
      .map((f) => readFileSync(new URL(`../src/app/${f}`, import.meta.url), 'utf8'))
      .join('\n');
    const handled: Record<string, RegExp> = {
      'Ctrl+Alt+D': /KeyD/,
      'Ctrl+Alt+RePág / Ctrl+Alt+AvPág': /PageUp/,
      'Ctrl+R': /'r' && e\.ctrlKey/,
      'Alt+Shift+Flechas': /shiftKey/,
      'F12 o Ctrl+clic': /F12/,
    };
    for (const [k, re] of Object.entries(handled)) {
      expect(KEYBOARD_ONLY.some((g) => g.rows.some(([x]) => x === k)), k).toBe(true);
      expect(src, k).toMatch(re);
    }
  });
});
