import { TreeFragment, type Tree } from '@lezer/common';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { python } from '../src/app/pylang';

/** Árboles (no buffers) del árbol viejo que el nuevo reutiliza tal cual. */
function reused(oldTree: Tree, newTree: Tree): number {
  const seen = new Set<Tree>();
  const collect = (t: Tree) => {
    seen.add(t);
    for (const c of t.children) if ('children' in c) collect(c as Tree);
  };
  collect(oldTree);
  let n = 0;
  const walk = (t: Tree) => {
    for (const c of t.children) {
      if (!('children' in c)) continue;
      if (seen.has(c as Tree)) n++;
      else walk(c as Tree);
    }
  };
  walk(newTree);
  return n;
}

describe('Python de CodeMirror (pylang)', () => {
  const prog = Array.from({ length: 300 }, (_, i) => `x${i} = ${i}`).join('\n') + '\n';
  const parser = () => {
    const lang = python().language as unknown as { parser: { parse: (s: string, f?: readonly TreeFragment[]) => Tree } };
    return lang.parser;
  };

  it('una edición de un carácter reutiliza el resto del árbol (§6.1)', () => {
    const p = parser();
    const tree = p.parse(prog);
    const at = prog.indexOf('= 150') + 2;
    const next = prog.slice(0, at) + '9' + prog.slice(at);
    const frags = TreeFragment.applyChanges(TreeFragment.addTree(tree), [{ fromA: at, toA: at, fromB: at, toB: at + 1 }]);
    const t2 = p.parse(next, frags);
    expect(t2.toString()).toBe(p.parse(next).toString());
    // Con los buffers de 1024 nodos por defecto, este programa plano no
    // reutilizaba nada: todo vivía en un puñado de buffers.
    expect(reused(tree, t2)).toBeGreaterThan(5);
  });

  it('el editor resalta igual que con el parser por defecto', () => {
    const st = EditorState.create({ doc: 'def f(a):\n    return a + 1\n', extensions: [python()] });
    expect(syntaxTree(st).toString()).toContain('FunctionDefinition');
  });
});
