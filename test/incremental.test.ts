/**
 * Parseo incremental (SPEC §2.1): después de editar el árbol anterior con la
 * edición calculada, el árbol nuevo tiene que ser idéntico al de un parseo
 * desde cero, también con tildes, ñ y emojis antes del punto editado.
 */
import { describe, expect, it } from 'vitest';
import { PyParser } from '../src/sync/parser.js';
import { getParser, loadCorpus } from './helpers.js';
import { rng } from './gen.js';
import path from 'node:path';
import type { Node } from 'web-tree-sitter';

/** Estructura y posiciones (índices y fila/columna) de todos los nodos. */
function dump(n: Node): string {
  const out: string[] = [];
  const walk = (x: Node) => {
    out.push(`${x.type}@${x.startIndex}-${x.endIndex}:${x.startPosition.row}.${x.startPosition.column}-${x.endPosition.row}.${x.endPosition.column}`);
    for (const c of x.children) walk(c);
  };
  walk(n);
  return out.join(' ');
}

describe('parseo incremental', () => {
  it('ediciones aleatorias sobre el corpus dan el mismo árbol que un parseo desde cero', async () => {
    const full = await getParser();
    const inc = await PyParser.create({ grammar: path.resolve('node_modules/tree-sitter-python/tree-sitter-python.wasm') });
    const r = rng(99);
    const pieces = ['x', ' = 1\n', 'ñ', '🐍', '\n', '    ', 'if a:\n    b\n', '"', '(', ')', '#c\n', ''];
    let checks = 0;
    for (const { name, src } of loadCorpus()) {
      let text = src;
      inc.parseIncremental(text);
      for (let k = 0; k < 25; k++) {
        const from = Math.floor(r() * (text.length + 1));
        const to = Math.min(text.length, from + Math.floor(r() * 6));
        // Evita partir un par sustituto (un emoji): editar a mitad de un carácter no es posible en el editor.
        const safe = (i: number) => (i > 0 && i < text.length && /[\uDC00-\uDFFF]/.test(text[i]!) ? i - 1 : i);
        const a = safe(from);
        const b = Math.max(a, safe(to));
        text = text.slice(0, a) + pieces[Math.floor(r() * pieces.length)] + text.slice(b);
        const t1 = inc.parseIncremental(text);
        const t2 = full.parse(text);
        expect(dump(t1.rootNode), `${name}, edición ${k}`).toBe(dump(t2.rootNode));
        t2.delete();
        checks++;
      }
    }
    expect(checks).toBeGreaterThan(1000);
  });
});

describe('memo de la conversión por sentencia', () => {
  it('con caché da exactamente el mismo modelo (con rangos) que sin caché, tras ediciones aleatorias', async () => {
    const { toBlocks, StmtCache, defaultIdGen } = await import('../src/sync/toBlocks.js');
    const p = await getParser();
    const cache = new StmtCache();
    const r = rng(7);
    const pieces = ['x', ' = 1\n', 'ñ', '\n', '    ', 'if a:\n    b\n', '#c\n', '# [borrador] y\n', ''];
    const strip = (m: unknown) => JSON.stringify(m, (k, v) => (k === 'id' ? undefined : v));
    let hits = 0;
    for (const { name, src } of loadCorpus()) {
      let text = src;
      for (let k = 0; k < 12; k++) {
        const at = Math.floor(r() * (text.length + 1));
        text = text.slice(0, at) + pieces[Math.floor(r() * pieces.length)] + text.slice(at);
        const tree = p.parse(text);
        const snippet = (c: string) => p.parse(c);
        const a = toBlocks(tree, text, defaultIdGen(), snippet, cache);
        hits += cache.hits;
        const b = toBlocks(tree, text, defaultIdGen(), snippet);
        expect(strip(a.module), `${name}, edición ${k}`).toBe(strip(b.module));
        expect(a.errors).toEqual(b.errors);
        expect(a.divergences).toEqual(b.divergences);
        tree.delete();
      }
    }
    expect(hits).toBeGreaterThan(500);
  });
});

describe('memo de la conversión: regresiones', () => {
  it('una sentencia sin errores en un árbol y con errores en otro no se toma del caché', async () => {
    const { toBlocks, StmtCache, defaultIdGen } = await import('../src/sync/toBlocks.js');
    const p = await getParser();
    const cache = new StmtCache();
    const ok = 'def f(n):\n    x = len(n)\n    for i in range(x):\n        print(i)\n';
    const broken = ok.replace('def', 'dexf');
    const strip = (m: unknown) => JSON.stringify(m, (k, v) => (k === 'id' ? undefined : v));
    for (const t of [ok, broken, ok]) {
      const tree = p.parse(t);
      const a = toBlocks(tree, t, defaultIdGen(), undefined, cache);
      const b = toBlocks(tree, t, defaultIdGen());
      expect(strip(a.module)).toBe(strip(b.module));
      expect(a.errors).toEqual(b.errors);
      tree.delete();
    }
  });
});
