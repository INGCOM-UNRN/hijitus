/**
 * La sincronización texto ⇄ bloques (SPEC §2.2, §2.4), separada de la
 * interfaz (M17).
 *
 * - Texto → bloques: debounce de 300 ms, parseo con Tree-sitter, `B`,
 *   reconciliación de IDs y redibujo. Con error de sintaxis se espera la
 *   ventana de 600 ms; si persiste, los bloques quedan atenuados y en solo
 *   lectura (§2.5).
 * - Bloques → texto: el workspace se lee como modelo y se imprime reusando el
 *   texto de lo que no cambió; el diff mínimo entra como una transacción de
 *   CodeMirror. Deshacer es siempre el de CodeMirror.
 *
 * Recibe la vista del texto y el workspace de Blockly; no toca el DOM. Lo que
 * se muestra (barra de estado, avisos, plegado, breakpoints) va por `SyncHooks`.
 */
import * as Blockly from 'blockly/core';
import { Annotation, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { MANUALLY_DISABLED, moduleRuns, stackBody, type BState, type RunKind } from '../../blocks/convert.js';
import { IncrementalRenderer } from '../../blocks/render.js';
import type { Module, Range, Stmt } from '../../sync/model.js';
import { allStmts } from '../../sync/model.js';
import type { PyParser } from '../../sync/parser.js';
import { attachRanges, indexParsed, minimalChange, printModule, type Parsed } from '../../sync/print.js';
import { reconcile, stmtKey } from '../../sync/reconcile.js';
import { analyzeScopes, bindingScope, MODULE_SCOPE, renameInScope, treeBindings, type ScopeInfo } from '../../sync/scope.js';
import { StmtCache, toBlocks } from '../../sync/toBlocks.js';
import { SyncState, type TextoResultado } from './state.js';

export const DEBOUNCE_MS = 300;
/**
 * La sincronización en vivo está diseñada para hasta 1000 líneas (§6.2); por
 * encima, los bloques no se actualizan mientras se escribe y se ofrece
 * sincronizar a mano.
 */
export const LIVE_SYNC_MAX_LINES = 1000;
const ERROR_WINDOW_MS = 600;

/** Transacción del texto que viene de los bloques: no se devuelve a los bloques. */
export const fromBlocks = Annotation.define<boolean>();

const setMarks = StateEffect.define<{ errors: Range[]; divergences: Range[] }>();
/** Marcas de error de sintaxis y de divergencia con CPython en el texto. */
export const syncMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue;
      const len = tr.state.doc.length;
      const mk = (r: Range, cls: string) =>
        Decoration.mark({ class: cls }).range(Math.min(r.from, len), Math.min(Math.max(r.to, r.from + 1), len));
      const all = [
        ...e.value.errors.map((r) => mk(r, 'cm-sync-error')),
        ...e.value.divergences.map((r) => mk(r, 'cm-divergence')),
      ].filter((r) => r.from < r.to);
      deco = Decoration.set(all, true);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface StatusPart {
  text: string;
  cls?: string;
}

/** Lo que la sincronización le pide a la interfaz. */
export interface SyncHooks {
  /** Un mensaje en la barra de estado (el error de sintaxis). */
  status(parts: StatusPart[]): void;
  /** Un error de sintaxis persistente, en la línea `line` (la barra de estado lleva a ella, M107). */
  syntaxError(line: number): void;
  /** Los bloques quedan atenuados (error de sintaxis o programa grande), o vuelven. */
  dim(on: boolean): void;
  /** El aviso de programa grande: los bloques no siguen al texto hasta sincronizar a mano. */
  stale(on: boolean): void;
  /** Terminó una sincronización: cuánto tardó y cuántas sentencias divergentes quedaron como texto. */
  report(ms: number, divergences: number): void;
  /** Dentro del redibujo, sin eventos de Blockly: lo que se marca en los bloques (breakpoints). */
  decorate(): void;
  /** Después de redibujar desde el texto (el plegado, M56). */
  afterRender(): void;
  /** Los bloques que cambió una edición del alumno en el texto (M06). */
  flash(blocks: Blockly.BlockSvg[]): void;
  /** Después de cada sincronización texto → bloques. */
  afterTextSync(): void;
  /** Cambió la disposición del lienzo (para guardarla). */
  layoutChanged(): void;
}

/** La sentencia de un bloque: los de expresiones llevan `<id>~…`. */
export function stmtIdOf(blockId: string): string {
  return blockId.split('~')[0]!;
}

/**
 * Clave estable de cada pila (válida entre sesiones, a diferencia de los IDs
 * de bloque): tipo + hash de la cabecera de su primera sentencia, más el
 * número de aparición para desambiguar repetidas (SPEC §2.4, §2.6).
 */
export function stackKeys(m: Module): { id: string; key: string }[] {
  const seen = new Map<string, number>();
  return moduleRuns(m).map((r) => {
    const k = stmtKey(r.stmts[0]!);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { id: r.stmts[0]!.id, key: `${k}#${n}` };
  });
}

/** El modelo sin rangos y con las claves ordenadas, para comparar. */
export function strip(m: Module): unknown {
  return JSON.parse(JSON.stringify(m, (k, v) => (k === 'range' ? undefined : v)), (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}

function lap<T>(where: Record<string, number>, name: string, f: () => T): T {
  const t0 = performance.now();
  try {
    return f();
  } finally {
    where[name] = (where[name] ?? 0) + performance.now() - t0;
  }
}

type Layout = Record<string, { x: number; y: number }>;

export class SyncController {
  /** Estado de la sincronización (M18): en desarrollo, una transición inválida es una excepción. */
  readonly sync: SyncState;
  /** Tree-sitter, cuando terminó de cargar. */
  parser: PyParser | null = null;
  /** El modelo del último parseo (o de la última lectura del lienzo). */
  model: Module = { body: [] };
  parsed: Parsed = new Map();
  scopes: ScopeInfo = analyzeScopes({ body: [] });
  readonly renderer: IncrementalRenderer;
  /** Duración de cada fase de la última sincronización (para el benchmark de §6.1). */
  profile: { text: Record<string, number>; blocks: Record<string, number> } = { text: {}, blocks: {} };

  private idSeq = 0;
  /** Memo de la conversión por sentencia: las que no cambiaron no se reconvierten (§6.1). */
  private readonly stmtCache = new StmtCache();
  /**
   * Sentencias de cada pila (por ID de su primer bloque), de la última lectura.
   * Pilas tocadas desde la última sincronización: `sync.pilas`. Un cambio de
   * campo ensucia solo su pila; crear, borrar o mover bloques ensucia todo
   * (§6.1: bloques → texto no re-serializa ni compara las pilas intactas).
   */
  private readonly stackCache = new Map<string, Stmt[]>();
  /** Posición guardada de cada pila, por ID de su primer bloque (SPEC §2.6). */
  private readonly positions = new Map<string, { x: number; y: number }>();
  /** Sentencias de pilas intactas desde la última sincronización (el impresor no las compara). */
  private trusted = new Set<string>();
  private lastEditAt = 0;
  /** La próxima sincronización texto → bloques viene de una edición del alumno: lo que cambió destella (M06). */
  private flashPending = false;
  /** ¿Hay marcas de error o divergencia en el editor? (para no redespacharlas vacías) */
  private marksShown = false;
  /** El aviso de programa grande está a la vista (el estado es `sync.texto === 'grande'`). */
  private staleShown = false;
  /** Cuándo llegó el primer evento del lote (para el perfil). */
  private firstEventAt = 0;
  private textTimer: ReturnType<typeof setTimeout> | undefined;
  private blocksTimer: ReturnType<typeof setTimeout> | undefined;
  private warmupHandle: number | undefined;
  /** Último aviso puesto en cada bloque. */
  private readonly warned = new WeakMap<Blockly.Block, string | null>();

  constructor(
    private readonly view: EditorView,
    private readonly ws: Blockly.WorkspaceSvg,
    private readonly hooks: SyncHooks,
    dev = false,
  ) {
    this.sync = new SyncState(dev);
    this.renderer = new IncrementalRenderer(ws);
  }

  readonly newId = () => `s${(++this.idSeq).toString(36)}`;
  /** Sub-parser para el código de los borradores (SPEC §2.5). */
  private readonly snippet = (code: string) => this.parser!.parse(code);
  /** Lo que asigna un bloque opaco, según su árbol de Tree-sitter (SPEC §1.3). */
  readonly opaqueBindings = (s: Stmt & { kind: 'opaque' }) => {
    const tree = this.parser!.parse(s.lines.join('\n'));
    try {
      return treeBindings(tree.rootNode);
    } finally {
      tree.delete(); // los árboles viven en la memoria del WASM
    }
  };

  /** ¿Está cambiando el lienzo la propia sincronización? (sus eventos no se devuelven al texto) */
  get applying(): boolean {
    return this.sync.aplicando;
  }

  // ---------------------------------------------------------------- entradas

  /** El alumno cambió el texto (no los bloques): se sincroniza después del debounce. */
  onTextChange(u: ViewUpdate) {
    this.lastEditAt = performance.now();
    this.flashPending = true;
    clearTimeout(this.textTimer);
    const big = u.state.doc.lines > LIVE_SYNC_MAX_LINES;
    this.sync.textoEditado(big);
    if (big) {
      // Programa grande: los bloques quedan desactualizados hasta sincronizar a mano.
      this.textTimer = undefined;
      this.setStale(true);
    } else {
      this.textTimer = setTimeout(() => this.syncTextToBlocks(), DEBOUNCE_MS);
    }
  }

  /** Un evento del lienzo que cambia el código (no de la interfaz ni de la propia sincronización). */
  onBlocksChange(e: Blockly.Events.Abstract) {
    if (this.sync.bloques === 'al-dia') this.firstEventAt = performance.now();
    if (e.type === Blockly.Events.BLOCK_CHANGE) this.markTopDirty(this.ws.getBlockById((e as Blockly.Events.BlockChange).blockId ?? ''));
    else this.sync.pilas.todas();
    this.scheduleBlocksToText();
  }

  /** Un bloque cambió de forma (p. ej. agregó una entrada) sin un evento de Blockly. */
  onShapeChange(b: Blockly.Block) {
    if (this.sync.aplicando) return;
    this.markTopDirty(b);
    this.scheduleBlocksToText();
  }

  /** Completa el re-parseo pendiente después de una edición en los bloques. */
  flush() {
    this.sync.completarReparseo();
  }

  /** Sincroniza ya desde el texto, sin la ventana de error (el botón del programa grande). */
  syncNow() {
    this.lastEditAt = 0;
    this.syncTextToBlocks();
  }

  /** El modelo al día con el texto: si hay una sincronización pendiente, se hace ya. */
  currentModel(): Module {
    this.flush();
    if (this.sync.textoAtrasado && this.parser) {
      clearTimeout(this.textTimer);
      this.syncTextToBlocks();
    }
    return this.model;
  }

  /** El modelo, si sus rangos valen para el texto actual (sin errores de sintaxis). */
  modelForText(): Module | null {
    if (!this.parser) return null;
    const m = this.currentModel();
    return this.sync.texto === 'al-dia' ? m : null;
  }

  /** Cambia el lienzo desde la sincronización: sin eventos de Blockly ni sincronización inversa. */
  withoutSync(f: () => void) {
    this.sync.aplicar(() => {
      Blockly.Events.disable();
      try {
        f();
      } finally {
        Blockly.Events.enable();
      }
    });
  }

  /** Deja la sincronización como al arrancar: el archivo nuevo se sincroniza desde cero. */
  reset() {
    clearTimeout(this.textTimer);
    this.textTimer = undefined;
    clearTimeout(this.blocksTimer);
    this.sync.reiniciar();
    this.model = { body: [] };
    this.parsed = new Map();
    this.stackCache.clear();
    this.positions.clear();
    this.marksShown = false;
    if (this.staleShown) this.setStale(false);
  }

  /** Lo que se edite desde ahora hasta `load` no destella (es la carga de un archivo). */
  cancelFlash() {
    this.flashPending = false;
  }

  /** Primer parseo del archivo: las posiciones guardadas se asocian a las pilas por clave estable. */
  load(layout: Layout | null) {
    if (layout) {
      const text = this.view.state.doc.toString();
      const first = toBlocks(this.parser!.parseIncremental(text), text, this.newId, this.snippet).module;
      for (const { id, key: k } of stackKeys(first)) {
        const p = layout[k];
        if (p) this.positions.set(id, p);
      }
      // El primer modelo ya tiene IDs: la reconciliación los conserva.
      this.model = first;
    }
    this.syncNow();
  }

  /** Las posiciones de las pilas de arriba del todo, por clave estable (para guardarlas). */
  layout(): Layout {
    const positions: Layout = {};
    for (const { id, key } of stackKeys(this.model)) {
      const b = this.ws.getBlockById(id);
      if (b && !b.getParent()) {
        const p = b.getRelativeToSurfaceXY();
        positions[key] = { x: p.x, y: p.y };
      }
    }
    return positions;
  }

  /**
   * Renombra `from` a `to` en su ámbito visto desde la sentencia `at` (§1.5),
   * sobre el modelo del lienzo, y lo lleva al texto en un paso de deshacer.
   */
  rename(at: string | null, from: string, to: string) {
    this.flush();
    this.sync.pilas.todas(); // renameInScope modifica el modelo: nada de pilas en caché
    const wsModel = attachRanges(this.workspaceModel(), this.parsed);
    const info = analyzeScopes(wsModel, this.opaqueBindings);
    const scope = (at && bindingScope(info, at, from)) ?? MODULE_SCOPE;
    renameInScope(wsModel, info, scope, from, to);
    this.syncBlocksToText(wsModel);
  }

  /** Para las pruebas: el workspace leído como modelo vs. el modelo del último parseo (sin rangos). */
  snapshot() {
    this.flush();
    this.sync.pilas.todas();
    return { blocks: JSON.stringify(strip(this.workspaceModel())), text: JSON.stringify(strip(this.model)) };
  }

  /**
   * Para las pruebas: el workspace impreso desde cero (sin caché de pilas ni
   * sentencias de confianza). Tiene que dar el texto actual si la sincronización está al día.
   */
  reprint(): string {
    this.flush();
    this.sync.pilas.todas();
    return printModule(attachRanges(this.workspaceModel(), this.parsed), this.view.state.doc.toString(), this.parsed);
  }

  // ---------------------------------------------------------------- texto → bloques

  private setStale(on: boolean) {
    this.staleShown = on;
    this.hooks.dim(on);
    this.ws.setIsReadOnly(on);
    this.hooks.stale(on);
  }

  private syncTextToBlocks() {
    this.flush();
    this.textTimer = undefined;
    if (this.staleShown) this.setStale(false);
    this.sync.textoEmpieza();
    let r: TextoResultado = 'al-dia';
    try {
      r = this.textToBlocks();
    } finally {
      this.sync.textoTermina(r);
    }
    this.hooks.afterTextSync();
  }

  /** Una sincronización texto → bloques; devuelve cómo terminó. */
  private textToBlocks(): TextoResultado {
    const { view } = this;
    const text = view.state.doc.toString();
    const t0 = performance.now();
    const P: Record<string, number> = {};
    this.profile.text = P;
    // Parseo incremental: reutiliza el árbol anterior (§2.1).
    const tree = lap(P, 'parse', () => this.parser!.parseIncremental(text));
    const r = lap(P, 'B', () => toBlocks(tree, text, this.newId, this.snippet, this.stmtCache));
    if (r.errors.length) {
      const wait = ERROR_WINDOW_MS - (performance.now() - this.lastEditAt);
      if (wait > 0) {
        this.textTimer = setTimeout(() => this.syncTextToBlocks(), wait);
        return 'espera';
      }
      // Error persistente: se conserva el árbol previo, atenuado y de solo lectura.
      this.hooks.dim(true);
      this.ws.setIsReadOnly(true);
      view.dispatch({ effects: setMarks.of({ errors: r.errors, divergences: [] }) });
      this.marksShown = true;
      const first = r.errors[0]!;
      const line = view.state.doc.lineAt(Math.min(first.from, view.state.doc.length)).number;
      const why = r.issues.find((i) => i.range.from === first.from)?.message;
      this.hooks.syntaxError(line);
      this.hooks.status([
        {
          text: `Error de sintaxis en la línea ${line}${why ? `: ${why}` : ''} Los bloques quedan en solo lectura hasta corregirlo.`,
          cls: 'error',
        },
      ]);
      return 'error';
    }
    this.hooks.dim(false);
    this.ws.setIsReadOnly(false);
    lap(P, 'reconcile', () => reconcile(this.model, r.module));
    this.model = r.module;
    this.parsed = lap(P, 'indexParsed', () => indexParsed(this.model));
    this.scopes = lap(P, 'scopes', () => analyzeScopes(this.model, this.opaqueBindings));
    lap(P, 'render', () => this.render());
    this.hooks.afterRender();
    if (this.flashPending) {
      this.flashPending = false;
      // Si no se reutilizó nada, es un programa nuevo (un enlace, otro archivo): no destella todo.
      if (this.renderer.lastStats().reused > 0) this.hooks.flash(this.renderer.lastTouched());
    }
    // Las marcas de error/divergencia solo se despachan si hay algo que cambiar.
    if (r.divergences.length || this.marksShown) {
      lap(P, 'marks', () => view.dispatch({ effects: setMarks.of({ errors: [], divergences: r.divergences }) }));
    }
    this.marksShown = r.divergences.length > 0;
    this.hooks.report(performance.now() - t0, r.divergences.length);
    this.hooks.layoutChanged();
    return 'al-dia';
  }

  private render() {
    // Los bloques se redibujan desde el texto: el caché de pilas ya no vale.
    this.sync.pilas.todas();
    this.stackCache.clear();
    for (const b of this.ws.getTopBlocks(false)) this.positions.set(b.id, b.getRelativeToSurfaceXY());
    this.withoutSync(() => {
      const P = this.profile.text;
      const stacks = lap(P, 'render.blocks', () => this.renderer.render(this.model, this.view.state.doc.toString()));
      lap(P, 'render.layout', () =>
        this.layoutStacks(
          stacks.map((s) => s.kind),
          stacks.map((s) => s.block),
        ),
      );
      lap(P, 'render.warnings', () => this.applyWarnings());
      lap(P, 'render.breakpoints', () => this.hooks.decorate());
    });
    this.scheduleCacheWarmup();
  }

  /**
   * Después de un redibujo, el caché de pilas queda vacío y la próxima edición
   * en los bloques serializaría todo el lienzo. Se recarga en un momento ocioso
   * (si antes llega una edición, simplemente toma el camino lento).
   */
  private scheduleCacheWarmup() {
    const idle = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const run = () => {
      this.warmupHandle = undefined;
      if (this.sync.pilas.todasSucias && !this.ws.isDragging()) this.workspaceModel();
    };
    if (this.warmupHandle !== undefined) return;
    this.warmupHandle = idle ? idle(run, { timeout: 1000 }) : (setTimeout(run, 200) as unknown as number);
  }

  /**
   * Las pilas se ordenan en el texto por su posición vertical. Se respetan las
   * posiciones guardadas si siguen ese orden; si no, layout automático:
   * funciones a la izquierda, código de módulo a la derecha, en orden de texto.
   */
  private layoutStacks(kinds: RunKind[], blocks: Blockly.BlockSvg[]) {
    const saved = blocks.map((b) => this.positions.get(b.id));
    const ordered = saved.every((p, i) => p && (i === 0 || p.y > saved[i - 1]!.y));
    if (ordered) {
      // Solo se mueve lo que cambió de lugar: medir y mover cada pila es caro (§6.1).
      blocks.forEach((b, i) => {
        const p = saved[i]!;
        const cur = b.getRelativeToSurfaceXY();
        if (cur.x !== p.x || cur.y !== p.y) b.moveTo(new Blockly.utils.Coordinate(p.x, p.y));
      });
      return;
    }
    let y = 20;
    blocks.forEach((b, i) => {
      b.moveTo(new Blockly.utils.Coordinate(kinds[i] === 'def' ? 20 : 460, y));
      y = Math.max(y, b.getRelativeToSurfaceXY().y + b.getHeightWidth().height + 24);
    });
  }

  /** Aviso de §1.5: asignar en una función un nombre global crea una variable local nueva. */
  private applyWarnings() {
    for (const b of this.ws.getAllBlocks(false)) {
      if (!b.previousConnection) continue;
      const shadow = this.scopes.shadowing.get(b.id);
      const text = shadow
        ? `Esto crea una variable local nueva: ${shadow.map((n) => `«${n}»`).join(', ')} también existe fuera de la función, pero acá adentro es otra variable.`
        : null;
      // Solo se toca el bloque si el aviso cambió (§6.1): un bloque nuevo no tiene aviso.
      if ((this.warned.get(b) ?? null) === text) continue;
      b.setWarningText(text);
      this.warned.set(b, text);
    }
  }

  // ---------------------------------------------------------------- bloques → texto

  private markTopDirty(b: Blockly.Block | null) {
    this.sync.pilas.marcar(b?.getRootBlock()?.id ?? null);
  }

  /**
   * Blockly entrega sus eventos en lote; la sincronización corre en una
   * microtarea al terminar el lote, antes del próximo cuadro (un setTimeout
   * esperaría a que se dibuje, caro con la CPU lenta). Arrastrando, se reintenta
   * con un temporizador.
   */
  private scheduleBlocksToText() {
    if (this.sync.bloquesCambiaron()) queueMicrotask(() => this.syncBlocksToText());
  }

  private workspaceModel(): Module {
    const tops = this.ws.getTopBlocks(true).filter((b) => !b.isInsertionMarker());
    const body: Stmt[] = [];
    this.trusted = new Set();
    for (const b of tops) {
      const cached = this.sync.pilas.limpia(b.id) ? this.stackCache.get(b.id) : undefined;
      if (cached) {
        body.push(...cached);
        for (const stmt of allStmts(cached)) this.trusted.add(stmt.id);
        continue;
      }
      // Un bloque de valor suelto es un borrador (SPEC §2.5): se muestra deshabilitado.
      if (!b.previousConnection && b.isEnabled()) this.sync.aplicar(() => b.setDisabledReason(true, MANUALLY_DISABLED));
      const st = Blockly.serialization.blocks.save(b, { addCoordinates: false, saveIds: true }) as unknown as BState;
      const stmts = stackBody(st);
      this.stackCache.set(b.id, stmts);
      body.push(...stmts);
    }
    this.sync.pilas.leidas();
    return { body };
  }

  /** Lleva el lienzo al texto. `override`: un modelo modificado (renombrar) en lugar del lienzo. */
  private syncBlocksToText(override?: Module) {
    this.sync.bloquesEmpieza();
    try {
      this.blocksToText(override);
    } finally {
      if (this.sync.bloques === 'imprimiendo') this.sync.bloquesTermina();
    }
  }

  private blocksToText(override?: Module) {
    const { view, sync } = this;
    const tFlush = performance.now();
    const flushed = sync.reparseoPendiente;
    this.flush();
    const flushMs = performance.now() - tFlush;
    if (this.ws.isDragging()) {
      sync.bloquesArrastrando();
      clearTimeout(this.blocksTimer);
      this.blocksTimer = setTimeout(() => this.syncBlocksToText(override), 50);
      return;
    }
    if (sync.textoAtrasado) {
      // El texto cambió después de este cambio del lienzo (los eventos de Blockly llegan un
      // cuadro más tarde) y todavía no se sincronizó: manda el texto (§2.2). Imprimir el lienzo
      // contra el texto nuevo, con los rangos viejos, lo rompía. Se descarta el cambio del lienzo
      // y los bloques se redibujan desde el texto.
      clearTimeout(this.textTimer);
      queueMicrotask(() => {
        if (sync.textoAtrasado && sync.texto !== 'grande') this.syncTextToBlocks();
      });
      return;
    }
    const text = view.state.doc.toString();
    const t0 = performance.now();
    const P: Record<string, number> = {};
    this.profile.blocks = P;
    if (this.firstEventAt) P['espera evento→sync'] = t0 - this.firstEventAt;
    // Parte de esa espera: el re-parseo de la edición anterior, si no había terminado.
    if (flushed) P['re-parseo pendiente'] = flushMs;
    const wsModel = override ?? lap(P, 'workspaceModel', () => attachRanges(this.workspaceModel(), this.parsed));
    const next = lap(P, 'print', () => printModule(wsModel, text, this.parsed, override ? undefined : this.trusted));
    const change = lap(P, 'diff', () => minimalChange(text, next));
    if (!change) {
      this.adoptBlockIds(wsModel, text);
      return;
    }
    lap(P, 'dispatch', () => view.dispatch({ changes: change, annotations: [fromBlocks.of(true), Transaction.addToHistory.of(true)] }));
    P['→ transacción'] = performance.now() - t0;
    // El re-parseo que actualiza rangos e IDs se hace después de que el
    // navegador pinte la transacción (§6.1); si antes llega otra sincronización,
    // la completa primero (flush), así nunca se imprime con rangos viejos.
    const trustedNow = override ? new Set<string>() : this.trusted;
    sync.diferirReparseo(() => this.reparseAfterBlocks(next, wsModel, trustedNow, t0, !!override));
    requestAnimationFrame(() => setTimeout(() => this.flush(), 0));
  }

  /**
   * El lienzo cambió sin cambiar el texto, por ejemplo al intercambiar dos
   * sentencias idénticas: el modelo del texto toma los IDs del lienzo, así cada
   * línea sigue apuntando a su bloque (breakpoints, resaltado del depurador).
   */
  private adoptBlockIds(wsModel: Module, text: string) {
    const ids = (m: Module) => allStmts(m.body).map((s) => s.id).join('\n');
    if (ids(wsModel) === ids(this.model)) return;
    reconcile(wsModel, this.model);
    this.parsed = indexParsed(this.model);
    this.scopes = analyzeScopes(this.model, this.opaqueBindings);
    this.renderer.remember(this.model, text);
    this.withoutSync(() => this.applyWarnings());
  }

  /** `changedModel`: `wsModel` no es el del lienzo sino uno modificado (renombrar), así que el lienzo se redibuja. */
  private reparseAfterBlocks(next: string, wsModel: Module, trustedNow: Set<string>, t0: number, changedModel = false) {
    const P = this.profile.blocks;
    const tree = lap(P, 'parse', () => this.parser!.parseIncremental(next));
    const r = lap(P, 'B', () => toBlocks(tree, next, this.newId, this.snippet, this.stmtCache));
    lap(P, 'reconcile', () => reconcile(wsModel, r.module));
    const sameShape = !changedModel && lap(P, 'sameShape', () => sameShapeAs(r.module, wsModel, trustedNow));
    this.model = r.module;
    this.parsed = lap(P, 'indexParsed', () => indexParsed(this.model));
    this.scopes = lap(P, 'scopes', () => analyzeScopes(this.model, this.opaqueBindings));
    // Solo se redibuja si el texto normalizó algo (p. ej. `___`, `...`).
    if (sameShape) {
      lap(P, 'remember', () => this.renderer.remember(this.model, next));
      lap(P, 'warnings', () => this.withoutSync(() => this.applyWarnings()));
    } else lap(P, 'render', () => this.render());
    this.hooks.report(performance.now() - t0, r.divergences.length);
  }
}

/**
 * ¿El modelo re-parseado tiene la misma forma que el del lienzo? Las
 * sentencias de pilas intactas son iguales por construcción: solo se
 * comparan las demás.
 */
function sameShapeAs(parsedModel: Module, wsModel: Module, trustedIds: Set<string>): boolean {
  if (parsedModel.body.length !== wsModel.body.length) return false;
  return parsedModel.body.every((s, i) => {
    const w = wsModel.body[i]!;
    if (s.id !== w.id || s.kind !== w.kind) return false;
    // Intacta, salvo lo que depende de la vecina: las líneas en blanco previas
    // (p. ej. el separador entre borradores contiguos).
    if (trustedIds.has(s.id)) return (s.blankBefore ?? 0) === (w.blankBefore ?? 0);
    return JSON.stringify(strip({ body: [s] })) === JSON.stringify(strip({ body: [w] }));
  });
}
