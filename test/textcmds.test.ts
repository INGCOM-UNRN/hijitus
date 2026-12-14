/** Comandos del editor por sentencia (M51–M53, M55, M60). */
import { describe, expect, it } from 'vitest';
import { applyChanges, duplicateStmt, indentForBlankLine, mixedIndent, moveStmt, normalizeIndent, reindentPaste, toggleDraft } from '../src/app/textcmds.js';
import { blocksOf, judge } from './helpers.js';

const at = (src: string, needle: string) => {
  const i = src.indexOf(needle);
  if (i < 0) throw new Error(`no está: ${needle}`);
  return i;
};

/** El texto después de un comando, y que siga siendo Python válido. */
function valid(src: string) {
  const [j] = judge([src]);
  expect(j!.error).toBeNull();
}

describe('borrador desde el texto (M51)', () => {
  const SRC = 'x = 1\nif x:\n    s = """uno\n  dos"""\n\n    print(s)\ny = 2\n';

  it('un if con su cuerpo (y un string de varias líneas) va y vuelve igual', async () => {
    const m = await blocksOf(SRC);
    const e = toggleDraft(SRC, m, at(SRC, 'if'), at(SRC, 'if'))!;
    const drafted = applyChanges(SRC, e.changes);
    expect(drafted).toBe(
      'x = 1\n# [borrador] if x:\n# [borrador]     s = """uno\n# [borrador]   dos"""\n# [borrador]\n# [borrador]     print(s)\ny = 2\n',
    );
    const d = await blocksOf(drafted);
    expect(d.body.map((s) => s.kind)).toEqual(['assign', 'draft', 'assign']);
    const draft = d.body[1]!;
    if (draft.kind !== 'draft') throw new Error();
    expect(draft.body.map((s) => s.kind)).toEqual(['if']);
    // La selección abarca el borrador.
    expect(drafted.slice(e.anchor, e.head)).toBe(drafted.split('\n').slice(1, 6).join('\n'));
    const back = toggleDraft(drafted, d, at(drafted, '# [borrador] if'), at(drafted, '# [borrador] if'))!;
    expect(applyChanges(drafted, back.changes)).toBe(SRC);
  });

  it('en una sentencia del cuerpo convierte solo esa; si el cuerpo queda sin código, lleva ...', async () => {
    const src = 'for i in range(3):\n    print(i)\n';
    const m = await blocksOf(src);
    const e = toggleDraft(src, m, at(src, 'print'), at(src, 'print'))!;
    const out = applyChanges(src, e.changes);
    expect(out).toBe('for i in range(3):\n    ...\n    # [borrador] print(i)\n');
    valid(out);
    expect(e.lineMap).toEqual([[2, 3]]);
  });

  it('una selección de varias sentencias es un solo borrador; mezclada con borradores, convierte el resto', async () => {
    const src = 'a = 1\nb = 2\n# [borrador] c = 3\nd = 4\n';
    const m = await blocksOf(src);
    const e = toggleDraft(src, m, at(src, 'b ='), at(src, 'd =') + 1)!;
    expect(applyChanges(src, e.changes)).toBe('a = 1\n# [borrador] b = 2\n# [borrador] c = 3\n# [borrador] d = 4\n');
  });

  it('dos sentencias en una misma línea se convierten juntas', async () => {
    const src = 'a = 1; b = 2\n';
    const m = await blocksOf(src);
    const e = toggleDraft(src, m, 0, src.length - 1)!;
    expect(applyChanges(src, e.changes)).toBe('# [borrador] a = 1; b = 2\n');
  });
});

describe('mover una sentencia entera (M52)', () => {
  it('un for sube por encima de un def, entero', async () => {
    const src = 'def f():\n    return 1\n\nfor i in range(3):\n    print(i)\n    print(i * 2)\n';
    const m = await blocksOf(src);
    const e = moveStmt(src, m, at(src, 'for'), -1)!;
    const out = applyChanges(src, e.changes);
    expect(out).toBe('for i in range(3):\n    print(i)\n    print(i * 2)\n\ndef f():\n    return 1\n');
    valid(out);
    expect(out.slice(e.head, e.head + 3)).toBe('for');
    // Los breakpoints van con sus líneas: print(i) pasa de la 5 a la 2; return, de la 2 a la 6.
    expect(e.lineMap).toContainEqual([5, 2]);
    expect(e.lineMap).toContainEqual([2, 6]);
  });

  it('al final de un cuerpo sale de la sentencia y se re-sangra; el cuerpo vacío lleva ...', async () => {
    const src = 'def f():\n    while x:\n        x -= 1\n';
    const m = await blocksOf(src);
    const e = moveStmt(src, m, at(src, 'while'), 1)!;
    const out = applyChanges(src, e.changes);
    expect(out).toBe('def f():\n    ...\nwhile x:\n    x -= 1\n');
    valid(out);
    expect(out.slice(e.head, e.head + 5)).toBe('while');
  });

  it('al principio de un cuerpo sale antes de la cabecera', async () => {
    const src = 'if c:\n    for i in a:\n        print(i)\n    y = 1\n';
    const m = await blocksOf(src);
    const out = applyChanges(src, moveStmt(src, m, at(src, 'for'), -1)!.changes);
    expect(out).toBe('for i in a:\n    print(i)\nif c:\n    y = 1\n');
    valid(out);
  });

  it('fuera de una cabecera devuelve null (rige el movimiento por línea); sin adónde ir, no cambia nada', async () => {
    const src = 'for i in a:\n    print(i)\n';
    const m = await blocksOf(src);
    expect(moveStmt(src, m, at(src, 'print'), 1)).toBeNull();
    expect(moveStmt(src, m, at(src, 'for'), -1)!.changes).toEqual([]);
  });

  it('una cabecera con else: sube intercambiándose con la hermana anterior', async () => {
    const src = 'x = 0\nif x:\n    a()\nelse:\n    b()\n';
    const m = await blocksOf(src);
    const out = applyChanges(src, moveStmt(src, m, at(src, 'if'), -1)!.changes);
    expect(out).toBe('if x:\n    a()\nelse:\n    b()\nx = 0\n');
  });
});

