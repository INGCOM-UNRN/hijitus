/**
 * Opacos: cada uno con su motivo (M05) y el censo por motivo (M04).
 *
 * `npm run opacos` escribe `docs/opacos.md` con el ranking de motivos sobre
 * el corpus escrito a mano y, con OPACOS_DIR=<carpeta>, los `.py` de esa
 * carpeta (por ejemplo, un clon del banco de ejercicios).
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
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

function pyFiles(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f.startsWith('.')) continue;
    if (statSync(p).isDirectory()) out.push(...pyFiles(p));
    else if (f.endsWith('.py')) out.push(p);
  }
  return out.sort();
}

describe('opacos (M04, M05)', () => {
  it('todo opaco del corpus tiene su motivo', async () => {
    for (const { name, src } of loadCorpus()) {
      const { opacos } = census(await blocksOf(src));
      for (const o of opacos) expect(o.why?.trim(), `${name}: ${o.text}`).toBeTruthy();
    }
  });

  it.runIf(process.env.OPACOS_REPORT)('informe de opacos por motivo', async () => {
    const fuentes: { origen: string; name: string; src: string }[] = loadCorpus({ synthetic: false }).map((c) => ({ origen: 'corpus', ...c }));
    const dir = process.env.OPACOS_DIR;
    let banco = '';
    if (dir) {
      for (const p of pyFiles(dir)) fuentes.push({ origen: 'banco', name: relative(dir, p), src: readFileSync(p, 'utf8') });
      try {
        banco = execFileSync('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
      } catch {
        banco = '(sin git)';
      }
    }
    const filas = new Map<string, { n: number; corpus: number; banco: number; ejemplo: string }>();
    const totales = { corpus: { sentencias: 0, conOpaco: 0, programas: 0 }, banco: { sentencias: 0, conOpaco: 0, programas: 0 } };
    for (const f of fuentes) {
      const c = census(await blocksOf(f.src));
      const t = totales[f.origen as 'corpus' | 'banco'];
      t.programas++;
      t.sentencias += c.sentencias;
      t.conOpaco += c.conOpaco;
      for (const o of c.opacos) {
        const key = `${o.nivel}: ${o.why ?? '(sin motivo)'}`;
        const r = filas.get(key) ?? filas.set(key, { n: 0, corpus: 0, banco: 0, ejemplo: o.text }).get(key)!;
        r.n++;
        r[f.origen as 'corpus' | 'banco']++;
      }
    }
    const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)} %` : '—');
    const ranking = [...filas.entries()].sort((a, b) => b[1].banco - a[1].banco || b[1].n - a[1].n || a[0].localeCompare(b[0]));
    const cell = (s: string) => s.replace(/\|/g, '\\|');
    const md = [
      '# Opacos por motivo',
      '',
      'Generado por `OPACOS_DIR=<clon de enunciados-python> npm run opacos` (`test/opacos.test.ts`). No se edita a mano.',
      '',
      `Fuentes: corpus escrito a mano (${totales.corpus.programas} programas)` +
        (dir ? ` y banco de ejercicios en \`${banco}\` (${totales.banco.programas} programas).` : '.'),
      '',
      '| Fuente | Sentencias | Con alguna parte opaca |',
      '| :- | -: | -: |',
      `| Corpus | ${totales.corpus.sentencias} | ${totales.corpus.conOpaco} (${pct(totales.corpus.conOpaco, totales.corpus.sentencias)}) |`,
      ...(dir ? [`| Banco | ${totales.banco.sentencias} | ${totales.banco.conOpaco} (${pct(totales.banco.conOpaco, totales.banco.sentencias)}) |`] : []),
      '',
      'El corpus tiene opacos a propósito (prueba el round-trip de lo que no tiene bloque); el banco',
      'muestra lo que escriben los ejercicios reales, y ordena el ranking.',
      '',
      '| Motivo | Banco | Corpus | Ejemplo |',
      '| :- | -: | -: | :- |',
      ...ranking.map(([k, r]) => `| ${cell(k)} | ${r.banco} | ${r.corpus} | \`${cell(r.ejemplo.slice(0, 50))}\` |`),
      '',
    ].join('\n');
    writeFileSync(process.env.OPACOS_REPORT!, md);
  });
});
