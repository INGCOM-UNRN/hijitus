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

/** Lo que se compara del estado serializado de un bloque. */
interface Snap {
  type: string;
  extraState?: unknown;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: Snap }>;
  icons?: { comment?: { text?: string } };
  disabledReasons?: string[];
}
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
    case 'class':
      return { ...s, body: [] };
    default:
      return s;
  }
}

/** IDs de los descendientes de `s` con bloque propio, en orden. */
function descendantIds(s: Stmt): string {
  let out = '';
  for (const [, body] of bodyInputs(s)) {
    for (const c of body) out += `${c.id},${descendantIds(c)}`;
    out += ';';
  }
  return out;
}

export interface RenderStats {
  reused: number;
  created: number;
  /** Bloques actualizados en el lugar (solo cambiaron campos). */
  patched: number;
  ms: number;
}

export class IncrementalRenderer {
  /** Clave del subárbol dibujado para cada ID de sentencia. */
  private keys = new Map<string, string>();
  private next = new Map<string, string>();
  private stats: RenderStats = { reused: 0, created: 0, patched: 0, ms: 0 };
  /** Bloques creados o con campos cambiados en el último `render` (M06). */
  private touched = new Set<Blockly.BlockSvg>();

  constructor(private readonly ws: Blockly.WorkspaceSvg) {}

  /** Clave de `s` (calcula y memoriza la de sus descendientes en `next`). */
  private key(s: Stmt): string {
    if (s.kind === 'draft') {
      // Un borrador no es un bloque: su clave es su contenido.
      const k = `draft|${JSON.stringify(s.lines)}|${JSON.stringify(s.value)}`;
      this.next.set(s.id, k);
      return k;
    }
    if (this.source !== null && s.range) {
      // Rápido: si el texto de la sentencia (con sus cuerpos y comentarios) no
      // cambió y conserva su ID, y también los de sus descendientes, su bloque
      // tampoco cambió (§6.1). Los IDs de adentro pueden cambiar con el mismo
      // texto: la reconciliación puede pasarle a este cuerpo los de otro igual.
      const k = `${s.kind}|${s.blankBefore ?? 0}|${descendantIds(s)}|${this.source.slice(s.range.from, s.range.to)}`;
      this.next.set(s.id, k);
      return k;
    }
    const own = JSON.stringify(stmtState(shallow(s)));
    const kids = bodyInputs(s).map(([name, body]) => `${name}:${body.map((c) => `${c.id}=${this.key(c)}`).join(',')}`);
    const k = `${own}|${kids.join(';')}`;
    this.next.set(s.id, k);
    return k;
  }

  /** Texto del que salió el modelo (si se conoce), para las claves rápidas. */
  private source: string | null = null;

  /** Al reutilizar un subárbol entero, sus descendientes conservan su clave. */
  private keepDescendantKeys(s: Stmt) {
    for (const [, body] of bodyInputs(s)) {
      for (const c of body) {
        const k = this.keys.get(c.id);
        if (k !== undefined) this.next.set(c.id, k);
        this.keepDescendantKeys(c);
      }
    }
  }

  /** Registra `m` como lo dibujado (p. ej. tras una edición hecha en los bloques). */
  remember(m: Module, source: string | null = null) {
    this.source = source;
    this.next = new Map();
    for (const s of m.body) this.key(s);
    this.keys = this.next;
  }

