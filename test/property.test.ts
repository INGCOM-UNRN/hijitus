/**
 * Pruebas basadas en propiedades (SPEC §6.3): workspaces aleatorios dentro
 * del subconjunto. Casos por corrida: PBT_CASES (por defecto 1000; CI: 10000).
 * Semilla: PBT_SEED.
 */
import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import { Gen, rng } from './gen.js';
import { blocksOf, judge, structure } from './helpers.js';

const CASES = Number(process.env.PBT_CASES ?? 1000);
const SEED = Number(process.env.PBT_SEED ?? 20261124);

describe(`propiedades sobre ${CASES} workspaces aleatorios (seed ${SEED})`, () => {
  const g = new Gen(rng(SEED));
  const modules = Array.from({ length: CASES }, () => g.module());
  const texts = modules.map(generate);

  it('G siempre produce Python válido', () => {
    judge(texts).forEach((j, i) => expect(j.error, texts[i]).toBeNull());
  });

  it('2. bloques → texto → bloques conserva la estructura', async () => {
    for (const [i, m] of modules.entries()) {
      const back = await blocksOf(texts[i]!);
      expect(structure(back), texts[i]).toEqual(structure(m));
    }
  });

  it('1. texto → bloques → texto conserva AST y comentarios', async () => {
    const again = await Promise.all(texts.map(async (t) => generate(await blocksOf(t))));
    const js = judge([...texts, ...again]);
    texts.forEach((t, i) => {
      const [a, b] = [js[i]!, js[CASES + i]!];
      expect(b.ast, t).toBe(a.ast);
      expect(b.comments, t).toEqual(a.comments);
    });
  });
});
