/** Opacos: cada uno con su motivo (M05). */
import { describe, expect, it } from 'vitest';
import type { Expr, Module, Stmt } from '../src/sync/model.js';
import { childBodies } from '../src/sync/model.js';
import { blocksOf, loadCorpus } from './helpers.js';

interface Opaco {
  nivel: 'sentencia' | 'expresión';
  why: string | undefined;
  text: string;
}

/** Expresiones de una sentencia (sin entrar en sus cuerpos). */
function exprsOf(s: Stmt): Expr[] {
  const out: Expr[] = [];
  const visit = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(visit);
    const o = v as Record<string, unknown>;
    if (typeof o.kind === 'string' && !('id' in o)) out.push(o as unknown as Expr);
    for (const [k, x] of Object.entries(o)) if (k !== 'body' && k !== 'orelse' && k !== 'finalbody') visit(x);
  };
  for (const [k, x] of Object.entries(s)) {
    if (k === 'body' || k === 'orelse' || k === 'finalbody') continue;
    if (k === 'clauses') (x as { test: Expr }[]).forEach((c) => visit(c.test));
    else if (k === 'handlers') (x as { type: Expr | null }[]).forEach((h) => visit(h.type));
    else visit(x);
  }
  return out;
}

/** Sentencias (sin los borradores, que son comentarios) y sus opacos. */
function census(m: Module): { sentencias: number; conOpaco: number; opacos: Opaco[] } {
  let sentencias = 0;
  let conOpaco = 0;
  const opacos: Opaco[] = [];
  const visit = (body: Stmt[]) => {
    for (const s of body) {
      if (s.kind === 'draft' || s.kind === 'comment') continue;
      sentencias++;
      let toca = false;
      if (s.kind === 'opaque') {
        opacos.push({ nivel: 'sentencia', why: s.why, text: s.lines[0]! });
        toca = true;
      } else {
        for (const e of exprsOf(s)) {
          if (e.kind !== 'opaque' || e.text === '...') continue;
          opacos.push({ nivel: 'expresión', why: e.why, text: e.text.split('\n')[0]! });
          toca = true;
        }
        childBodies(s).forEach(visit);
      }
      if (toca) conOpaco++;
    }
  };
  visit(m.body);
  return { sentencias, conOpaco, opacos };
}

describe('opacos', () => {
  it('todo opaco del corpus tiene su motivo', async () => {
    for (const { name, src } of loadCorpus()) {
      const { opacos } = census(await blocksOf(src));
      for (const o of opacos) expect(o.why?.trim(), `${name}: ${o.text}`).toBeTruthy();
    }
  });
});
