/**
 * Redibujo incremental del workspace (SPEC §2.4): solo se recrean los
 * bloques de las sentencias que cambiaron. Una sentencia cuyo subárbol
 * entero es igual al dibujado conserva su bloque (con selección, estado
 * colapsado y posición). Una sentencia compuesta modificada se recrea, pero
 * sus cuerpos se vuelven a enganchar si no cambiaron.
 */
import * as Blockly from 'blockly/core';
import { genStmtLines } from '../sync/generate.js';
import type { Module, Stmt } from '../sync/model.js';
import { bodyInputs, expandDraft, MANUALLY_DISABLED, moduleRuns, stmtState, valueDraftState, type RunKind } from './convert.js';

function stmtStateData(d: Stmt & { kind: 'draft' }, stmts: Stmt[]): string {
  return JSON.stringify({
    lines: d.lines,
    canon: stmts.flatMap((s) => genStmtLines(s, '', { noLeadingBlank: true })).join('\n'),
  });
}

/** Copia de `s` con los cuerpos vacíos: el "encabezado" del bloque. */
function shallow(s: Stmt): Stmt {
  switch (s.kind) {
    case 'if':
      return { ...s, clauses: s.clauses.map((c) => ({ ...c, body: [] })), orelse: s.orelse ? [] : null };
    case 'try':
      return {
        ...s,
        body: [],
        handlers: s.handlers.map((h) => ({ ...h, body: [] })),
        orelse: s.orelse ? [] : null,
        finalbody: s.finalbody ? [] : null,
      };
    case 'while':
    case 'for':
    case 'def':
      return { ...s, body: [] };
    default:
      return s;
  }
}

export interface RenderStats {
  reused: number;
  created: number;
  ms: number;
}

export class IncrementalRenderer {
  /** Clave del subárbol dibujado para cada ID de sentencia. */
  private keys = new Map<string, string>();
  private next = new Map<string, string>();
  private stats: RenderStats = { reused: 0, created: 0, ms: 0 };

  constructor(private readonly ws: Blockly.WorkspaceSvg) {}

  /** Clave de `s` (calcula y memoriza la de sus descendientes en `next`). */
  private key(s: Stmt): string {
    if (s.kind === 'draft') {
      // Un borrador no es un bloque: su clave es su contenido.
      const k = `draft|${JSON.stringify(s.lines)}|${JSON.stringify(s.value)}`;
      this.next.set(s.id, k);
      return k;
    }
    const own = JSON.stringify(stmtState(shallow(s)));
    const kids = bodyInputs(s).map(([name, body]) => `${name}:${body.map((c) => this.key(c)).join(',')}`);
    const k = `${own}|${kids.join(';')}`;
    this.next.set(s.id, k);
    return k;
  }

  /** Registra `m` como lo dibujado (p. ej. tras una edición hecha en los bloques). */
  remember(m: Module) {
    this.next = new Map();
    for (const s of m.body) this.key(s);
    this.keys = this.next;
  }

  /** Dibuja `m`; devuelve los primeros bloques de cada pila y su tipo. */
  render(m: Module): { kind: RunKind; block: Blockly.BlockSvg }[] {
    const t0 = performance.now();
    this.next = new Map();
    this.stats = { reused: 0, created: 0, ms: 0 };
    const stacks = moduleRuns(m).map((r) => {
      const d = r.stmts[0]!;
      const first = r.kind === 'value' && d.kind === 'draft' ? this.obtainValue(d) : this.chain(r.stmts)[0]!;
      if (first.getParent()) first.unplug(false);
      return { kind: r.kind, block: first };
    });
    const keep = new Set(stacks.map((s) => s.block));
    for (const b of this.ws.getTopBlocks(false)) if (!keep.has(b)) b.dispose(false);
    this.keys = this.next;
    Blockly.renderManagement.triggerQueuedRenders(this.ws);
    this.stats.ms = performance.now() - t0;
    return stacks;
  }

  lastStats(): RenderStats {
    return this.stats;
  }

  /**
   * Arma la cadena de bloques de `stmts`. Solo toca las conexiones que
   * cambian: una pila reutilizada tal cual no se desengancha ni se re-renderiza.
   */
  private chain(stmts: Stmt[]): Blockly.BlockSvg[] {
    // Un borrador se dibuja como sus sentencias, deshabilitadas (SPEC §2.5).
    const blocks = stmts.flatMap((s) => (s.kind === 'draft' ? this.obtainDraft(s) : [this.obtain(s)]));
    for (let i = 1; i < blocks.length; i++) {
      const prev = blocks[i - 1]!;
      const cur = blocks[i]!;
      if (prev.getNextBlock() === cur) continue;
      prev.getNextBlock()?.unplug(false);
      if (cur.getParent()) cur.unplug(false);
      prev.nextConnection!.connect(cur.previousConnection!);
    }
    // Lo que quedó colgando debajo del último bloque no es de esta cadena.
    blocks[blocks.length - 1]?.getNextBlock()?.unplug(false);
    return blocks;
  }

  private obtainDraft(d: Stmt & { kind: 'draft' }): Blockly.BlockSvg[] {
    const stmts = expandDraft(d);
    const meta = JSON.stringify(d.lines);
    return stmts.map((s, i) => this.obtain(s, (st) => {
      st.disabledReasons = [MANUALLY_DISABLED];
      if (i === 0) st.data = stmtStateData(d, stmts);
    }, meta));
  }

  private obtainValue(d: Stmt & { kind: 'draft' }): Blockly.BlockSvg {
    const st = valueDraftState(d);
    const key = JSON.stringify(st);
    this.next.set(d.id, key);
    let b = this.ws.getBlockById(d.id) as Blockly.BlockSvg | null;
    if (b && this.keys.get(d.id) === key && !b.getParent()) {
      this.stats.reused++;
      return b;
    }
    if (b) {
      if (b.previousConnection) b.getNextBlock()?.unplug(false);
      b.dispose(false);
    }
    b = Blockly.serialization.blocks.append(st as never, this.ws, { recordUndo: false }) as Blockly.BlockSvg;
    this.stats.created++;
    return b;
  }

  private obtain(s: Stmt, decorate?: (st: ReturnType<typeof stmtState>) => void, salt = ''): Blockly.BlockSvg {
    const old = this.keys.get(s.id);
    const key = this.key(s) + salt + (decorate ? '|draft' : '');
    this.next.set(s.id, key);
    let b = this.ws.getBlockById(s.id) as Blockly.BlockSvg | null;
    if (b && old === key) {
      this.stats.reused++;
      return b;
    }
    if (b) {
      // Antes de descartarlo se sueltan su siguiente y sus cuerpos, que pueden
      // reutilizarse; lo que nadie reclame se descarta al final.
      b.getNextBlock()?.unplug(false);
      for (const input of b.inputList) {
        const child = input.connection?.type === Blockly.NEXT_STATEMENT ? input.connection.targetBlock() : null;
        if (child) child.unplug(false);
      }
      b.dispose(false);
    }
    const bodies = bodyInputs(s).map(([name, body]) => [name, this.chain(body)] as const);
    const st = stmtState(shallow(s));
    decorate?.(st);
    b = Blockly.serialization.blocks.append(st as never, this.ws, { recordUndo: false }) as Blockly.BlockSvg;
    for (const [name, chain] of bodies) {
      const first = chain[0];
      if (!first) continue;
      if (first.getParent()) first.unplug(false);
      b.getInput(name)!.connection!.connect(first.previousConnection!);
    }
    this.stats.created++;
    return b;
  }
}
