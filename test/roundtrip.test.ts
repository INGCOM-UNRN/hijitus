import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import { walkStmts } from '../src/sync/model.js';
import { blocksOf, judge, loadCorpus, structure } from './helpers.js';

const corpus = loadCorpus();

describe('corpus de round-trip (SPEC §1.2, §6.3)', () => {
  it('todo el corpus es Python válido', () => {
    judge(corpus.map((c) => c.src)).forEach((j, i) => {
      expect(j.error, corpus[i]!.name).toBeNull();
    });
  });

  for (const { name, src } of corpus) {
    describe(name, () => {
      it('1. texto → bloques → texto conserva AST y comentarios', async () => {
        const m = await blocksOf(src);
        const out = generate(m);
        const [orig, back] = judge([src, out]);
        expect(back!.error, out).toBeNull();
        expect(back!.ast, out).toBe(orig!.ast);
        expect(back!.comments, out).toEqual(orig!.comments);
      });

      it('2. bloques → texto → bloques conserva la estructura', async () => {
        // Un workspace no tiene comentarios "internos" (solo existen al venir
        // del texto); se parte del workspace que resulta de una pasada.
        const m = await blocksOf(generate(await blocksOf(src)));
        const m2 = await blocksOf(generate(m));
        expect(structure(m2)).toEqual(structure(m));
      });

      it('3. los bloques opacos se reemiten byte a byte', async () => {
        const m = await blocksOf(src);
        const out = generate(m);
        for (const { stmt } of walkStmts(m.body)) {
          if (stmt.kind !== 'opaque') continue;
          for (const [i, line] of stmt.lines.entries()) {
            if (stmt.verbatim[i]) expect(out.split('\n')).toContain(line);
            else expect(out).toContain(line);
          }
        }
      });

      it('es idempotente: G(B(P(G(B(P(s)))))) = G(B(P(s)))', async () => {
        const once = generate(await blocksOf(src));
        const twice = generate(await blocksOf(once));
        expect(twice).toBe(once);
      });
    });
  }
});
