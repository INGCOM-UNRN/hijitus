/** Extraer una función (M67). */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractFunction } from '../src/sync/refactor.js';
import { allStmts, childBodies, type Module, type Stmt } from '../src/sync/model.js';
import { applyChanges } from '../src/app/textcmds.js';
import { blocksOf, judge, loadCorpus } from './helpers.js';

const root = path.resolve(__dirname, '..');

/** Corre programas en CPython (`tools/pyrun.py`). */
function run(jobs: { src: string; stdin: string }[]): { out: string; error: string | null; ms: number }[] {
  const out = execFileSync('python3', ['-I', path.join(root, 'tools/pyrun.py')], {
    input: JSON.stringify(jobs),
    maxBuffer: 256 * 1024 * 1024,
    timeout: 600_000,
  });
  return JSON.parse(out.toString('utf8'));
}

function idAt(m: Module, src: string, needle: string): string {
  const pos = src.indexOf(needle);
  const s = allStmts(m.body).find((x) => x.range?.from === pos);
  if (!s) throw new Error(`no hay sentencia en ${needle}`);
  return s.id;
}

async function extract(src: string, needle: string, count: number, name = 'nueva') {
  const m = await blocksOf(src);
  const r = extractFunction(src, m, idAt(m, src, needle), count, name, '    ');
  return r.ok ? { text: applyChanges(src, r.edit.changes), edit: r.edit } : { error: r.error };
}

describe('extraer una función (M67)', () => {
  it('en el módulo: parámetros (lo que se lee y ya estaba) y return (lo que se usa después)', async () => {
    const src = 'a = 2\nb = 3\nc = a * b\nd = c + 1\nprint(c, d)\n';
    const r = await extract(src, 'c = a', 2);
    expect(r.text).toBe('a = 2\nb = 3\ndef nueva(a, b):\n    c = a * b\n    d = c + 1\n    return c, d\n\n\nc, d = nueva(a, b)\nprint(c, d)\n');
    expect(r.text!.slice(r.edit!.anchor, r.edit!.head)).toBe('nueva');
  });

  it('dentro de una función: el def va antes, y lo que se acumula entra y sale', async () => {
    const src = 'def suma(xs):\n    total = 0\n    for x in xs:\n        total = total + x\n    return total\n\n\nprint(suma([1, 2, 3]))\n';
    const r = await extract(src, 'total = total', 1, 'acumular');
    expect(r.text).toBe(
      'def acumular(total, x):\n    total = total + x\n    return total\n\n\ndef suma(xs):\n    total = 0\n    for x in xs:\n        total = acumular(total, x)\n    return total\n\n\nprint(suma([1, 2, 3]))\n',
    );
    expect(run([{ src: r.text!, stdin: '' }])[0]!.out).toBe('6\n');
  });

  it('sin nada que devolver ni recibir: una llamada sola; lo que solo se usa adentro no sale', async () => {
    const r = await extract('print("hola")\ntmp = 1\nprint(tmp)\nprint("chau")\n', 'tmp = 1', 2);
    expect(r.text).toBe('print("hola")\ndef nueva():\n    tmp = 1\n    print(tmp)\n\n\nnueva()\nprint("chau")\n');
  });

  it('una función que lee una global asignada en el tramo: la global vuelve', async () => {
    const src = 'def f():\n    return n * 2\n\n\nn = 5\nprint(f())\n';
    const r = await extract(src, 'n = 5', 1);
    expect(r.text).toContain('n = nueva()\n');
    expect(run([{ src: r.text!, stdin: '' }])[0]!.out).toBe('10\n');
  });

  it('rechaza return, break o continue de afuera, opacos, funciones anidadas y nombres ocupados', async () => {
    expect((await extract('def f():\n    x = 1\n    return x\n', 'x = 1', 2)).error).toMatch(/return/);
    expect((await extract('for i in range(3):\n    print(i)\n    break\n', 'print', 2)).error).toMatch(/break/);
    expect((await extract('for i in range(3):\n    if i:\n        continue\n', 'if i', 1)).error).toMatch(/continue/);
    // Un break de un bucle del propio tramo sí se puede.
    expect((await extract('while True:\n    break\nprint(1)\n', 'while', 1)).text).toContain('def nueva():\n    while True:\n        break\n');
    expect((await extract('x = [*range(3)]\n', 'x =', 1)).error).toMatch(/opac/);
    expect((await extract('def f():\n    def g():\n        y = 1\n        print(y)\n', 'y = 1', 1)).error).toMatch(/anidada/);
    expect((await extract('def nueva():\n    pass\n\n\nx = 1\n', 'x = 1', 1)).error).toMatch(/Ya hay algo/);
  });
});