  /** Dibuja `m`; devuelve los primeros bloques de cada pila y su tipo. */
  render(m: Module, source: string | null = null): { kind: RunKind; block: Blockly.BlockSvg }[] {
    this.source = source;
    const t0 = performance.now();
    this.next = new Map();
    this.stats = { reused: 0, created: 0, patched: 0, ms: 0 };
    this.touched = new Set();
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
   * Bloques que el último `render` creó o parcheó y siguen en el lienzo. De
   * un parche, el bloque cuyo campo cambió (el número, no su sentencia).
   */
  lastTouched(): Blockly.BlockSvg[] {
    return [...this.touched].filter((b) => !b.isDisposed());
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
      // Dos hermanas intercambiadas (sus IDs se conservan, M52): `prev` cuelga de
      // la cola vieja de `cur`, que `unplug(false)` se llevaría con `cur`, y el
      // enganche cerraría un ciclo. Esa cola se corta antes.
      if (hangsFrom(prev, cur)) cur.getNextBlock()?.unplug(false);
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
    this.touched.add(b);
    return b;
  }

  /**
   * Si el bloque `b` tiene la misma estructura que la que pide `s` (tipos,
   * forma, entradas de valor, comentario, deshabilitado) y solo difieren
   * campos, los actualiza y devuelve true. Los cuerpos no se comparan acá.
   */
  private tryPatch(b: Blockly.BlockSvg, s: Stmt): boolean {
    const want = stmtState(shallow(s)) as unknown as Snap;
    const have = Blockly.serialization.blocks.save(b, { addCoordinates: false, addNextBlocks: false, addInputBlocks: true, saveIds: false }) as unknown as Snap;
    const bodies = new Set(bodyInputs(s).map(([n]) => n));
    const ops: [Blockly.Block, string, unknown][] = [];
    const plan = (h: Snap | undefined, w: Snap | undefined, blk: Blockly.Block | null, top: boolean): boolean => {
      if (!h || !w || !blk) return !h && !w;
      if (h.type !== w.type) return false;
      if (JSON.stringify(h.extraState ?? null) !== JSON.stringify(w.extraState ?? null)) return false;
      if ((h.icons?.comment?.text ?? null) !== (w.icons?.comment?.text ?? null)) return false;
      if ((h.disabledReasons?.length ?? 0) !== (w.disabledReasons?.length ?? 0)) return false;
      const fieldNames = new Set([...Object.keys(h.fields ?? {}), ...Object.keys(w.fields ?? {})]);
      for (const f of fieldNames) {
        const hv = h.fields?.[f];
        const wv = w.fields?.[f];
        if (hv === wv) continue;
        if (wv === undefined || !blk.getField(f)) return false;
        ops.push([blk, f, wv]);
      }
      const names = new Set([...Object.keys(h.inputs ?? {}), ...Object.keys(w.inputs ?? {})]);
      for (const n of names) {
        if (top && bodies.has(n)) continue;
        if (!plan(h.inputs?.[n]?.block, w.inputs?.[n]?.block, blk.getInputTargetBlock(n), false)) return false;
      }
      return true;
    };
    if (!plan(have, want, b, true)) return false;
    for (const [blk, f, v] of ops) {
      blk.getField(f)!.setValue(v);
      this.touched.add(blk as Blockly.BlockSvg);
    }
    return true;
  }

  private obtain(s: Stmt, decorate?: (st: ReturnType<typeof stmtState>) => void, salt = ''): Blockly.BlockSvg {
    const old = this.keys.get(s.id);
    const key = this.key(s) + salt + (decorate ? '|draft' : '');
    this.next.set(s.id, key);
    let b = this.ws.getBlockById(s.id) as Blockly.BlockSvg | null;
    if (b && old === key) {
      this.stats.reused++;
      this.keepDescendantKeys(s);
      return b;
    }
    // Edición típica (un número, un nombre, un operador): misma forma, otros
    // campos. Se parchean los campos en el lugar en vez de recrear el bloque
    // (recrearlo obliga a Blockly a redibujar la pila entera, §6.1).
    if (b && !decorate && this.tryPatch(b, s)) {
      this.stats.patched++;
      for (const [name, body] of bodyInputs(s)) {
        const chain = this.chain(body);
        const conn = b.getInput(name)?.connection;
        const first = chain[0];
        if (!conn) continue;
        if (!first) conn.targetBlock()?.unplug(false);
        else if (conn.targetBlock() !== first) {
          conn.targetBlock()?.unplug(false);
          if (first.getParent()) first.unplug(false);
          conn.connect(first.previousConnection!);
        }
      }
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
    this.touched.add(b);
    return b;
  }
}

/** ¿`b` está debajo de `top` (en su cola o en sus cuerpos)? */
function hangsFrom(b: Blockly.Block, top: Blockly.Block): boolean {
  for (let x = b.getParent(); x; x = x.getParent()) if (x === top) return true;
  return false;
}