describe('duplicar una sentencia entera (M53)', () => {
  it('duplica un while con su cuerpo, debajo', async () => {
    const src = 'while n > 0:\n    n -= 1\nprint(n)\n';
    const m = await blocksOf(src);
    const e = duplicateStmt(src, m, at(src, 'while'))!;
    const out = applyChanges(src, e.changes);
    expect(out).toBe('while n > 0:\n    n -= 1\nwhile n > 0:\n    n -= 1\nprint(n)\n');
    expect(e.head).toBe(at(out, 'while n > 0:\n    n -= 1\nprint') );
    expect(duplicateStmt(src, m, at(src, 'n -='))).toBeNull();
  });
});

describe('sangría mezclada (M55)', () => {
  const MIX = 'def f():\n\tif x:\n\t\treturn 1\n\treturn 2\n\ndef g():\n    # comentario\n    y = [1,\n\t2]\n    return y\n';

  it('detecta tabs y espacios en las sangrías (no en continuaciones ni comentarios)', () => {
    expect(mixedIndent(MIX)).toBe(true);
    expect(mixedIndent('def f():\n\treturn [1,\n    2]\n')).toBe(false);
    expect(mixedIndent('def f():\n    return 1\n')).toBe(false);
  });

  it('convierte todo a la unidad del archivo con el mismo AST', () => {
    const out = normalizeIndent(MIX, '    ');
    expect(out).toBe('def f():\n    if x:\n        return 1\n    return 2\n\ndef g():\n    # comentario\n    y = [1,\n\t2]\n    return y\n');
    expect(mixedIndent(out)).toBe(false);
    const [a, b] = judge([MIX, out]);
    expect(b!.error).toBeNull();
    expect(b!.ast).toBe(a!.ast);
    expect(b!.comments).toEqual(a!.comments);
  });

  it('no toca el interior de un string multilínea', () => {
    const src = 'def f():\n\ts = """\n    a\n\tb"""\n    \n\treturn s\n';
    const out = normalizeIndent(src, '  ');
    expect(out).toBe('def f():\n  s = """\n    a\n\tb"""\n    \n  return s\n');
    const [a, b] = judge([src, out]);
    expect(b!.ast).toBe(a!.ast);
  });
});

describe('pegar re-sangrando (M60)', () => {
  it('un bloque sangrado con tabs, dentro de un for con 4 espacios', () => {
    const pasted = '\tif i % 2:\n\t\tprint(i)\n\telse:\n\t\ts = """\n\tno\n"""\n';
    const out = reindentPaste(pasted, '    ', '    ');
    expect(out).toBe('    if i % 2:\n        print(i)\n    else:\n        s = """\n\tno\n"""\n');
    const prog = 'for i in range(4):\n' + out;
    valid(prog);
  });

  it('copiado desde la mitad de una línea: el nivel base sale de la línea siguiente', () => {
    expect(reindentPaste('for x in xs:\n            print(x)\n        y = 1', '  ', '  ')).toBe('  for x in xs:\n    print(x)\n  y = 1');
  });

  it('la sangría de una línea en blanco sale de la anterior', () => {
    const src = 'for i in a:\n\n';
    expect(indentForBlankLine(src, 2, '    ')).toBe('    ');
    expect(indentForBlankLine('x = 1\n    \n', 2, '    ')).toBe('');
  });
});

describe('borrador por líneas, con un error de sintaxis (M51)', () => {
  it('prefija en la columna de la línea menos sangrada y vuelve', async () => {
    const { toggleDraftLines } = await import('../src/app/textcmds.js');
    const src = 'if x:\n    y = (\n    print(1\n';
    const e = toggleDraftLines(src, src.indexOf('y'), src.indexOf('print(1') + 3);
    const out = applyChanges(src, e.changes);
    expect(out).toBe('if x:\n    # [borrador] y = (\n    # [borrador] print(1\n');
    expect(applyChanges(out, toggleDraftLines(out, out.indexOf('# [borrador] y'), out.length - 1).changes)).toBe(src);
  });
});