/** Tramos de sentencias simples (1 a 3 seguidas) de cada cuerpo, salvo los de funciones anidadas. */
function simpleSpans(m: Module): { id: string; count: number }[] {
  const simple = (s: Stmt) => s.kind === 'assign' || s.kind === 'aug_assign' || s.kind === 'expr';
  const out: { id: string; count: number }[] = [];
  const visit = (body: Stmt[], depth: number) => {
    if (depth <= 1)
      for (let i = 0; i < body.length; i++)
        for (let n = 1; n <= 3 && i + n <= body.length && simple(body[i + n - 1]!); n++) if (simple(body[i]!)) out.push({ id: body[i]!.id, count: n });
    for (const s of body) for (const b of childBodies(s)) visit(b, depth + (s.kind === 'def' ? 1 : 0));
  };
  visit(m.body, 0);
  return out;
}

describe('extraer una función en el corpus (M67)', () => {
  it('cualquier tramo de sentencias simples da un programa válido con la misma salida (CPython)', async () => {
    // Entrada de sobra para los input(): números, que sirven también como texto.
    const stdin = Array.from({ length: 200 }, (_, i) => String((i % 7) + 1)).join('\n') + '\n';
    const jobs: { name: string; src: string; out: string }[] = [];
    let rejected = 0;
    for (const { name, src } of loadCorpus()) {
      const m = await blocksOf(src);
      for (const { id, count } of simpleSpans(m)) {
        const r = extractFunction(src, m, id, count, 'funcion_extraida', '    ');
        if (!r.ok) {
          rejected++;
          continue;
        }
        jobs.push({ name: `${name} (${id}, ${count})`, src, out: applyChanges(src, r.edit.changes) });
      }
    }
    expect(jobs.length).toBeGreaterThan(1000);
    // Todos compilan.
    const j = judge(jobs.map((x) => x.out));
    jobs.forEach((x, i) => expect(j[i]!.error, `${x.name}\n${x.out}`).toBeNull());
    // Y dan lo mismo que el original: la misma salida y el mismo tipo de error. Dentro de una
    // función, leer un nombre sin valor es UnboundLocalError, que es un NameError.
    const kind = (r: { out: string; error: string | null }) => ({
      out: r.out,
      error: r.error && r.error.split(':')[0]!.replace('UnboundLocalError', 'NameError'),
    });
    const originals = [...new Set(jobs.map((x) => x.src))];
    const ro = new Map(run(originals.map((src) => ({ src, stdin }))).map((r, i) => [originals[i]!, r]));
    // Los que no terminan (esperan algo que la entrada no da) no dicen nada, y los lentos (el turtle
    // de CPython abre una ventana) se repetirían en cada tramo: se dejan afuera.
    const runs = jobs.filter((x) => ro.get(x.src)!.ms < 300);
    const rx = run(runs.map((x) => ({ src: x.out, stdin })));
    runs.forEach((x, i) => expect(kind(rx[i]!), `${x.name}\n${x.out}\n${JSON.stringify(rx[i])}`).toEqual(kind(ro.get(x.src)!)));
    expect(runs.length).toBeGreaterThan(1000);
    console.log(`extraer: ${jobs.length} tramos probados, ${rejected} rechazados`);
  }, 600_000);
});
