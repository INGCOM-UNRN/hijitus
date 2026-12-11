import { describe, expect, it } from 'vitest';
import { moduleStacks, setInteriorFn, stackBody } from '../src/blocks/convert.js';
import type { Module, Stmt } from '../src/sync/model.js';
import { childBodies, deriveDraftIds } from '../src/sync/model.js';
import { attachRanges, indexParsed, printModule, stringInteriorLines } from '../src/sync/print.js';
import { generate } from '../src/sync/generate.js';
import { blocksOf, loadCorpus, structure } from './helpers.js';

setInteriorFn(stringInteriorLines);

describe('modelo ⇄ JSON de Blockly', () => {
  for (const { name, src } of loadCorpus()) {
    it(`${name}: ida y vuelta sin pérdida, y el texto se reimprime igual`, async () => {
      const m = await blocksOf(src);
      const stacks = moduleStacks(m);
      const json = JSON.parse(JSON.stringify(stacks.map((s) => s.state)));
      const back: Module = { body: json.flatMap(stackBody) };
      expect(structure(back)).toEqual(structure(m));
      const idx = indexParsed(m);
      expect(printModule(attachRanges(back, idx), src, idx)).toBe(src);
    });
  }

  it('dos borradores contiguos en la misma pila siguen siendo dos (§2.5)', async () => {
    // Separados por una línea en blanco en el texto, se dibujan como una sola
    // cadena de bloques deshabilitados: el primer bloque de cada uno la corta.
    for (const src of [
      'x = 1\n# [borrador] a = 1\n\n# [borrador] b = 2\nprint(x)\n',
      'x = 1\n# [borrador] a = 1\n\n\n# [borrador] def f(a):\n# [borrador]     return a\n\n\n# [borrador] if x:\n',
      'def g():\n    # [borrador] a = 1\n\n    # [borrador] b = 2\n    return 3\n',
    ]) {
      const m = await blocksOf(src);
      const json = JSON.parse(JSON.stringify(moduleStacks(m).map((s) => s.state)));
      const back: Module = { body: json.flatMap(stackBody) };
      expect(structure(back), src).toEqual(structure(m));
      const idx = indexParsed(m);
      expect(printModule(attachRanges(back, idx), src, idx)).toBe(src);
    }
  });

  it('los IDs de un borrador anidado en otro coinciden con los de sus bloques', async () => {
    // Un `def` deshabilitado con un borrador adentro: el texto (reconcile →
    // deriveDraftIds) y el lienzo (expandDraft) tienen que dar los mismos IDs.
    const src = '# [borrador] def f(a):\n# [borrador]     # [borrador] a * 2\n# [borrador]     return a\nprint(1)\n';
    const m = await blocksOf(src);
    for (const s of m.body) if (s.kind === 'draft') deriveDraftIds(s);
    const json = JSON.parse(JSON.stringify(moduleStacks(m).map((s) => s.state)));
    const back: Module = { body: json.flatMap(stackBody) };
    // `allStmts` no entra en los borradores: acá sí.
    const ids = (body: Stmt[]): string[] =>
      body.flatMap((s) => [`${s.kind}:${s.id}`, ...(s.kind === 'draft' ? ids(s.body) : childBodies(s).flatMap(ids))]);
    expect(ids(m.body).some((x) => x.startsWith('draft:') && x.includes('^'))).toBe(true);
    expect(ids(back.body)).toEqual(ids(m.body));
  });

  it('deshabilitar una sentencia con un string multilínea prefija cada línea (§2.5)', async () => {
    const src = 'def f():\n    x = 1\n    for d in "ab":\n        t = \"\"\"no\nconvertible\"\"\"\n        print(t)\n    return x\n';
    const m = await blocksOf(src);
    const [def] = JSON.parse(JSON.stringify(moduleStacks(m).map((s) => s.state)));
    // El for es la segunda sentencia del cuerpo del def.
    def.inputs.DO.block.next.block.disabledReasons = ['MANUALLY_DISABLED'];
    const back: Module = { body: stackBody(def) };
    const idx = indexParsed(m);
    const out = printModule(attachRanges(back, idx), src, idx);
    expect(out).toBe(
      'def f():\n    x = 1\n    # [borrador] for d in "ab":\n    # [borrador]     t = \"\"\"no\n    # [borrador] convertible\"\"\"\n    # [borrador]     print(t)\n    return x\n',
    );
    // Y vuelve a leerse como el mismo borrador.
    expect(structure(await blocksOf(out))).toEqual(structure(back));
  });

  it('un borrador directamente adentro de otro va como opaco y vuelve igual', async () => {
    for (const src of [
      '# [borrador] while x:\n# [borrador]     # [borrador] y = 1\nprint(1)\n',
      '# [borrador] x = 1\n# [borrador] # [borrador] y = 2\nprint(1)\n',
    ]) {
      const m = await blocksOf(src);
      expect(m.body[0]).toMatchObject({ kind: 'draft', body: [{ kind: 'opaque' }] });
      const json = JSON.parse(JSON.stringify(moduleStacks(m).map((s) => s.state)));
      const back: Module = { body: json.flatMap(stackBody) };
      expect(structure(back), src).toEqual(structure(m));
      const idx = indexParsed(m);
      expect(printModule(attachRanges(back, idx), src, idx)).toBe(src);
    }
  });

  it('un bloque que se deshabilita junto a un borrador se suma a ese borrador', async () => {
    const src = 'x = 1\n# [borrador] a = 1\nb = 2\n';
    const m = await blocksOf(src);
    const [stack] = JSON.parse(JSON.stringify(moduleStacks(m).map((s) => s.state)));
    stack.next.block.next.block.disabledReasons = ['MANUALLY_DISABLED'];
    const back: Module = { body: stackBody(stack) };
    expect(back.body.map((s) => s.kind)).toEqual(['assign', 'draft']);
    const idx = indexParsed(m);
    expect(printModule(attachRanges(back, idx), src, idx)).toBe('x = 1\n# [borrador] a = 1\n# [borrador] b = 2\n');
  });

  it('cada def es su propia pila y el código de módulo se agrupa', async () => {
    const m = await blocksOf('x = 1\ny = 2\ndef f():\n    pass\nprint(f())\n');
    expect(moduleStacks(m).map((s) => s.kind)).toEqual(['code', 'def', 'code']);
  });

  it('los IDs de bloque son únicos', async () => {
    for (const { src } of loadCorpus()) {
      const m = await blocksOf(src);
      const ids: string[] = [];
      const visit = (b: any) => {
        if (!b || typeof b !== 'object') return;
        if (typeof b.type === 'string' && b.id) ids.push(b.id);
        Object.values(b).forEach(visit);
      };
      moduleStacks(m).forEach((s) => visit(s.state));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('punto de entrada (py_main)', () => {
  const types = async (src: string) => moduleStacks(await blocksOf(src)).flatMap((s) => {
    const out: string[] = [];
    for (let b: any = s.state; b; b = b.next?.block) out.push(b.type);
    return out;
  });

  it('se reconoce con las dos comillas y en los dos órdenes', async () => {
    expect(await types('if __name__ == "__main__":\n    main()\n')).toEqual(['py_main']);
    expect(await types("if __name__ == '__main__':\n    main()\n")).toEqual(['py_main']);
    expect(await types('if "__main__" == __name__:\n    main()\n')).toEqual(['py_main']);
  });

  it('con else, elif u otra comparación es un if común', async () => {
    expect(await types('if __name__ == "__main__":\n    a()\nelse:\n    b()\n')).toEqual(['py_if']);
    expect(await types('if __name__ == "__main__":\n    a()\nelif x:\n    b()\n')).toEqual(['py_if']);
    expect(await types('if __name__ != "__main__":\n    a()\n')).toEqual(['py_if']);
    expect(await types('if nombre == "__main__":\n    a()\n')).toEqual(['py_if']);
  });

  it('un bloque nuevo emite la forma canónica', () => {
    const back: Module = { body: stackBody({ type: 'py_main', id: 'm' } as any) };
    expect(generate(back)).toBe('if __name__ == "__main__":\n    ...\n');
  });
});

describe('argumentos por nombre (CALL_KWARGS)', () => {
  const call = async (src: string) => {
    const m = await blocksOf(src);
    const s = m.body[0]!;
    return s.kind === 'expr' ? s.value : null;
  };

  it('las funciones de lienzo y turtle con sus argumentos por nombre tienen bloque', async () => {
    for (const src of [
      'lienzo.rect(0, 0, 10, 10, "red", relleno=True)\n',
      'lienzo.linea(0, 0, 9, 9, color="blue", grosor=3)\n',
      'lienzo.circulo(5, 5, 2, relleno=True)\n',
      'lienzo.texto(1, 2, "hola", tamaño=20, color="white")\n',
      'turtle.circle(50, extent=180)\n',
      'turtle.write("fin", align="center")\n',
      'print(1, 2, sep="", end="")\n',
    ]) {
      expect((await call(src))?.kind, src).toBe('call');
    }
    const v = await call('lienzo.texto(1, 2, "hola", tamaño=20, color="white")\n');
    expect(v?.kind === 'call' && v.kwargs.map((k) => k.name)).toEqual(['tamaño', 'color']);
  });

  it('un argumento por nombre ajeno a la función, o repetido, va a opaco', async () => {
    for (const src of [
      'lienzo.rect(0, 0, 10, 10, grosor=2)\n',
      'print(1, color="red")\n',
      'f(x=1)\n',
      'lienzo.rect(0, 0, 1, 1, relleno=True, relleno=False)\n',
    ]) {
      expect((await call(src))?.kind, src).toBe('opaque');
    }
  });
});
