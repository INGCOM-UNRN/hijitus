import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, safeHref } from '../src/app/markdown.js';

describe('consignas en Markdown', () => {
  it('títulos, párrafos y énfasis', () => {
    expect(parseMarkdown('# Ejercicio 1\n\nEscribí **un programa** que *sume*\ndos números.')).toEqual([
      { t: 'h', level: 1, children: [{ t: 'text', v: 'Ejercicio 1' }] },
      {
        t: 'p',
        children: [
          { t: 'text', v: 'Escribí ' },
          { t: 'strong', children: [{ t: 'text', v: 'un programa' }] },
          { t: 'text', v: ' que ' },
          { t: 'em', children: [{ t: 'text', v: 'sume' }] },
          { t: 'text', v: ' dos números.' },
        ],
      },
    ]);
  });

  it('código en línea y en bloque, con el lenguaje', () => {
    expect(parseInline('usá `print(x * 2)` acá')).toEqual([
      { t: 'text', v: 'usá ' },
      { t: 'code', v: 'print(x * 2)' },
      { t: 'text', v: ' acá' },
    ]);
    expect(parseMarkdown('```python\nfor i in range(3):\n    print(i)\n```')).toEqual([
      { t: 'code', lang: 'python', text: 'for i in range(3):\n    print(i)' },
    ]);
    // Dentro del código no hay énfasis.
    expect(parseInline('`a*b*c`')).toEqual([{ t: 'code', v: 'a*b*c' }]);
  });

  it('listas numeradas y con viñetas, anidadas', () => {
    const [l] = parseMarkdown('1. Pedí un número\n2. Mostrá:\n   - el doble\n   - el triple\n3. Fin');
    expect(l).toMatchObject({ t: 'list', ordered: true, start: 1 });
    const items = (l as { items: unknown[][] }).items;
    expect(items).toHaveLength(3);
    expect(items[1]).toEqual([
      { t: 'p', children: [{ t: 'text', v: 'Mostrá:' }] },
      {
        t: 'list',
        ordered: false,
        start: 1,
        items: [[{ t: 'p', children: [{ t: 'text', v: 'el doble' }] }], [{ t: 'p', children: [{ t: 'text', v: 'el triple' }] }]],
      },
    ]);
  });

  it('tabla de ejemplos de entrada y salida', () => {
    const [t] = parseMarkdown('| Entrada | Salida |\n|:--|--:|\n| 3 | 6 |\n| `-1` | -2 |');
    expect(t).toMatchObject({ t: 'table', align: ['left', 'right'] });
    expect((t as { rows: unknown[] }).rows).toHaveLength(2);
  });

  it('citas y línea horizontal', () => {
    expect(parseMarkdown('> Ojo: *no* uses `eval`.\n\n---')).toEqual([
      {
        t: 'quote',
        children: [
          {
            t: 'p',
            children: [{ t: 'text', v: 'Ojo: ' }, { t: 'em', children: [{ t: 'text', v: 'no' }] }, { t: 'text', v: ' uses ' }, { t: 'code', v: 'eval' }, { t: 'text', v: '.' }],
          },
        ],
      },
      { t: 'hr' },
    ]);
  });

  it('el HTML se ve como texto', () => {
    expect(parseMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)>')).toEqual([
      { t: 'p', children: [{ t: 'text', v: '<script>alert(1)</script> <img src=x onerror=alert(1)>' }] },
    ]);
  });

  it('enlaces: solo http, https y mailto', () => {
    expect(parseInline('[docs](https://docs.python.org/es/3/)')).toEqual([
      { t: 'link', href: 'https://docs.python.org/es/3/', children: [{ t: 'text', v: 'docs' }] },
    ]);
    expect(parseInline('[clic](javascript:alert(1))')[0]).toMatchObject({ t: 'link', href: null });
    expect(safeHref('JAVASCRIPT:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,hola')).toBeNull();
    expect(safeHref('mailto:profe@example.com')).toBe('mailto:profe@example.com');
    expect(parseInline('<https://example.com>')[0]).toMatchObject({ t: 'link', href: 'https://example.com' });
  });

  it('las imágenes quedan como su texto alternativo', () => {
    expect(parseInline('![diagrama](https://example.com/a.png)')).toEqual([{ t: 'img', alt: 'diagrama' }]);
  });

  it('guiones bajos dentro de una palabra no son cursiva; los escapes se respetan', () => {
    expect(parseInline('la variable mi_valor_total')).toEqual([{ t: 'text', v: 'la variable mi_valor_total' }]);
    expect(parseInline('2 \\* 3 = 6')).toEqual([{ t: 'text', v: '2 * 3 = 6' }]);
    expect(parseInline('a * b * c')).toEqual([{ t: 'text', v: 'a * b * c' }]);
  });

  it('salto de línea con dos espacios al final', () => {
    expect(parseMarkdown('uno  \ndos')).toEqual([{ t: 'p', children: [{ t: 'text', v: 'uno' }, { t: 'br' }, { t: 'text', v: 'dos' }] }]);
  });
});
