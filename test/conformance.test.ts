/**
 * Conformidad de parsers (SPEC §2.1, §6.3): Tree-sitter (más el chequeo de
 * lint.ts) y CPython coinciden en aceptar o rechazar cada archivo del
 * corpus, un set de casos límite de sintaxis y programas aleatorios.
 */
import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import { extraSyntaxIssues } from '../src/sync/lint.js';
import { Gen, rng } from './gen.js';
import { getParser, judge, loadCorpus } from './helpers.js';

/** Casos que CPython rechaza. */
const REJECT: [string, string][] = [
  ['print de Python 2', 'print "hola"\n'],
  ['falta dos puntos', 'if x\n    pass\n'],
  ['paréntesis sin cerrar', 'x = (1 + 2\n'],
  ['string sin cerrar', 'x = "hola\n'],
  ['sangría inesperada', 'x = 1\n    y = 2\n'],
  ['falta sangría', 'if x:\npass\n'],
  ['dedent inconsistente', 'if x:\n        a = 1\n    b = 2\n'],
  ['tabs y espacios mezclados', 'if x:\n\ta = 1\n        b = 2\n'],
  ['bloque vacío al final', 'def f():\n'],
  ['bloque vacío en el medio', 'for i in x:\nprint(i)\n'],
  ['asignación a literal', '1 = x\n'],
  ['asignación a llamada', 'f() = 1\n'],
  ['keyword como nombre', 'class = 1\n'],
  ['else suelto', 'else:\n    pass\n'],
  ['número con cero adelante', 'x = 012\n'],
  ['operador incompleto', 'x = 1 +\n'],
  ['emoji como nombre', '🐍 = 1\n'],
  ['sangría inesperada después de comentario', '# c\n  x = 1\n'],
];

/** Casos válidos que podrían confundir al chequeo de sangría. */
const ACCEPT: [string, string][] = [
  ['f-strings anidados (PEP 701)', 'x = f"{"a" + f"{1}"}"\n'],
  ['f-string con formato', 'x = f"{3.14159:.2f} {y!r:>10}"\n'],
  ['walrus', 'if (n := 10) > 5:\n    pass\n'],
  ['match', 'match x:\n    case [1, *r]:\n        pass\n    case _:\n        pass\n'],
  ['comentario con sangría rara', 'if x:\n    a = 1\n  # raro\n    b = 2\n'],
  ['comentario después de los dos puntos', 'if x:  # c\n    pass\n'],
  ['string multilínea sin sangría', 'x = """\n  hola\nfin"""\ny = 1\n'],
  ['corchetes multilínea', 'x = [\n1,\n        2]\ny = 3\n'],
  ['dict multilínea con dos puntos al final', 'd = {\n    "a":\n        1,\n}\n'],
  ['continuación con barra', 'x = 1 + \\\n2\n'],
  ['if de una línea', 'if x: pass\nwhile y: y -= 1\n'],
  ['lambda', 'f = lambda: 0\ng = lambda a, b=2, *c, **d: a\n'],
  ['slice y anotación', 'x: int = a[1:]\ny: str\n'],
  ['tabs consistentes', 'if x:\n\ta = 1\n\tif y:\n\t\tb = 2\n'],
  ['CRLF', 'if x:\r\n    pass\r\nelse:\r\n    y = 1\r\n'],
  ['líneas en blanco con espacios', 'if x:\n    a = 1\n        \n    b = 2\n'],
  ['dedent de varios niveles', 'def f():\n    for i in x:\n        if i:\n            pass\ny = 1\n'],
  ['string con # y comillas escapadas', 'x = "a # b \\" c"  # d\n'],
  ['decorador y clase', '@dec\nclass A:\n    def f(self):\n        pass\n'],
  ['async y await', 'async def f():\n    await g()\n'],
  ['genéricos y type (3.12)', 'type P = tuple[int, int]\ndef f[T](x: T) -> T:\n    return x\n'],
  ['except*', 'try:\n    pass\nexcept* ValueError:\n    pass\n'],
  ['identificadores unicode', 'año = 1\nñandú = año\n'],
  ['archivo vacío', ''],
  ['solo comentarios y líneas en blanco', '# a\n\n   # b\n'],
  ['return/break fuera de lugar (los rechaza compile, no el parser)', 'return 1\nbreak\n'],
  ['cero solo y con guiones bajos', 'x = 0\ny = 0_0\nz = 00\nw = 1_000\n'],
];

async function tsAccepts(src: string): Promise<{ ok: boolean; why: string }> {
  const p = await getParser();
  const tree = p.parse(src);
  if (tree.rootNode.hasError) return { ok: false, why: 'Tree-sitter: ERROR/MISSING' };
  const issues = extraSyntaxIssues(tree, src);
  return issues.length ? { ok: false, why: issues[0]!.message } : { ok: true, why: '' };
}

async function check(cases: [string, string][]) {
  const js = judge(cases.map((c) => c[1]));
  for (const [i, [name, src]] of cases.entries()) {
    const ts = await tsAccepts(src);
    const py = js[i]!.error === null;
    expect(ts.ok, `${name}: Tree-sitter ${ts.ok ? 'acepta' : `rechaza (${ts.why})`}, CPython ${py ? 'acepta' : `rechaza (${js[i]!.error})`}`).toBe(py);
  }
}

describe('conformidad Tree-sitter vs. CPython (SPEC §2.1, §6.3)', () => {
  it('casos que CPython rechaza', () => check(REJECT));
  it('casos válidos', () => check(ACCEPT));
  it('corpus de round-trip', () => check(loadCorpus().map((c) => [c.name, c.src])));
  it('programas aleatorios generados por G', async () => {
    const g = new Gen(rng(4242));
    const texts = Array.from({ length: 500 }, () => generate(g.module()));
    await check(texts.map((t, i) => [`aleatorio ${i}\n${t}`, t]));
  });
});

describe('mensajes de los errores de sangría', () => {
  it('apuntan a la línea correcta, en español', async () => {
    const p = await getParser();
    const src = 'if x:\n    a = 1\n      b = 2\n';
    const [issue] = extraSyntaxIssues(p.parse(src), src);
    expect(src.slice(issue!.range.from, issue!.range.to)).toBe('      b = 2');
    expect(issue!.message).toContain('Sangría inesperada');
  });
});
