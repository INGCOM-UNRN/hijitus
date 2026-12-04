import { describe, expect, it } from 'vitest';
import { moduleStacks, setInteriorFn, stackBody } from '../src/blocks/convert.js';
import type { Module } from '../src/sync/model.js';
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
