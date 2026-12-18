import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/app/templates.js';
import { generate } from '../src/sync/generate.js';
import { blocksOf } from './helpers.js';

function findOpaques(v: unknown, out: string[] = []): string[] {
  if (!v || typeof v !== 'object') return out;
  if (Array.isArray(v)) {
    for (const x of v) findOpaques(x, out);
    return out;
  }
  const o = v as Record<string, unknown>;
  if (o.kind === 'opaque') out.push(String(o.raw ?? o.why ?? 'opaque'));
  for (const x of Object.values(o)) findOpaques(x, out);
  return out;
}

describe('plantillas de archivo nuevo (M88)', () => {
  for (const t of TEMPLATES) {
    it(`«${t.label}» se convierte en bloques sin opacos y corre sin errores`, async () => {
      const mod = await blocksOf(t.code);
      expect(findOpaques(mod)).toEqual([]);
      expect(generate(mod).trim()).toBe(t.code.trim());

      // Corre en CPython (con stubs de lienzo/turtle para las plantillas gráficas).
      const runner = `
import sys, types
lienzo = types.ModuleType('lienzo')
lienzo.rect = lambda *a, **k: None
lienzo.circulo = lambda *a, **k: None
lienzo.linea = lambda *a, **k: None
sys.modules['lienzo'] = lienzo
turtle = types.ModuleType('turtle')
turtle.forward = lambda *a, **k: None
turtle.right = lambda *a, **k: None
turtle.left = lambda *a, **k: None
sys.modules['turtle'] = turtle
exec(compile(sys.stdin.read(), '<plantilla>', 'exec'), {})
`;
      execFileSync('python3', ['-c', runner], { input: t.code });
    });
  }
});
