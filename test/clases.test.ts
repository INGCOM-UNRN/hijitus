/** `class` con bloque propio (M23): modelo, ámbito de clase, bloques y lo que los usa. */
import { describe, expect, it } from 'vitest';
import { moduleStacks, stackBody } from '../src/blocks/convert.js';
import { outlineOf } from '../src/app/outline.js';
import { generate } from '../src/sync/generate.js';
import { allStmts, type Module, type Stmt } from '../src/sync/model.js';
import { attachRanges, indexParsed, printModule } from '../src/sync/print.js';
import { extractFunction } from '../src/sync/refactor.js';
import { analyzeScopes, bindingScope, MODULE_SCOPE, renameInScope, visibleNames } from '../src/sync/scope.js';
import { blocksOf, structure } from './helpers.js';

const find = (m: Module, pred: (s: Stmt) => boolean) => allStmts(m.body).find(pred)!;

const SRC = `x = 10


class Punto(Base):
    """Un punto."""

    x = 0  # atributo de clase
    origen = x

    def __init__(self, x, y=0):
        self.x = x
        self.y = y

    def mover(self, d):
        self.x += d
        return self.x + x


p = Punto(1)
p.nombre = "a"
print(p.x, p.mover(2))
`;

describe('class con bloque propio (M23)', () => {
  it('la clase, sus métodos y self.x tienen bloque, y el texto vuelve igual', async () => {
    const m = await blocksOf(SRC);
    expect(allStmts(m.body).filter((s) => s.kind === 'opaque')).toEqual([]);
    const cls = m.body.find((s) => s.kind === 'class')!;
    expect(cls).toMatchObject({ kind: 'class', name: 'Punto', base: 'Base', doc: '"""Un punto."""' });
    const init = find(m, (s) => s.kind === 'def' && s.name === '__init__');
    expect(init).toMatchObject({ params: ['self', 'x', 'y'] });
    const assign = find(m, (s) => s.kind === 'assign' && s.targets[0]?.kind === 'getattr');
    expect(assign).toMatchObject({ targets: [{ kind: 'getattr', object: { kind: 'name', name: 'self' }, attr: 'x' }] });
    expect(generate(m)).toBe(SRC);
  });

  it('bloques ⇄ modelo: la clase es una pila propia, como un def', async () => {
    const m = await blocksOf(SRC);
    const stacks = moduleStacks(m);
    expect(stacks.map((s) => s.kind)).toEqual(['code', 'def', 'code']);
    expect(stacks[1]!.state.type).toBe('py_class');
    const json = JSON.parse(JSON.stringify(stacks.map((s) => s.state)));
    const back: Module = { body: json.flatMap(stackBody) };
    expect(structure(back)).toEqual(structure(m));
    const idx = indexParsed(m);
    expect(printModule(attachRanges(back, idx), SRC, idx)).toBe(SRC);
  });

  it('lo que queda opaco, con su motivo', async () => {
    const why = async (src: string) => (await blocksOf(src)).body[0] as Stmt & { kind: 'opaque' };
    expect((await why('class C(A, B):\n    pass\n')).why).toContain('a lo sumo una base');
    expect((await why('class C(metaclass=M):\n    pass\n')).why).toContain('a lo sumo una base');
    expect((await why('class C(a.B):\n    pass\n')).why).toContain('a lo sumo una base');
    expect((await why('class C():\n    pass\n')).why).toContain('paréntesis vacíos');
    expect((await why('math.pi = 3\n')).why).toContain('atributo de módulo');
    // Un decorador deja la clase entera opaca.
    expect((await blocksOf('@dataclass\nclass C:\n    x: int\n')).body[0]!.kind).toBe('opaque');
  });

  it('regla de clase de Python: lo del cuerpo de la clase no se ve desde sus métodos', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m);
    const cls = find(m, (s) => s.kind === 'class');
    const mover = find(m, (s) => s.kind === 'def' && s.name === 'mover');
    const ret = find(m, (s) => s.kind === 'return');
    expect([...info.names.get(MODULE_SCOPE)!].sort()).toEqual(['Punto', 'p', 'x']);
    expect([...info.names.get(cls.id)!].sort()).toEqual(['__init__', 'mover', 'origen', 'x']);
    // `x` en el método es la global, no el atributo de clase.
    expect(bindingScope(info, ret.id, 'x')).toBe(MODULE_SCOPE);
    expect(info.parent.get(mover.id)).toBe(MODULE_SCOPE);
    expect(visibleNames(info, ret.id)).not.toContain('origen');
    // En el cuerpo de la clase, `x` es la de la clase.
    const origen = find(m, (s) => s.kind === 'assign' && s.targets[0]?.kind === 'name' && s.targets[0].name === 'origen');
    expect(bindingScope(info, origen.id, 'x')).toBe(cls.id);
    // Un atributo de clase no es una variable local nueva que tapa una global.
    const attr = find(m, (s) => s.kind === 'assign' && info.scopeOf.get(s.id) === cls.id);
    expect(info.shadowing.has(attr.id)).toBe(false);
  });

  it('una clase anidada y sus métodos tampoco ven los nombres de la clase de afuera', async () => {
    const src = 'y = 1\nclass A:\n    y = 2\n    class B:\n        z = y\n        def f(self):\n            return y\n';
    const m = await blocksOf(src);
    const info = analyzeScopes(m);
    const z = find(m, (s) => s.kind === 'assign' && s.targets[0]?.kind === 'name' && s.targets[0].name === 'z');
    const ret = find(m, (s) => s.kind === 'return');
    expect(bindingScope(info, z.id, 'y')).toBe(MODULE_SCOPE);
    expect(bindingScope(info, ret.id, 'y')).toBe(MODULE_SCOPE);
    renameInScope(m, info, MODULE_SCOPE, 'y', 'w');
    expect(generate(m)).toBe('w = 1\nclass A:\n    y = 2\n    class B:\n        z = w\n        def f(self):\n            return w\n');
  });

  it('renombrar la global x toca los métodos, pero no el atributo de clase ni self.x', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m);
    renameInScope(m, info, MODULE_SCOPE, 'x', 'w');
    expect(generate(m)).toBe(
      SRC.replace('x = 10', 'w = 10').replace('return self.x + x', 'return self.x + w').replace('print(p.x,', 'print(p.x,'),
    );
    // Renombrar el atributo de clase: solo el cuerpo de la clase.
    const m2 = await blocksOf(SRC);
    const info2 = analyzeScopes(m2);
    const cls = find(m2, (s) => s.kind === 'class');
    renameInScope(m2, info2, cls.id, 'x', 'cero');
    expect(generate(m2)).toBe(SRC.replace('    x = 0  #', '    cero = 0  #').replace('origen = x', 'origen = cero'));
  });

  it('el esquema muestra las clases con sus métodos', async () => {
    const o = outlineOf(await blocksOf(SRC));
    expect(o.map((x) => [x.kind, x.label, x.children.map((c) => c.label)])).toEqual([
      ['class', 'Punto(Base)', ['__init__(self, x, y)', 'mover(self, d)']],
      ['main', 'Código principal', []],
    ]);
  });

  it('extraer función: no desde el cuerpo de la clase ni con una clase en el tramo; sí desde un método', async () => {
    const m = await blocksOf(SRC);
    const at = (needle: string) => allStmts(m.body).find((s) => s.range?.from === SRC.indexOf(needle))!.id;
    const inClass = extractFunction(SRC, m, at('origen = x'), 1, 'f', '    ');
    expect(inClass).toEqual({ ok: false, error: 'El tramo está en el cuerpo de una clase: no se puede extraer.' });
    const withClass = extractFunction(SRC, m, at('class Punto'), 1, 'f', '    ');
    expect(withClass).toEqual({ ok: false, error: 'El tramo tiene una clase: no se puede extraer.' });
    const fromMethod = extractFunction(SRC, m, at('self.x += d'), 1, 'f', '    ');
    expect(fromMethod.ok && fromMethod.edit.params).toEqual(['self', 'd']);
    const sup = 'class A(B):\n    def __init__(self):\n        super().__init__()\n';
    const ms = await blocksOf(sup);
    const call = allStmts(ms.body).find((s) => s.kind === 'expr')!;
    expect(extractFunction(sup, ms, call.id, 1, 'f', '    ')).toEqual({ ok: false, error: 'El tramo usa super(): fuera del método de la clase no funcionaría.' });
  });
});
