/**
 * Ejecución y depuración en la interfaz (SPEC §4, §6.2).
 *
 * - Durante una sesión se puede seguir editando el texto y los bloques
 *   (desvío de §4.4, pedido del proyecto). Lo que corre es la versión de
 *   cuando empezó; las posiciones de cada pausa se calculan sobre ese texto
 *   congelado (§4.3) y se trasladan al actual con los cambios hechos desde
 *   entonces.
 * - `RUN` se niega a ejecutar si hay huecos `___` (§2.5).
 */
import * as Blockly from 'blockly/core';
import { ChangeSet, type EditorState, Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { Module, Stmt } from '../sync/model.js';
import { explain } from '../runtime/errors.js';
import type { DrawOp, ErrorInfo, Frame, FromWorker, PyPos, RunMode, Subexpr, Value, Watch } from '../runtime/protocol.js';
import { BP_FILE_STRIDE, Cmd, MAX_WATCHES } from '../runtime/protocol.js';
import { loadWatches, saveWatches, watchProblem } from './watches.js';
import { BlockValues } from './blockvalues.js';
import { highlightRange, lineStarts, pyPosToRange, stmtAt } from '../runtime/positions.js';
import { CASO_SECONDS, type Runtime } from '../runtime/host.js';
import { esOpaca, lineasEntrada, llamadaDe, veredictoDe, type Caso, type Modo, type ResultadoCaso } from './casos.js';
import { breakpointConditions, breakpointLines, markActive, markError, markSubexpr } from './debugui.js';
import { diffPause, frameKey, type Change } from './varsdiff.js';
import { renderMemory } from './memory.js';
import { compositeCanvasPng, drawOpsToSvg } from './lienzoexport.js';
import { onPrefsChange, prefs, setPrefs } from './prefstore.js';

/**
 * Modo C (§3.2): en un hosting estático, pasa cuando el Service Worker todavía no controlaba la
 * página (la primera visita). Al recargar, la página queda aislada y corre en el Modo A.
 */
export const MODE_C_HINT =
  'En el Modo C, la entrada de input() se escribe antes de ejecutar y no hay paso a paso. ' +
  'Recargá la página (Ctrl+R) para pasar al Modo A, con entrada interactiva y depuración.';

/**
 * Modo C con la página aislada: un archivo externo corre en un iframe de origen opaco, y
 * Safari no lo deja aislado (§5). Recargar no cambia nada; ejecutarlo sin aislar, sí.
 */
export const MODE_C_SANDBOX_HINT =
  'Este navegador no permite la entrada interactiva ni el paso a paso en un archivo externo, que corre aislado: ' +
  'la entrada de input() se escribe antes de ejecutar. Si el archivo es tuyo, usá Ejecutar › Ejecutar sin aislar.';

/** La explicación del Modo C según su causa. */
export const modeCHint = (pageIsolated = globalThis.crossOriginIsolated === true) => (pageIsolated ? MODE_C_SANDBOX_HINT : MODE_C_HINT);

type FinishedEvent = Extract<Parameters<Parameters<Runtime['on']>[0]>[0], { type: 'finished' }>;

/** Líneas que conserva la consola (§4.9). */
const MAX_LINES = 10_000;

/** M79: líneas por bloque de la consola. */
const CHUNK_LINES = 500;
/** Alto de una línea de la consola (13 px × 1,4 en `style.css`), para estimar el de un bloque. */
const LINE_PX = 18.2;

/** Índice del `n`-ésimo salto de línea de `s` (desde 1), o -1 si tiene menos. */
function nthNewline(s: string, n: number): number {
  let i = -1;
  for (let k = 0; k < n; k++) {
    i = s.indexOf('\n', i + 1);
    if (i < 0) return -1;
  }
  return i;
}

/** Cantidad de saltos de línea de `s`. */
function countLines(s: string): number {
  let n = 0;
  for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) n++;
  return n;
}

/** Las últimas `n` líneas de `s` (contando el final sin salto como parte de la última). */
function lastLines(s: string, n: number): string {
  if (n <= 0) return '';
  let i = s.length;
  if (s.endsWith('\n')) i--;
  for (let k = 0; k < n; k++) {
    i = s.lastIndexOf('\n', i - 1);
    if (i < 0) return s;
  }
  return s.slice(i + 1);
}
const REPL_HIST_PREFIX = 'hijitus-repl:';
const MAX_REPL_HIST = 200;

export type RunState = 'loading' | 'unavailable' | 'idle' | 'running' | 'paused' | 'input';

export interface RunnerDeps {
  view: EditorView;
  ws: Blockly.WorkspaceSvg;
  /** El runtime, cuando se sepa en qué modo corre (o null si no se puede ejecutar). */
  runtime: Promise<Runtime | null>;
  /** Modelo sincronizado con el texto actual. */
  model(): Module;
  /** Avisa cambios de estado (para habilitar botones). */
  onState(s: RunState): void;
  /** Marca un bloque como seleccionado sin quitarle el foco al editor de texto. */
  showSelected(b: Blockly.BlockSvg): void;
  /** Pone un panel al frente de su grupo. */
  showPanel(t: Tab): void;
  /** Muestra un aviso en la barra de estado. */
  warn?(msg: string): void;
  /** Muestra información en la barra de estado. */
  info?(msg: string): void;
  /** M22: los otros archivos `.py` del proyecto, con su texto de ahora. */
  projectFiles?(except: string): { clave: string; name: string; code: string }[];
  /** M22: el estado del editor de un archivo del proyecto (para sus breakpoints). */
  stateOf?(clave: string): EditorState | null;
  /** M22: muestra otro archivo del proyecto; false si no se pudo. */
  showFile?(clave: string): Promise<boolean>;
}

/**
 * M22: un archivo de la sesión: el que se ejecuta (índice 0, sin nombre: el
 * Worker lo llama `<alumno>`) o uno que puede importar. Su texto al empezar,
 * las ediciones desde entonces y el modelo con los IDs de sus bloques.
 */
interface FrozenFile {
  key: string;
  name: string;
  index: number;
  text: string;
  doc: Text | null;
  /** null hasta que se muestra por primera vez (los otros archivos no tienen bloques hasta entonces). */
  model: Module | null;
  starts: number[];
  /** Cambios al texto desde que empezó la sesión (null: no hay sesión). */
  edits: ChangeSet | null;
  /** Cambios acumulados desde la última ejecución (incluso tras terminar, M75). */
  lastEdits: ChangeSet | null;
}

/** M27: cuántas pausas se recuerdan para el paso atrás. */
const MAX_HISTORY = 500;

type PausedEvent = Extract<FromWorker, { type: 'paused' }>;

function frozenFile(key: string, name: string, index: number, text: string, model: Module | null): FrozenFile {
  return { key, name, index, text, doc: Text.of(text.split('\n')), model, starts: lineStarts(text), edits: null, lastEdits: null };
}

/** ¿Hay huecos `___` en código que se ejecuta? (los borradores no cuentan) */
function hasHole(m: Module): boolean {
  const json = JSON.stringify(m.body, (_k, v: unknown) => ((v as { kind?: string } | null)?.kind === 'draft' ? undefined : v));
  return json.includes('"kind":"hole"');
}

/** Pestañas del panel de la derecha y su contenido. */
/** Los paneles que el Runner pone al frente (ver `dock.ts`). */
export type Tab = 'terminal' | 'guia' | 'consigna' | 'casos' | 'vars' | 'lienzo' | 'apunte';

export class Runner {
  private state: RunState;
  /**
   * M22: los archivos de la última sesión, por clave, y el del archivo que se
   * ve (o uno suelto, si no es de la sesión). Lo de abajo es siempre del que se ve.
   */
  private session = new Map<string, FrozenFile>();
  private cur: FrozenFile = frozenFile('', '', -1, '', { body: [] });
  private get frozenText(): string {
    return this.cur.text;
  }
  private get edits(): ChangeSet | null {
    return this.cur.edits;
  }
  private set edits(c: ChangeSet | null) {
    this.cur.edits = c;
  }
  private get lastRunEdits(): ChangeSet | null {
    return this.cur.lastEdits;
  }
  private set lastRunEdits(c: ChangeSet | null) {
    this.cur.lastEdits = c;
  }
  private get frozenModel(): Module {
    return this.cur.model ?? { body: [] };
  }
  private get starts(): number[] {
    return this.cur.starts;
  }
  private highlighted: Blockly.BlockSvg | null = null;
  /** El bloque de la sentencia pausada (en una compuesta, `highlighted` queda vacío: se marca la cabecera). */
  private activeBlock: Blockly.BlockSvg | null = null;
  /** M26: los globos con los valores sobre los bloques. */
  private blockValues: BlockValues | null = null;
  private lines = 0;
  private dropped = false;
  private runCount = 0;
  private lastRunOutput = '';
  private readonly out: HTMLElement;
  private readonly vars: HTMLElement;
  private readonly inputRow: HTMLElement;
  private readonly inputField: HTMLInputElement;
  private readonly preload: HTMLTextAreaElement;
  private readonly preloadToggle: HTMLButtonElement;
  /** El alumno prendió la entrada precargada (fuera del Modo C, donde siempre rige). */
  private preloadOn = false;
  private rt: Runtime | null = null;
  // Terminal `>>>` (REPL): corre en el mismo Worker que el programa.
  private readonly replInput: HTMLInputElement;
  private readonly replPrompt: HTMLElement;
  /** Líneas de una entrada que todavía no está completa (`...`). */
  private replBuffer: string[] = [];
  private readonly replHistory: string[] = [];
  private projectId = '';
  /** Búsqueda hacia atrás en el historial (Ctrl+R, M72). */
  private searchActive = false;
  private searchQuery = '';
  private searchMatchAt = -1;
  /** Posición al recorrer el historial con ↑/↓ (=== largo: la línea nueva). */
  private histAt = 0;
  private histDraft = '';
  /** La ejecución en curso es una entrada de la terminal. */
  private replActive = false;
  /** Probar casos: el caso que está corriendo (§4.4). */
  private casoWait: { resolve: (r: { e: FinishedEvent; timedOut: boolean }) => void; timedOut: boolean } | null = null;
  /** Probar casos: el alumno pidió detener (no es un veredicto). */
  private casosStopped = false;

  // ------------------------------------------------------------------ repetir con la misma entrada (M76)

  private readonly repeatButton: HTMLButtonElement;

  // ------------------------------------------------------------------ paso atrás (M27)

  /** Las pausas de esta sesión, hasta `MAX_HISTORY`, para volver a mirarlas. */
  private history: PausedEvent[] = [];
  /** La que se muestra; null: la última, donde está detenido el programa. */
  private viewing: number | null = null;
  private readonly backButton: HTMLButtonElement;
  private readonly historyNote: HTMLElement;
  /** La entrada precargada de la ejecución en curso, para repetirla. */
  private runPreloaded: string[] | null = null;
  /** Lo que se escribió en los `input()` de la ejecución en curso. */
  private runInputs: string[] = [];
  /** La entrada de la última ejecución (RUN o DEBUG): escrita, o precargada; null si no hubo una. */
  private lastInputs: { lines: string[]; preloaded: boolean } | null = null;
  /** Las respuestas que quedan por dar solas a los `input()` de esta ejecución. */
  private replay: string[] | null = null;
  /** La entrada precargada de esta ejecución, si la elige «repetir» y no el botón. */
  private preloadOverride: string[] | null = null;
  /** M186: llamada de función para depurar un caso individual (se consume una sola vez). */
  private llamadaOverride: Record<string, unknown> | null = null;

  /** Responde un `input()`: lo muestra como si se hubiera escrito y lo anota para repetir. */
  private answerInput(text: string) {
    this.print(text + '\n', 'echo');
    this.inputRow.hidden = true;
    this.runInputs.push(text);
    this.set('running');
    this.rt!.provideInput(text);
  }

  /**
   * «Repetir con la misma entrada» (M76): vuelve a ejecutar y responde solo
   * los `input()` con lo que se escribió la última vez, en el mismo orden, así
   * la salida es la misma. Si la última vez la entrada fue precargada, se
   * precarga la misma. Si el programa pide más que antes, se escribe a mano.
   */
  repeatLast(): boolean {
    if (this.state !== 'idle' || !this.lastInputs) return false;
    const { lines, preloaded } = this.lastInputs;
    if (preloaded || this.rt?.env === 'C') this.preloadOverride = [...lines];
    else this.replay = [...lines];
    this.start('run');
    return true;
  }

  // ------------------------------------------------------------------ expresiones vigiladas (M25)

  private readonly watchList: HTMLElement;
  private readonly watchMsg: HTMLElement;
  /** Las expresiones del archivo que se ve, y su clave de almacenamiento. */
  private watches: string[] = [];
  private watchFile = '';
  /** Los valores de la última pausa; null fuera de una pausa. */
  private watchValues: Watch[] | null = null;
  /**
   * Se le mandó al Worker una lista nueva (expresiones vigiladas, M25, o
   * condiciones, M24) en la pausa: la próxima pausa es la misma, con eso al día.
   */
  private refreshing = false;
  /** Lo que hay que mandar cuando vuelva esa pausa: el Worker atiende una cosa por vez. */
  private pendingRefresh = new Set<'watches' | 'conditions'>();
  /** Un comando pedido mientras tanto: sale con esa pausa. */
  private queuedCmd: (typeof Cmd)[keyof typeof Cmd] | null = null;
  /** M24: las condiciones que tiene el Worker, en JSON, para saber si cambiaron. */
  private sentConditions = '{}';
  /** M24: «ejecutar hasta el cursor»: el breakpoint de un solo uso (línea del texto congelado), hasta la próxima pausa. */
  private tempLine: number | null = null;

  /** En una pausa, le manda al Worker la lista nueva; si ya está con otra, después. */
  private refresh(kind: 'watches' | 'conditions') {
    if (this.refreshing) {
      this.pendingRefresh.add(kind);
      return;
    }
    if (this.state === 'paused') this.sendRefresh(kind);
  }

  private sendRefresh(kind: 'watches' | 'conditions') {
    if (!this.rt) return;
    this.refreshing = true;
    if (kind === 'watches') this.rt.rewatch(this.watches);
    else {
      const c = this.frozenConditions();
      this.sentConditions = JSON.stringify(c);
      this.rt.reconditions(c);
    }
  }

  /** El archivo que se ve cambió: sus expresiones vigiladas y (M22) su parte de la sesión. */
  setWatchFile(clave: string) {
    this.showing(clave);
    if (clave === this.watchFile) return;
    this.watchFile = clave;
    this.watches = loadWatches(clave);
    // Los valores eran de otro archivo: se muestran de nuevo en la próxima pausa.
    this.watchValues = null;
    this.watchMsg.textContent = '';
    this.watchesChanged(false);
  }

  // ------------------------------------------------------------------ archivos de la sesión (M22)

  /** El editor muestra otro archivo: lo marcado era del anterior, y los bloques ya no están. */
  private showing(clave: string) {
    if (clave === this.cur.key && this.cur.index >= 0) return;
    this.cur = this.session.get(clave) ?? frozenFile(clave, '', -1, '', { body: [] });
    this.highlighted = null;
    this.headerMark = null;
    this.activeBlock = null;
    this.blockValues?.show(null, () => null);
    markActive(this.d.view, null);
    markSubexpr(this.d.view, null);
    if (this.state === 'running' || this.state === 'paused' || this.state === 'input') markError(this.d.view, null);
  }

  /** El archivo terminó de cargar (con sus bloques): si la pausa es de él, se vuelve a marcar. */
  fileLoaded(clave: string) {
    const rec = this.session.get(clave);
    if (!rec || rec !== this.cur) return;
    // Cada vez que se muestra, sus bloques se crean de nuevo, con IDs nuevos: si el texto es el
    // de cuando empezó, el modelo se toma de nuevo; si no, `blockFor` busca por posición.
    if (this.d.view.state.doc.toString() === rec.text) rec.model = structuredClone(this.d.model());
    const shown = this.shownPause;
    if (this.state === 'paused' && shown && this.keyOf(shown.pos.file) === clave) this.markPause(shown);
  }

  /** ¿El archivo es de la sesión (el que corre o uno que puede importar)? */
  inSession(clave: string): boolean {
    return this.session.has(clave);
  }

  /** La clave del archivo que el Worker nombra `file` (sin nombre: el que se ejecuta). */
  private keyOf(file: string | undefined): string | null {
    for (const rec of this.session.values()) if (file === undefined ? rec.index === 0 : rec.name === file) return rec.key;
    return null;
  }

  /** Muestra el archivo `clave` si no es el que se ve; false si no se pudo. */
  private async showKey(clave: string | null): Promise<boolean> {
    if (clave === null) return false;
    if (clave === this.cur.key) return true;
    return (await this.d.showFile?.(clave)) === true && this.cur.key === clave;
  }

  /** Congela el archivo que se ve y los que puede importar; devuelve estos últimos para el Worker. */
  private freeze(model: Module | null): { name: string; code: string }[] {
    const key = this.cur.key;
    const home = frozenFile(key, '', 0, this.d.view.state.doc.toString(), model ? structuredClone(model) : null);
    this.session = new Map([[key, home]]);
    const files = this.d.projectFiles?.(key) ?? [];
    files.forEach((f, i) => this.session.set(f.clave, frozenFile(f.clave, f.name, i + 1, f.code, null)));
    this.cur = home;
    return files.map(({ name, code }) => ({ name, code }));
  }

  /** Agrega una expresión; si no se puede vigilar, dice por qué y no la agrega. */
  addWatch(text: string): boolean {
    const t = text.trim();
    const problem = watchProblem(t);
    if (problem) {
      this.watchMsg.textContent = problem;
      this.watchMsg.classList.add('err');
      return false;
    }
    this.watchMsg.textContent = '';
    this.watchMsg.classList.remove('err');
    if (this.watches.includes(t)) return true;
    if (this.watches.length >= MAX_WATCHES) {
      this.watchMsg.textContent = `Se pueden vigilar hasta ${MAX_WATCHES} expresiones.`;
      this.watchMsg.classList.add('err');
      return false;
    }
    this.watches.push(t);
    this.watchesChanged(true);
    return true;
  }

  removeWatch(text: string) {
    this.watches = this.watches.filter((w) => w !== text);
    this.watchesChanged(true);
  }

  private watchesChanged(save: boolean) {
    if (save && this.watchFile) saveWatches(this.watchFile, this.watches);
    // En una pausa se evalúan ya, sin seguir.
    this.refresh('watches');
    this.renderWatches();
  }

  private renderWatches() {
    const fmt = this.valueFmt;
    const items = this.watches.map((text) => {
      const li = document.createElement('li');
      li.className = 'watch';
      const w = this.watchValues?.find((x) => x.text === text);
      const val = document.createElement('span');
      val.className = 'watch-text';
      if (w?.value && fmt) val.textContent = `${text} = ${fmt(w.value)}`;
      else if (w?.error) {
        val.textContent = `${text}: ${w.error}`;
        li.classList.add('watch-error');
      } else {
        val.textContent = `${text} = …`;
        val.title = 'Se evalúa en cada pausa del depurador';
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'watch-del';
      del.textContent = '×';
      del.title = 'Dejar de vigilar';
      del.setAttribute('aria-label', `Dejar de vigilar ${text}`);
      del.addEventListener('click', () => this.removeWatch(text));
      li.append(val, del);
      return li;
    });
    this.watchList.replaceChildren(...items);
  }

  constructor(private readonly d: RunnerDeps) {
    this.preload = document.getElementById('preload') as HTMLTextAreaElement;
    this.out = document.getElementById('console-out')!;
    // M79: subir deja de seguir la salida; volver al final (o «Ir al final») la retoma.
    this.toEnd = document.getElementById('console-end') as HTMLButtonElement;
    this.toEnd.addEventListener('click', () => this.scrollToEnd(true));
    this.out.addEventListener('scroll', () => {
      this.follow = this.out.scrollHeight - this.out.scrollTop - this.out.clientHeight < 24;
      this.updateFollow();
    });
    this.vars = document.getElementById('vars-body')!;
    this.watchList = document.getElementById('watch-list')!;
    this.watchMsg = document.getElementById('watch-msg')!;
    const watchInput = document.getElementById('watch-input') as HTMLInputElement;
    document.getElementById('watch-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.addWatch(watchInput.value)) watchInput.value = '';
    });
    this.canvas = document.getElementById('lienzo') as HTMLCanvasElement;
    this.turtleLayer = document.getElementById('lienzo-tortugas') as HTMLCanvasElement;
    // Vista de memoria estilo Python Tutor (§4.7, F3), alternable y recordada.
    const toggle = document.getElementById('mem-toggle') as HTMLButtonElement;
    this.memoryView = prefs().vistaMemoria;
    const label = () => {
      toggle.textContent = this.memoryView ? 'Ver lista' : 'Ver memoria';
      toggle.setAttribute('aria-pressed', String(this.memoryView));
    };
    label();
    toggle.addEventListener('click', () => {
      setPrefs({ vistaMemoria: !this.memoryView });
    });
    this.inputRow = document.getElementById('console-input')!;
    this.inputField = this.inputRow.querySelector('input')!;
    this.inputField.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || this.state !== 'input') return;
      const text = this.inputField.value;
      this.inputField.value = '';
      this.answerInput(text);
    });
    this.repeatButton = document.getElementById('console-repeat') as HTMLButtonElement;
    this.backButton = document.getElementById('btn-back') as HTMLButtonElement;
    this.historyNote = document.getElementById('history-note')!;
    this.backButton.addEventListener('click', () => this.stepBack());
    document.getElementById('history-prev')!.addEventListener('click', () => this.stepBack());
    document.getElementById('history-next')!.addEventListener('click', () => this.stepForward());
    document.getElementById('history-live')!.addEventListener('click', () => this.showCurrent());
    this.repeatButton.addEventListener('click', () => this.repeatLast());
    this.replInput = document.getElementById('repl-input') as HTMLInputElement;
    this.replPrompt = document.getElementById('repl-prompt')!;
    this.replInput.addEventListener('keydown', (e) => this.onReplKey(e));
    document.getElementById('console-clear')!.addEventListener('click', () => this.clearConsole());
    document.getElementById('console-copy')!.addEventListener('click', () => {
      void navigator.clipboard.writeText(this.lastRunOutput).then(
        () => this.d.warn?.('Salida copiada al portapapeles.'),
        () => this.d.warn?.('No se pudo copiar la salida.'),
      );
    });
    document.getElementById('console-save')!.addEventListener('click', () => {
      const a = document.createElement('a');
      this.flushConsole();
      const blob = new Blob([this.out.textContent ?? ''], { type: 'text/plain;charset=utf-8' });
      a.href = URL.createObjectURL(blob);
      a.download = 'consola.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 0);
    });
    // Entrada precargada: en el Modo C es la única forma de dar entrada; en los demás, a pedido.
    this.preloadToggle = document.getElementById('preload-toggle') as HTMLButtonElement;
    this.preloadOn = prefs().entradaPrecargada;
    this.preloadToggle.addEventListener('click', () => {
      if (this.rt?.env === 'C') return;
      setPrefs({ entradaPrecargada: !this.preloadOn });
      if (this.preloadOn) this.preload.focus();
    });
    this.updatePreload();
    // Las dos se recuerdan como preferencias (M99): el botón y el diálogo cambian lo mismo.
    onPrefsChange((p) => {
      if (p.vistaMemoria !== this.memoryView) {
        this.memoryView = p.vistaMemoria;
        label();
        if (this.lastVars) this.showVars(...this.lastVars);
      }
      if (p.entradaPrecargada !== this.preloadOn) {
        this.preloadOn = p.entradaPrecargada;
        this.updatePreload();
      }
    });
    this.state = 'loading';
    d.onState(this.state);
    void d.runtime.then((rt) => {
      if (!rt) {
        this.set('unavailable');
        return;
      }
      this.attach(rt);
    });
  }

  /** Cambia el runtime (p. ej. al pasar a uno aislado para un archivo externo). */
  attach(rt: Runtime) {
    if (this.rt === rt) return;
    this.detach?.();
    this.rt = rt;
    this.set('loading');
    this.refreshWorkerDiag();
    this.detach = rt.on((e) => this.onEvent(e));
    rt.ready.then(
        (info) => {
          if (this.rt !== rt) return;
          this.pythonVersion = info.python;
          // Modo C: la entrada se escribe antes de ejecutar (§3.2). En un iframe
          // aislado el modo se conoce recién ahora.
          this.updatePreload();
          this.refreshWorkerDiag();
          this.set('idle');
        },
        (err: unknown) => {
          if (this.rt !== rt) return;
          this.print(`No se pudo cargar Python: ${String(err)}\n`, 'err');
          this.refreshWorkerDiag();
          this.set('unavailable');
        },
      );
  }

  /** Diagnóstico del Worker principal y de reserva (M152). */
  refreshWorkerDiag() {
    const el = document.getElementById('worker-diag');
    if (!el) return;
    const st = this.rt?.workerStatus();
    if (!st) {
      el.textContent = '';
      return;
    }
    const label = (s: 'none' | 'loading' | 'ready' | 'failed') =>
      s === 'ready' ? 'listo' : s === 'loading' ? 'cargando…' : s === 'failed' ? 'error' : 'sin reserva';
    const rLabel = st.reserve === 'ready' ? 'lista' : st.reserve === 'loading' ? 'cargando…' : st.reserve === 'failed' ? 'error' : 'sin reserva';
    el.textContent = `Python: ${label(st.active)} · reserva: ${rLabel}`;
    el.dataset.active = st.active;
    el.dataset.reserve = st.reserve;
  }

  /** Reinicio limpio del intérprete Python (M152): recicla el Worker y limpia el REPL. */
  async restartInterpreter(): Promise<{ ms: number; promotedReserve: boolean } | null> {
    if (!this.rt) return null;
    this.setReplBuffer([]);
    this.replActive = false;
    this.set('loading');
    this.refreshWorkerDiag();
    try {
      const res = await this.rt.restart('reiniciado por el usuario');
      this.pythonVersion = res.python;
      this.print(`(Python listo en ${res.ms} ms${res.promotedReserve ? ', reserva promovida' : ''}.)\n`, 'note');
      this.set('idle');
      this.refreshWorkerDiag();
      return { ms: res.ms, promotedReserve: res.promotedReserve };
    } catch (err: unknown) {
      this.print(`No se pudo reiniciar Python: ${String(err)}\n`, 'err');
      this.set('unavailable');
      this.refreshWorkerDiag();
      return null;
    }
  }

  private detach: (() => void) | undefined;

  /** Versión de Python del runtime activo, cuando ya cargó. */
  pythonVersion: string | null = null;

  /** Última pausa (para las trazas de referencia del depurador). */
  lastPause: Extract<Parameters<Parameters<Runtime['on']>[0]>[0], { type: 'paused' }> | null = null;

  /** Modo del entorno, si ya se conoce. */
  get env() {
    return this.rt?.env ?? null;
  }

  get current(): RunState {
    return this.state;
  }

  private set(s: RunState) {
    this.state = s;
    if (s !== 'paused') this.leaveHistory();
    this.updateHistory();
    this.repeatButton.disabled = s !== 'idle' || !this.lastInputs;
    // M26: los globos son de la pausa: al seguir, se van.
    if (s !== 'paused') this.blockValues?.clear();
    this.replInput.disabled = s !== 'idle';
    this.replInput.placeholder =
      s === 'loading'
        ? 'Cargando Python…'
        : s === 'unavailable'
          ? 'Python no está disponible'
          : s === 'idle'
            ? 'Escribí Python y Enter (por ejemplo: 2 + 3)'
            : '';
    this.d.onState(s);
  }

  // ------------------------------------------------------------------ terminal (REPL)

  /** Lleva el foco a la terminal. */
  focusRepl() {
    this.replInput.focus();
  }

  /** Carga el historial de la terminal para el proyecto activo (M72). */
  setProject(id: string) {
    if (this.projectId === id) return;
    this.projectId = id;
    this.replHistory.length = 0;
    try {
      const raw = localStorage.getItem(REPL_HIST_PREFIX + id);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-MAX_REPL_HIST)) {
          if (typeof item === 'string' && item.trim() !== '') this.replHistory.push(item);
        }
      }
    } catch {
      // localStorage no disponible o corrupto: se arranca vacío.
    }
    this.histAt = this.replHistory.length;
    this.histDraft = '';
  }

  private saveReplHistory() {
    if (!this.projectId) return;
    try {
      const trimmed = this.replHistory.slice(-MAX_REPL_HIST);
      localStorage.setItem(REPL_HIST_PREFIX + this.projectId, JSON.stringify(trimmed));
    } catch {
      // Sin espacio en localStorage.
    }
  }

  private findHistoryMatch(query: string, fromIndex: number): number {
    if (!query) return fromIndex >= 0 && fromIndex < this.replHistory.length ? fromIndex : -1;
    for (let i = Math.min(fromIndex, this.replHistory.length - 1); i >= 0; i--) {
      if (this.replHistory[i]!.includes(query)) return i;
    }
    return -1;
  }

  private updateSearchPrompt() {
    this.replPrompt.textContent = this.searchQuery ? `(buscar '${this.searchQuery}'):` : '(buscar):';
  }

  private stopSearch(restoreEmpty = false) {
    if (!this.searchActive) return;
    this.searchActive = false;
    this.searchQuery = '';
    this.searchMatchAt = -1;
    this.replPrompt.textContent = this.replBuffer.length ? '...' : '>>>';
    if (restoreEmpty) this.replInput.value = '';
  }

  private onReplKey(e: KeyboardEvent) {
    const inp = this.replInput;
    if (e.key.toLowerCase() === 'r' && e.ctrlKey) {
      e.preventDefault();
      if (!this.searchActive) {
        this.searchActive = true;
        this.searchQuery = '';
        this.searchMatchAt = this.replHistory.length - 1;
        this.updateSearchPrompt();
        if (this.searchMatchAt >= 0) inp.value = this.replHistory[this.searchMatchAt]!;
      } else {
        const next = this.findHistoryMatch(this.searchQuery, this.searchMatchAt - 1);
        if (next >= 0) {
          this.searchMatchAt = next;
          inp.value = this.replHistory[next]!;
        }
      }
      return;
    }
    if (this.searchActive) {
      if (e.key === 'Escape' || (e.key.toLowerCase() === 'g' && e.ctrlKey)) {
        e.preventDefault();
        this.stopSearch(true);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        this.stopSearch(false);
        this.submitRepl(inp.value);
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        this.searchQuery = this.searchQuery.slice(0, -1);
        this.searchMatchAt = this.findHistoryMatch(this.searchQuery, this.replHistory.length - 1);
        if (this.searchMatchAt >= 0) inp.value = this.replHistory[this.searchMatchAt]!;
        this.updateSearchPrompt();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
        this.stopSearch(false);
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        this.searchQuery += e.key;
        const m = this.findHistoryMatch(this.searchQuery, this.replHistory.length - 1);
        if (m >= 0) {
          this.searchMatchAt = m;
          inp.value = this.replHistory[m]!;
        }
        this.updateSearchPrompt();
        return;
      }
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      this.submitRepl(inp.value);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const h = this.replHistory;
      if (this.histAt === h.length) this.histDraft = inp.value;
      this.histAt = Math.max(0, Math.min(h.length, this.histAt + (e.key === 'ArrowUp' ? -1 : 1)));
      inp.value = this.histAt === h.length ? this.histDraft : h[this.histAt]!;
      inp.setSelectionRange(inp.value.length, inp.value.length);
    } else if (e.key === 'Tab') {
      // Sangría dentro de un bloque, como en la terminal de Python.
      if (this.replBuffer.length === 0 && inp.value.trim() === '') return;
      e.preventDefault();
      inp.setRangeText('    ', inp.selectionStart ?? inp.value.length, inp.selectionEnd ?? inp.value.length, 'end');
    } else if (e.key === 'c' && e.ctrlKey && inp.selectionStart === inp.selectionEnd) {
      // Ctrl+C sin selección: descarta la entrada a medio escribir.
      e.preventDefault();
      this.print(`${this.replPrompt.textContent} ${inp.value}\nKeyboardInterrupt\n`, 'err');
      inp.value = '';
      this.setReplBuffer([]);
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      this.clearConsole();
    }
  }

  private setReplBuffer(lines: string[]) {
    this.replBuffer = lines;
    this.replPrompt.textContent = lines.length ? '...' : '>>>';
  }

  /** Una línea de la terminal: se manda al Worker, que dice si está completa (`codeop`). */
  submitRepl(line: string) {
    if (this.state !== 'idle' || !this.rt) return;
    this.replInput.value = '';
    this.print(`${this.replPrompt.textContent} `, 'prompt');
    this.print(line + '\n', 'echo');
    if (line.trim() !== '' && this.replHistory[this.replHistory.length - 1] !== line) {
      this.replHistory.push(line);
      this.saveReplHistory();
    }
    this.histAt = this.replHistory.length;
    this.histDraft = '';
    const lines = [...this.replBuffer, line];
    if (lines.length === 1 && line.trim() === '') return;
    this.setReplBuffer(lines);
    this.replActive = true;
    this.set('running');
    this.rt.start(lines.join('\n'), 'repl');
  }

  /** Envía una selección o sentencia del editor a la terminal (M71). */
  submitSelection(raw: string) {
    if (this.state !== 'idle' || !this.rt) {
      if (this.state === 'paused' || this.state === 'running' || this.state === 'input') {
        const msg = 'No se puede enviar a la terminal durante una ejecución o depuración.';
        this.d.warn?.(msg);
        this.print(`(${msg})\n`, 'note');
      }
      return;
    }
    const rawLines = raw.replace(/\r\n/g, '\n').split('\n');
    while (rawLines.length && rawLines[0]!.trim() === '') rawLines.shift();
    while (rawLines.length && rawLines[rawLines.length - 1]!.trim() === '') rawLines.pop();
    if (rawLines.length === 0) return;

    const indents = rawLines.filter((l) => l.trim() !== '').map((l) => l.match(/^[ \t]*/)![0].length);
    const minIndent = indents.length ? Math.min(...indents) : 0;
    const lines = rawLines.map((l) => l.slice(minIndent));

    // Una sentencia compuesta necesita línea en blanco al final para que `codeop` la ejecute.
    const isCompound = lines.length > 1 || /:\s*(#.*)?$/.test(lines[0]!);
    const toSend = isCompound ? [...lines, ''] : lines;

    for (let i = 0; i < toSend.length; i++) {
      const prompt = i === 0 && this.replBuffer.length === 0 ? '>>>' : '...';
      const line = toSend[i]!;
      this.print(`${prompt} `, 'prompt');
      this.print(line + '\n', 'echo');
      if (line.trim() !== '' && this.replHistory[this.replHistory.length - 1] !== line) {
        this.replHistory.push(line);
        this.saveReplHistory();
      }
    }
    this.histAt = this.replHistory.length;
    this.histDraft = '';
    const all = [...this.replBuffer, ...toSend];
    this.setReplBuffer(all);
    this.replActive = true;
    this.set('running');
    this.rt.start(all.join('\n'), 'repl');
  }

  /** Fin de una entrada de la terminal. */
  private replFinished(e: Extract<Parameters<Parameters<Runtime['on']>[0]>[0], { type: 'finished' }>) {
    this.replActive = false;
    this.inputRow.hidden = true;
    if (e.status !== 'incomplete') this.setReplBuffer([]);
    if (e.status === 'stopped') this.print('KeyboardInterrupt\n', 'err');
    if (e.status === 'error' && e.error) {
      // La posición es de la terminal, no del programa: no se marca el editor.
      this.printExplanation(e.error);
      this.print(e.error.traceback.endsWith('\n') ? e.error.traceback : e.error.traceback + '\n', 'err');
    }
    if (this.state !== 'unavailable') this.set('idle');
    this.replInput.focus();
  }

  // ------------------------------------------------------------------ Probar casos (§4.4)

  /** ¿El programa tiene huecos? Los marca y avisa; true si no se puede ejecutar. */
  private refuseHoles(): boolean {
    markError(this.d.view, null);
    if (!hasHole(this.d.model())) return false;
    const at = this.d.view.state.doc.toString().search(/\b___\b/);
    if (at >= 0) markError(this.d.view, { from: at, to: at + 3 });
    this.clearConsole();
    this.print('Hay huecos vacíos (___) en el programa: completalos antes de ejecutar.\n', 'err');
    return true;
  }

  /**
   * Corre el programa contra cada caso, uno por vez, con la entrada precargada.
   * Devuelve null si no se pudo empezar (ocupado, huecos) o si el alumno lo detuvo.
   */
  async probarCasos(casos: Caso[], modo: Modo): Promise<ResultadoCaso[] | null> {
    if (this.state !== 'idle' || !this.rt || this.refuseHoles()) return null;
    const files = this.freeze(null);
    const code = this.frozenText;
    this.clearConsole();
    this.setReplBuffer([]);
    this.lock(true);
    this.set('running');
    this.casosStopped = false;
    this.print(`Probando ${casos.length} ${casos.length === 1 ? 'caso' : 'casos'}…\n`, 'note');
    const out: ResultadoCaso[] = [];
    try {
      for (const caso of casos) {
        const { e, timedOut } = await new Promise<{ e: FinishedEvent; timedOut: boolean }>((resolve) => {
          this.casoWait = { resolve, timedOut: false };
          this.rt!.start(code, 'casos', [], undefined, {
            inputs: lineasEntrada(caso.entrada),
            ...(caso.funcion ? { llamada: llamadaDe(caso.funcion) } : {}),
            files,
          });
        });
        if (timedOut) {
          out.push({ caso, veredicto: 'tiempo', obtenida: '', mensajes: [], error: `superó el tiempo límite (${CASO_SECONDS} s)` });
        } else if (e.caso && esOpaca(caso)) {
          // Opaca o de verificación: ni la salida, ni los valores, ni el mensaje del error, que pueden mostrar los datos.
          const r: ResultadoCaso = { caso, veredicto: await veredictoDe(caso, e.caso, modo), obtenida: '', mensajes: [] };
          if (e.error) r.error = e.error.type;
          out.push(r);
        } else if (e.caso) {
          const r: ResultadoCaso = { caso, veredicto: await veredictoDe(caso, e.caso, modo), obtenida: e.caso.salida, mensajes: e.caso.mensajes, cortada: e.caso.cortada };
          if (e.error) r.error = `${e.error.type}: ${e.error.message}`;
          const f = e.caso.funcion;
          if (f) {
            r.obtenido = f.obtenido;
            r.impresa = f.impresa;
            if (f.esperado !== undefined) r.esperado = f.esperado;
          }
          out.push(r);
        } else if (this.casosStopped || e.status === 'stopped') {
          this.print('\n(Prueba de casos detenida.)\n', 'note');
          return null;
        } else {
          const msg = e.error ? (esOpaca(caso) ? e.error.type : `${e.error.type}: ${e.error.message}`) : 'no terminó';
          out.push({ caso, veredicto: 'error', obtenida: '', mensajes: [], error: msg });
        }
      }
      const bien = out.filter((r) => r.veredicto === 'ok').length;
      this.print(`${bien} de ${out.length} ${out.length === 1 ? 'caso bien' : 'casos bien'}.\n`, bien === out.length ? 'note' : 'err');
      return out;
    } finally {
      this.casoWait = null;
      this.lock(false);
      if ((this.state as RunState) !== 'unavailable') this.set('idle');
    }
  }

  // ------------------------------------------------------------------ comandos

  /** `until` (M24): «ejecutar hasta el cursor» desde el principio: depura sin pausar hasta esa línea o un breakpoint. */
  start(mode: RunMode, until?: number) {
    if (this.state !== 'idle' || !this.rt) return;
    if (mode === 'debug' && this.rt.env === 'C') return;
    const model = this.d.model();
    markError(this.d.view, null);
    if (hasHole(model)) {
      const at = this.d.view.state.doc.toString().search(/\b___\b/);
      if (at >= 0) markError(this.d.view, { from: at, to: at + 3 });
      this.clearConsole();
      this.print('Hay huecos vacíos (___) en el programa: completalos antes de ejecutar.\n', 'err');
      return;
    }
    const files = this.freeze(model);
    // M99: con «Limpiar la consola al ejecutar» apagado, la salida anterior queda arriba de una raya.
    this.runCount++;
    this.lastRunOutput = '';
    if (prefs().limpiarConsola) this.clearConsole();
    this.flushConsole();
    if (this.out.childNodes.length) this.printRunSeparator(mode);
    this.setReplBuffer([]);
    this.vars.replaceChildren();
    this.lastVars = null;
    this.prevStack = null;
    this.history = [];
    this.viewing = null;
    this.changes = new Map();
    this.clearCanvas();
    this.drewThisRun = false;
    this.lock(true);
    this.set('running');
    let inputs = this.usesPreload() && !this.replay ? this.preload.value.split('\n') : undefined;
    if (inputs && inputs[inputs.length - 1] === '') inputs.pop();
    if (this.preloadOverride) inputs = this.preloadOverride;
    this.preloadOverride = null;
    this.runInputs = [];
    this.runPreloaded = inputs ? [...inputs] : null;
    this.refreshing = false;
    this.pendingRefresh.clear();
    this.queuedCmd = null;
    this.watchValues = null;
    this.renderWatches();
    this.tempLine = until ?? null;
    const conditions = this.frozenConditions();
    this.sentConditions = JSON.stringify(conditions);
    const llamada = this.llamadaOverride;
    this.llamadaOverride = null;
    this.rt.start(this.frozenText, mode, this.frozenBreakpoints(), undefined, {
      ...(inputs ? { inputs } : {}),
      ...(llamada ? { llamada } : {}),
      watches: this.watches,
      conditions,
      continueFirst: until !== undefined,
      files,
    });
  }

  /** M186: depura un caso visible con su entrada y/o llamada precargada. */
  debugCaso(caso: Caso): boolean {
    if (esOpaca(caso) || this.state !== 'idle' || !this.rt) return false;
    if (this.rt.env === 'C') {
      this.d.warn?.('En el Modo C no está disponible el paso a paso.');
      return false;
    }
    this.preloadOverride = lineasEntrada(caso.entrada);
    this.llamadaOverride = caso.funcion ? llamadaDe(caso.funcion) : null;
    this.start('debug');
    return true;
  }

  /**
   * Ejecuta un ejemplo efímero (p. ej. del panel Apunte) sin tocar los
   * archivos del estudiante. Soporta ejecución normal, paso a paso y vista de
   * memoria.
   */
  startEphemeral(
    code: string,
    mode: RunMode,
    opts: { inputs?: string[]; memory?: boolean; label?: string } = {},
  ): boolean {
    if (this.state !== 'idle' || !this.rt) return false;
    if (mode === 'debug' && this.rt.env === 'C') {
      this.d.warn?.('En el Modo C no está disponible el paso a paso.');
      return false;
    }
    this.session.clear();
    this.cur = frozenFile('__apunte__', opts.label ?? 'apunte.py', 0, code, null);
    this.session.set('__apunte__', this.cur);
    this.runCount++;
    this.lastRunOutput = '';
    if (prefs().limpiarConsola) this.clearConsole();
    this.flushConsole();
    if (this.out.childNodes.length) this.printRunSeparator(mode);
    if (opts.label) this.print(`# Apunte: ${opts.label}\n`, 'note');
    this.setReplBuffer([]);
    this.vars.replaceChildren();
    this.lastVars = null;
    this.prevStack = null;
    this.history = [];
    this.viewing = null;
    this.changes = new Map();
    this.clearCanvas();
    this.drewThisRun = false;
    this.lock(true);
    this.set('running');
    const inputs = opts.inputs && opts.inputs.length > 0 ? [...opts.inputs] : undefined;
    this.runInputs = [];
    this.runPreloaded = inputs ? [...inputs] : null;
    this.refreshing = false;
    this.pendingRefresh.clear();
    this.queuedCmd = null;
    this.watchValues = null;
    this.renderWatches();
    this.tempLine = null;
    this.sentConditions = '{}';
    if (opts.memory) {
      setPrefs({ vistaMemoria: true });
      this.showTab('vars');
    } else {
      this.showTab('terminal');
    }
    this.rt.start(code, mode, [], undefined, {
      ...(inputs ? { inputs } : {}),
      watches: [],
      conditions: {},
      continueFirst: false,
    });
    return true;
  }

  /**
   * M24: «ejecutar hasta el cursor»: corre hasta la sentencia que empieza en
   * `line` (del texto actual) y pausa ahí, o antes si hay un breakpoint. Sin
   * ejecución, empieza a depurar; en una pausa, continúa.
   */
  runTo(line: number): boolean {
    if (this.state === 'idle') {
      if (this.rt?.env === 'C') return false;
      this.start('debug', line);
      return this.state !== 'idle';
    }
    if (this.state !== 'paused') return false;
    const f = this.frozenLine(line);
    if (f === null) {
      this.d.warn?.('Esa línea no existía cuando empezó la ejecución: los cambios valen desde la próxima.');
      return false;
    }
    this.tempLine = this.cur.index * BP_FILE_STRIDE + f;
    this.command(Cmd.CONTINUE);
    return true;
  }

  /**
   * M94: `texto` pasa a ser la entrada precargada (el ejemplo de la
   * consigna), que queda activada y a la vista en la terminal.
   */
  usePreload(texto: string) {
    this.preload.value = texto.replace(/\r\n/g, '\n').replace(/\n$/, '');
    if (!this.usesPreload()) setPrefs({ entradaPrecargada: true });
    this.updatePreload();
    this.d.showPanel('terminal');
    this.print('(La entrada precargada es el ejemplo de la consigna: Ejecutar la usa en los input().)\n', 'note');
  }

  /** ¿`input()` lee de la entrada precargada? En el Modo C siempre. */
  private usesPreload(): boolean {
    return this.rt?.env === 'C' || this.preloadOn;
  }

  private updatePreload() {
    const forced = this.rt?.env === 'C';
    const on = this.usesPreload();
    this.preloadToggle.setAttribute('aria-pressed', String(on));
    // aria-disabled y no disabled: un botón deshabilitado no muestra su tooltip en todos los navegadores.
    if (forced) this.preloadToggle.setAttribute('aria-disabled', 'true');
    else this.preloadToggle.removeAttribute('aria-disabled');
    this.preloadToggle.title = forced ? modeCHint() : 'Escribir antes de ejecutar las líneas que va a leer input()';
    document.getElementById('preload-row')!.hidden = !on;
  }

  /** Cambios al texto (desde cualquiera de las dos vistas) durante una sesión. */
  noteChanges(changes: ChangeSet) {
    if (changes.empty) return;
    if (this.lastRunEdits) this.lastRunEdits = this.lastRunEdits.compose(changes);
    if (!this.edits) return;
    const first = this.edits.empty;
    this.edits = this.edits.compose(changes);
    if (first)
      this.print(
        '\n(Editaste el programa: lo que corre es la versión de cuando empezaste. Los cambios valen desde la próxima ejecución.)\n',
        'note',
      );
  }

  /**
   * Se agregó o quitó un breakpoint. En pausa no hace falta nada: viajan con
   * el próximo comando. Con el programa en marcha, en el Modo A le llegan
   * ya; en B y J, en la próxima pausa.
   */
  breakpointsChanged() {
    if (this.state === 'running' || this.state === 'input') this.rt?.updateBreakpoints(this.frozenBreakpoints());
    // M24: las condiciones van aparte. En pausa, ya; con el programa en marcha, desde la próxima pausa.
    if (this.state === 'paused' && JSON.stringify(this.frozenConditions()) !== this.sentConditions) this.refresh('conditions');
  }

  /** ¿El texto cambió desde que empezó la sesión? */
  get edited(): boolean {
    return !!this.edits && !this.edits.empty;
  }

  /** Traslada un rango del texto congelado al actual (null si se borró). */
  private toCurrent(r: { from: number; to: number }): { from: number; to: number } | null {
    if (!this.edits || this.edits.empty) return r;
    const from = this.edits.mapPos(r.from, 1);
    const to = this.edits.mapPos(r.to, -1);
    return from < to ? { from, to } : null;
  }

  command(cmd: (typeof Cmd)[keyof typeof Cmd]) {
    if (this.state !== 'paused') return;
    // M27: el programa sigue desde la pausa actual, aunque se estuviera mirando una anterior.
    this.leaveHistory();
    this.set('running');
    if (this.refreshing) {
      // El Worker está al día con una lista nueva: el comando sale con la pausa que responde.
      this.queuedCmd = cmd;
      return;
    }
    // Los breakpoints van con cada comando: los que se cambiaron durante la
    // pausa rigen desde ya.
    this.rt!.command(cmd, this.frozenBreakpoints());
  }

  /**
   * Líneas con breakpoint, numeradas en el texto que está corriendo. Si el
   * texto cambió, cada línea se traslada al texto congelado; una línea que
   * no existía al empezar (escrita durante la sesión) se descarta.
   */
  private frozenBreakpoints(): number[] {
    const out = new Set<number>();
    // M22: los de cada archivo de la sesión, como índice × BP_FILE_STRIDE + línea.
    for (const [rec, st] of this.sessionStates())
      for (const n of breakpointLines(st)) {
        const f = this.frozenLineIn(rec, st, n);
        if (f !== null) out.add(rec.index * BP_FILE_STRIDE + f);
      }
    if (this.tempLine !== null) out.add(this.tempLine);
    return [...out];
  }

  /** M24: las condiciones de los breakpoints, por línea del texto congelado (M22: con el índice del archivo). */
  private frozenConditions(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [rec, st] of this.sessionStates())
      for (const [n, c] of breakpointConditions(st)) {
        const f = this.frozenLineIn(rec, st, n);
        if (f !== null) out[rec.index * BP_FILE_STRIDE + f] = c;
      }
    return out;
  }

  /** M22: cada archivo de la sesión con el estado de su editor (el que se ve, o el guardado). */
  private *sessionStates(): Generator<[FrozenFile, EditorState]> {
    if (!this.session.size) {
      if (this.cur.index >= 0) yield [this.cur, this.d.view.state];
      return;
    }
    for (const rec of this.session.values()) {
      const st = rec === this.cur ? this.d.view.state : (this.d.stateOf?.(rec.key) ?? null);
      if (st) yield [rec, st];
    }
  }

  /** Una línea del texto actual en el texto congelado, o null si se escribió durante la sesión. */
  private frozenLine(n: number): number | null {
    return this.frozenLineIn(this.cur, this.d.view.state, n);
  }

  private frozenLineIn(rec: FrozenFile, st: EditorState, n: number): number | null {
    if (n > st.doc.lines) return null;
    if (!rec.edits || rec.edits.empty || !rec.doc) return n;
    const back = rec.edits.invert(rec.doc);
    const l = st.doc.line(n);
    const from = back.mapPos(l.from, -1);
    const to = back.mapPos(l.to, 1);
    return to > from ? rec.doc.lineAt(from).number : null;
  }

  stop() {
    if (this.casoWait) this.casosStopped = true;
    if (this.state === 'running' || this.state === 'paused' || this.state === 'input') this.rt!.stop();
  }

  private lock(on: boolean) {
    for (const rec of this.session.values()) {
      rec.edits = on ? ChangeSet.empty(rec.text.length) : null;
      if (on) rec.lastEdits = rec.edits;
      if (!on) rec.doc = null;
    }
    document.body.classList.toggle('session', on);
  }

  // ------------------------------------------------------------------ eventos

  private onEvent(e: Parameters<Parameters<Runtime['on']>[0]>[0]) {
    // M79: lo que no es salida no espera al cuadro siguiente: la salida de antes va primero.
    if (e.type !== 'stdout' && e.type !== 'stderr' && e.type !== 'traza' && e.type !== 'draw') this.flushConsole();
    switch (e.type) {
      case 'stdout':
        if (!this.replActive && !this.casoWait) this.lastRunOutput += e.text;
        this.queueOutput(e.text);
        break;
      case 'draw':
        this.draw(e.ops);
        break;
      case 'note':
        this.print(`(${e.text})\n`, 'note');
        break;
      case 'stderr':
        if (!this.replActive && !this.casoWait) this.lastRunOutput += e.text;
        this.queueOutput(e.text, 'err');
        break;
      case 'traza':
        this.queueOutput(e.text, 'traza');
        break;
      case 'input_request':
        if (this.replay?.length) {
          // M76: repetir: la respuesta de la última vez, sin esperar al alumno.
          this.answerInput(this.replay.shift()!);
          break;
        }
        this.replay = null;
        this.showTab('terminal');
        this.set('input');
        this.inputRow.hidden = false;
        this.inputField.focus();
        break;
      case 'paused':
        if (this.refreshing) {
          // M24, M25: la misma pausa, con las expresiones o las condiciones al día.
          this.refreshing = false;
          this.lastPause = e;
          // M27: es la misma pausa: reemplaza a la última del historial.
          if (this.history.length) this.history[this.history.length - 1] = e;
          if (this.viewing === null) {
            this.watchValues = e.watches ?? [];
            this.renderWatches();
          }
          const next = [...this.pendingRefresh][0];
          if (next) {
            this.pendingRefresh.delete(next);
            this.sendRefresh(next);
          } else if (this.queuedCmd !== null) {
            const cmd = this.queuedCmd;
            this.queuedCmd = null;
            this.rt!.command(cmd, this.frozenBreakpoints());
          } else this.set('paused');
          break;
        }
        this.lastPause = e;
        // M27: al historial, que se queda con las últimas MAX_HISTORY.
        this.history.push(e);
        if (this.history.length > MAX_HISTORY) this.history.shift();
        this.viewing = null;
        // M24: el breakpoint de «hasta el cursor» es de un solo uso: el próximo comando ya no lo lleva.
        this.tempLine = null;
        this.set('paused');
        this.showPosition(e.pos);
        if (e.conditionError)
          this.print(`\n(Breakpoint de la línea ${e.pos.line}${e.pos.file ? ` de ${e.pos.file}` : ''}: ${e.conditionError}. Se pausó para que la revises.)\n`, 'err');
        // Las condiciones cambiadas con el programa en marcha llegan ahora.
        if (JSON.stringify(this.frozenConditions()) !== this.sentConditions) this.refresh('conditions');
        this.subexprs = e.subexprs ?? [];
        // M81: lo que cambió desde la pausa anterior de esta sesión.
        this.changes = diffPause(this.prevStack, e.stack);
        this.prevStack = e.stack;
        this.showVars(e.stack, e.reason === 'return' ? e.returnValue : undefined, e.truncated, e.exception);
        this.watchValues = e.watches ?? [];
        this.renderWatches();
        this.showBlockValues(e.stack);
        if (e.exception) {
          const why = explain(e.exception.type);
          this.print(
            `\n(Pausa: ${e.exception.type} sin atrapar. Podés mirar las variables antes de que el programa termine.)\n` +
              (why ? `${why}\n` : ''),
            'explain',
          );
          this.markPause(e, false);
        }
        break;
      case 'watchdog_ask':
        this.askKeepWaiting(e.seconds, e.graceMs);
        break;
      case 'watchdog':
        this.closeAsk(null);
        if (this.casoWait) {
          this.casoWait.timedOut = true;
          break;
        }
        this.print(
          `\n(Se cortó la ejecución: estuvo ${e.seconds} s corriendo sin parar. Si no es a propósito, revisá que el bucle tenga una condición de salida; si el programa necesita más tiempo, subí el «Límite».)\n`,
          'err',
        );
        break;
      case 'worker_state':
        this.refreshWorkerDiag();
        break;
      case 'restarted':
        this.print(`(Se reinició el intérprete: ${e.reason}.)\n`, 'note');
        this.refreshWorkerDiag();
        break;
      case 'finished':
        this.closeAsk(null);
        if (this.casoWait) {
          const w = this.casoWait;
          this.casoWait = null;
          w.resolve({ e, timedOut: w.timedOut });
          break;
        }
        if (this.replActive) {
          this.replFinished(e);
          break;
        }
        this.subexprs = [];
        markSubexpr(this.d.view, null);
        this.inputRow.hidden = true;
        this.clearHighlight();
        this.lock(false);
        // M76: lo que leyeron los input() de esta ejecución, para repetirla.
        this.lastInputs = this.runPreloaded ? { lines: this.runPreloaded, preloaded: true } : { lines: this.runInputs, preloaded: false };
        this.replay = null;
        if (e.status === 'stopped') this.print('\n(Ejecución detenida.)\n', 'note');
        if (e.status === 'error' && e.error) this.showError(e.error);
        if (this.state !== 'unavailable') this.set('idle');
        if (this.rt) {
          const secs = (this.rt.elapsedMs / 1000).toFixed(1).replace('.', ',');
          this.d.info?.(`Terminó en ${secs} s`);
        }
        break;
      default:
        break;
    }
  }

  private stmtFor(p: PyPos): { stmt: Stmt | null; range: { from: number; to: number } } {
    const r = pyPosToRange(this.frozenText, this.starts, p);
    return { stmt: stmtAt(this.frozenModel, r.from), range: r };
  }

  /**
   * M84: lleva el cursor del texto a una línea del frame (la del texto con el
   * que empezó la sesión, trasladada a las ediciones) y selecciona su bloque.
   */
  private async goToFrameLine(line: number, file?: string) {
    if (!(await this.showKey(this.keyOf(file)))) return;
    const { stmt, range } = this.stmtFor({ line, endLine: line, col: null, endCol: null });
    const mark = this.toCurrent(range);
    if (mark) {
      this.d.view.dispatch({ selection: { anchor: mark.from }, scrollIntoView: true });
      this.d.view.focus();
    }
    const b = this.blockFor(stmt, mark);
    if (b) this.d.showSelected(b);
  }

  /**
   * M26: las variables de la sentencia pausada, en globos sobre sus bloques:
   * del frame de la pausa o, si no están ahí, globales.
   */
  private showBlockValues(stack: Frame[]) {
    const fmt = this.valueFmt;
    if (!fmt) return;
    this.blockValues ??= new BlockValues(this.d.ws, this.d.ws.getInjectionDiv().parentElement ?? this.d.ws.getInjectionDiv());
    const local = stack[0];
    const globals = stack.at(-1);
    this.blockValues.show(this.activeBlock, (name) => {
      const v = local?.vars.find(([n]) => n === name)?.[1] ?? globals?.vars.find(([n]) => n === name)?.[1];
      return v ? fmt(v) : null;
    });
  }

  /** M85: en una pausa, vuelve a mostrar la línea y el bloque donde está detenido el programa. */
  showCurrent(): boolean {
    if (this.state !== 'paused' || !this.lastPause) return false;
    // M27: si se estaba mirando una pausa anterior, se vuelve a la actual.
    if (this.viewing !== null) {
      this.viewing = null;
      this.renderShown();
      return true;
    }
    this.showPosition(this.lastPause.pos);
    return true;
  }

  /** La pausa que se muestra: una anterior (M27) o la actual. */
  private get shownPause(): PausedEvent | null {
    return this.viewing !== null ? (this.history[this.viewing] ?? null) : this.lastPause;
  }

  /** M27: muestra la pausa anterior a la que se ve (solo la vista: el programa no retrocede). */
  stepBack(): boolean {
    if (this.state !== 'paused') return false;
    const at = this.viewing ?? this.history.length - 1;
    if (at <= 0) return false;
    this.viewing = at - 1;
    this.renderShown();
    return true;
  }

  /** M27: la pausa siguiente del historial; desde la anteúltima, la actual. */
  stepForward(): boolean {
    if (this.state !== 'paused' || this.viewing === null) return false;
    this.viewing = this.viewing + 1 >= this.history.length - 1 ? null : this.viewing + 1;
    this.renderShown();
    return true;
  }

  /** Dibuja la pausa que se muestra: posición, variables (con lo que cambió desde la anterior), vigiladas y globos. */
  private renderShown() {
    const e = this.shownPause;
    if (!e) return;
    const i = this.viewing ?? this.history.length - 1;
    markError(this.d.view, null);
    this.showPosition(e.pos);
    this.subexprs = e.subexprs ?? [];
    this.changes = diffPause(this.history[i - 1]?.stack ?? null, e.stack);
    this.showVars(e.stack, e.reason === 'return' ? e.returnValue : undefined, e.truncated, e.exception);
    this.watchValues = e.watches ?? [];
    this.renderWatches();
    this.showBlockValues(e.stack);
    if (e.exception) this.markPause(e, false);
    this.updateHistory();
  }

  /** Sale del historial (el programa siguió o terminó). */
  private leaveHistory() {
    this.viewing = null;
  }

  /** El botón, el aviso y la marca de «mirando una pausa anterior». */
  private updateHistory() {
    const at = this.viewing ?? this.history.length - 1;
    this.backButton.disabled = this.state !== 'paused' || at <= 0;
    const past = this.state === 'paused' && this.viewing !== null;
    document.body.classList.toggle('history-view', past);
    this.historyNote.hidden = !past;
    if (!past) return;
    const total = this.history.length;
    document.getElementById('history-text')!.textContent =
      `Mirando la pausa ${at + 1} de ${total}, que ya pasó. El programa no retrocede: sigue detenido en la pausa ${total}, y Paso o Continuar siguen desde ahí.`;
    (document.getElementById('history-prev') as HTMLButtonElement).disabled = at <= 0;
  }

  /** La pausa en el archivo que se ve: la sentencia, los globos y la excepción (con `position`, también la sentencia). */
  private markPause(e: PausedEvent, position = true) {
    if (this.keyOf(e.pos.file) !== this.cur.key) return;
    if (position) {
      this.showPosition(e.pos);
      this.showBlockValues(e.stack);
    }
    if (e.exception) markError(this.d.view, this.toCurrent(pyPosToRange(this.frozenText, this.starts, e.pos)));
  }

  private showPosition(p: PyPos) {
    // M22: si es de otro archivo, se muestra ese; al terminar de cargar, `fileLoaded` vuelve a marcar.
    const key = this.keyOf(p.file);
    if (key !== this.cur.key) {
      this.clearHighlight();
      this.activeBlock = null;
      void this.showKey(key);
      return;
    }
    const { stmt, range } = this.stmtFor(p);
    this.unhighlightBlock();
    const mark = this.toCurrent(stmt?.range ? highlightRange(this.frozenText, stmt, range.from) : range);
    markActive(this.d.view, mark);
    const b = this.blockFor(stmt, mark);
    this.activeBlock = b;
    if (b) {
      this.highlightBlock(b);
      // Hasta el contorno propio del bloque: centerOnBlock mide también los bloques que le siguen, y
      // en una pila larga dejaba la sentencia pausada fuera de la vista. Con el panel oculto no hay vista.
      if (this.d.ws.getInjectionDiv().offsetWidth > 0) this.d.ws.scrollBoundsIntoView(b.getBoundingRectangleWithoutChildren());
    }
  }

  /**
   * Resalta la sentencia activa en el lienzo. En una sentencia compuesta
   * (bucle, if, def) solo la cabecera, con un estilo propio, no el contorno
   * completo (SPEC §4.2): si no, en cada iteración se resaltaría todo el cuerpo.
   */
  private highlightBlock(b: Blockly.BlockSvg) {
    const body = b.inputList.find((i) => i.connection?.type === Blockly.NEXT_STATEMENT);
    if (!body?.connection) {
      b.setHighlighted(true);
      this.highlighted = b;
      return;
    }
    const height = (body.connection as Blockly.RenderedConnection).getOffsetInBlock().y;
    const { width } = b.getHeightWidth();
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('class', 'hijitus-active-header');
    rect.setAttribute('x', '0');
    rect.setAttribute('y', '0');
    rect.setAttribute('width', String(Math.max(width, 40)));
    rect.setAttribute('height', String(Math.max(height, 16)));
    rect.setAttribute('rx', '6');
    b.getSvgRoot().appendChild(rect);
    this.headerMark = rect;
  }

  /**
   * Bloque de una sentencia del texto congelado. Si no se editó, conserva su
   * ID (§2.4); si no, se busca la sentencia que hoy está en esa posición
   * (`at`, ya trasladada al texto actual).
   */
  private blockFor(stmt: Stmt | null, at: { from: number } | null): Blockly.BlockSvg | null {
    const byId = stmt ? (this.d.ws.getBlockById(stmt.id) as Blockly.BlockSvg | null) : null;
    // Sin el ID (se editó, o M22: el archivo se volvió a mostrar), la sentencia que hoy está en esa posición.
    if (byId || !at) return byId;
    const now = stmtAt(this.d.model(), at.from);
    return now ? (this.d.ws.getBlockById(now.id) as Blockly.BlockSvg | null) : null;
  }

  private unhighlightBlock() {
    this.highlighted?.setHighlighted(false);
    this.highlighted = null;
    this.headerMark?.remove();
    this.headerMark = null;
  }

  private headerMark: SVGRectElement | null = null;

  private clearHighlight() {
    markActive(this.d.view, null);
    this.unhighlightBlock();
  }

  /**
   * La explicación en español: la de friendly-traceback si la hay (sugerencia
   * y causa, que hablan de este error); si no, la del catálogo corto (§4.8), y
   * si el tipo no está en el catálogo, la explicación general de friendly-traceback.
   */
  private printExplanation(err: ErrorInfo, before = '', linkify = false) {
    const a = err.amigable;
    const partes = a ? [a.sugerencia, a.causa].filter((x): x is string => !!x) : [];
    const why = partes.length ? partes.join('\n\n') : (explain(err.type) ?? a?.general ?? null);
    if (!why) return;
    if (linkify) this.printLinked(`${before}${why}\n`, 'explain', /\bl[ií]nea\s+(\d+)\b/gi, (m) => ({ line: Number(m[1]), file: err.pos?.file }));
    else this.print(`${before}${why}\n`, 'explain');
  }

  private async goToFrozenLine(lineNum: number, file?: string) {
    if (!(await this.showKey(this.keyOf(file)))) return;
    if (!this.starts.length || lineNum < 1 || lineNum > this.starts.length) return;
    const frozenFrom = this.starts[lineNum - 1]!;
    const pos = this.lastRunEdits && !this.lastRunEdits.empty ? this.lastRunEdits.mapPos(frozenFrom, 1) : frozenFrom;
    this.d.view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    this.d.view.focus();
    const stmt = stmtAt(this.frozenModel, frozenFrom);
    const b = this.blockFor(stmt, { from: pos });
    if (b) {
      this.d.showSelected(b);
      this.d.ws.centerOnBlock(b.id);
    }
  }

  /** Texto con enlaces: `target` dice a qué línea (y archivo, M22) lleva cada coincidencia, o null si a ninguna. */
  private printLinked(text: string, cls: string, pattern: RegExp, target: (m: RegExpMatchArray) => { line: number; file?: string | undefined } | null) {
    const span = document.createElement('span');
    span.className = cls;
    let last = 0;
    for (const m of text.matchAll(pattern)) {
      const t = target(m);
      if (!t) continue;
      const idx = m.index ?? 0;
      if (idx > last) span.append(document.createTextNode(text.slice(last, idx)));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'console-link';
      btn.textContent = m[0];
      btn.addEventListener('click', () => void this.goToFrozenLine(t.line, t.file));
      span.append(btn);
      last = idx + m[0].length;
    }
    if (last < text.length) span.append(document.createTextNode(text.slice(last)));
    this.appendConsoleNode(span, text);
  }

  private printTraceback(tb: string) {
    const full = tb.endsWith('\n') ? tb : tb + '\n';
    // Solo enlazar marcos de `<alumno>` y (M22) de los archivos del proyecto; <frozen>, stdlib, etc. quedan como texto plano.
    this.printLinked(full, 'err', /File "([^"\n]+)", line (\d+)/g, (m) => {
      const file = m[1] === '<alumno>' ? undefined : m[1];
      return this.keyOf(file) === null ? null : { line: Number(m[2]), file };
    });
  }

  /** M78: la pregunta abierta en la consola y su cuenta regresiva. */
  private ask: { el: HTMLElement; tick: ReturnType<typeof setInterval> } | null = null;

  /**
   * M78: se cumplió el límite. La consola pregunta si seguir esperando; el
   * programa sigue corriendo mientras tanto, y si nadie responde se corta.
   */
  private askKeepWaiting(seconds: number, graceMs: number) {
    this.closeAsk(null);
    const el = document.createElement('div');
    el.className = 'watchdog-ask';
    el.setAttribute('role', 'alert');
    const msg = document.createElement('span');
    const left = () => Math.max(0, Math.ceil((end - performance.now()) / 1000));
    const end = performance.now() + graceMs;
    const say = () => {
      msg.textContent = `El programa lleva ${seconds} s corriendo sin parar. ¿Seguís esperando? Se corta en ${left()} s. `;
    };
    say();
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'console-link watchdog-keep';
    keep.textContent = 'Seguir esperando';
    keep.addEventListener('click', () => {
      this.rt?.keepWaiting();
      this.closeAsk(`(Seguís esperando: el límite de esta ejecución pasa a ${seconds * 2} s.)`);
    });
    const cut = document.createElement('button');
    cut.type = 'button';
    cut.className = 'console-link watchdog-cut';
    cut.textContent = 'Cortar ahora';
    cut.addEventListener('click', () => this.stop());
    el.append(msg, keep, ' · ', cut);
    this.appendConsoleNode(el, '\n');
    this.scrollToEnd(true);
    this.d.showPanel('terminal');
    this.d.warn?.(`El programa lleva ${seconds} s corriendo: ¿seguís esperando?`);
    this.ask = { el, tick: setInterval(say, 500) };
  }

  /** M78: cierra la pregunta. Queda el texto `note`, o nada (se cortó o terminó). */
  private closeAsk(note: string | null) {
    if (!this.ask) return;
    clearInterval(this.ask.tick);
    if (note === null) this.ask.el.remove();
    else {
      this.ask.el.className = 'note';
      this.ask.el.removeAttribute('role');
      this.ask.el.textContent = note;
    }
    this.ask = null;
  }

  private printRunSeparator(mode: RunMode) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const label = `${mode === 'debug' ? 'Depuración' : 'Ejecución'} ${this.runCount} · ${hh}:${mm}`;
    const sep = document.createElement('div');
    sep.className = 'run-sep';
    sep.setAttribute('role', 'separator');
    sep.setAttribute('aria-label', label);
    sep.textContent = label;
    this.appendConsoleNode(sep, '');
    // Una ejecución nueva vuelve a seguir la salida.
    this.scrollToEnd(true);
  }

  private showError(err: ErrorInfo) {
    this.printExplanation(err, '\n', true);
    // El mensaje original de Python queda visible debajo (§4.8).
    this.printTraceback(err.traceback);
    if (!err.pos) return;
    const pos = err.pos;
    // M22: el error puede ser de otro archivo del proyecto: se muestra ese. Después de este
    // evento, cuando el Runner ya no está ocupado y se puede cambiar de archivo.
    void Promise.resolve()
      .then(() => this.showKey(this.keyOf(pos.file)))
      .then((ok) => {
        if (ok && (this.state === 'idle' || this.state === 'unavailable')) this.markErrorAt(pos);
      });
  }

  private markErrorAt(pos: PyPos) {
    const { stmt, range } = this.stmtFor(pos);
    // La subexpresión exacta que falló (PEP 657).
    const mark = this.toCurrent(range);
    markError(this.d.view, mark);
    const b = this.blockFor(stmt, mark);
    if (b) {
      // Sin Blockly.common.setSelected: en Blockly 13 enfoca el bloque.
      this.d.showSelected(b);
      this.d.ws.centerOnBlock(b.id);
    }
  }

  // ------------------------------------------------------------------ consola

  clearConsole() {
    this.pendingOut = [];
    this.pendingLines = 0;
    this.out.replaceChildren();
    this.chunk = null;
    this.chunkLines = 0;
    this.lines = 0;
    this.dropped = false;
    this.follow = true;
    this.updateFollow();
  }

  /** Agrega texto a la consola, enseguida (los avisos de la interfaz). Nunca se interpreta como HTML (§5). */
  print(text: string, cls?: string) {
    this.queueOutput(text, cls);
    this.flushConsole();
  }

  /**
   * M79: la salida del programa no toca el DOM enseguida: se junta y se escribe
   * una vez por cuadro (o antes, con cualquier otro evento o aviso), así una
   * salida larga no traba la página.
   */
  private queueOutput(text: string, cls?: string) {
    if (!text) return;
    const last = this.pendingOut.at(-1);
    if (last && last.cls === cls) last.text += text;
    else this.pendingOut.push({ text, ...(cls ? { cls } : {}) });
    this.pendingLines += countLines(text);
    // Lo que no va a entrar en la ventana se descarta antes de llegar al DOM.
    if (this.pendingLines > 2 * MAX_LINES) this.dropPending();
    this.scheduleFlush();
  }

  private pendingOut: { text: string; cls?: string }[] = [];
  private pendingLines = 0;
  private flushFrame = 0;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * M79: la consola está hecha de bloques de hasta `CHUNK_LINES` líneas, que
   * cortan siempre después de un salto de línea. Con `content-visibility:
   * auto`, el navegador no arma ni pinta los que no se ven: es la
   * virtualización, sin reescribir el desplazamiento. `chunk` es el abierto.
   */
  private chunk: HTMLElement | null = null;
  private chunkLines = 0;

  private scheduleFlush() {
    if (this.flushFrame) return;
    // El cuadro siguiente; con la pestaña oculta no hay cuadros, y el temporizador la reemplaza.
    this.flushFrame = requestAnimationFrame(() => this.flushConsole());
    this.flushTimer = setTimeout(() => this.flushConsole(), 250);
  }

  /** Deja en lo pendiente solo las últimas `MAX_LINES` líneas; lo que había en la consola se va. */
  private dropPending() {
    let keep = MAX_LINES;
    const out: { text: string; cls?: string }[] = [];
    for (let i = this.pendingOut.length - 1; i >= 0 && keep > 0; i--) {
      const p = this.pendingOut[i]!;
      const n = countLines(p.text);
      if (n <= keep) {
        out.unshift(p);
        keep -= n;
      } else {
        out.unshift({ ...p, text: lastLines(p.text, keep) });
        keep = 0;
      }
    }
    this.pendingOut = out;
    this.pendingLines = MAX_LINES - keep;
    this.out.replaceChildren();
    this.chunk = null;
    this.chunkLines = 0;
    this.lines = 0;
    this.noteDropped();
  }

  /** El bloque abierto, o uno nuevo. */
  private openChunk(): HTMLElement {
    if (!this.chunk) {
      this.chunk = document.createElement('div');
      this.chunk.className = 'console-chunk';
      this.chunkLines = 0;
      this.out.append(this.chunk);
    }
    return this.chunk;
  }

  /** Cierra el bloque abierto si se llenó y lo último termina en un salto de línea. */
  private maybeCloseChunk(endsWithNewline: boolean) {
    if (!this.chunk || this.chunkLines < CHUNK_LINES || !endsWithNewline) return;
    this.chunk.dataset.lines = String(this.chunkLines);
    // El lugar que ocupa mientras el navegador no lo arma, estimado por las líneas (medirlo
    // forzaría un layout por bloque). Con `auto`, una vez dibujado vale su altura real.
    this.chunk.style.containIntrinsicSize = `auto ${Math.ceil(this.chunkLines * LINE_PX)}px`;
    this.chunk.classList.add('closed');
    this.chunk = null;
  }

  /** Escribe en el DOM lo pendiente, partido en bloques, con un recorte y un desplazamiento por vez. */
  flushConsole() {
    cancelAnimationFrame(this.flushFrame);
    clearTimeout(this.flushTimer);
    this.flushFrame = 0;
    if (!this.pendingOut.length) return;
    const items = this.pendingOut;
    this.pendingOut = [];
    this.pendingLines = 0;
    for (const p of items) {
      let text = p.text;
      while (text) {
        // Hasta llenar el bloque abierto, cortando después de un salto de línea.
        // Si está lleno pero sin terminar en un salto, sigue hasta el próximo.
        const cut = nthNewline(text, Math.max(1, CHUNK_LINES - this.chunkLines));
        const piece = cut < 0 ? text : text.slice(0, cut + 1);
        text = cut < 0 ? '' : text.slice(cut + 1);
        const span = document.createElement('span');
        if (p.cls) span.className = p.cls;
        span.textContent = piece;
        this.openChunk().append(span);
        const n = countLines(piece);
        this.chunkLines += n;
        this.lines += n;
        this.maybeCloseChunk(piece.endsWith('\n'));
      }
    }
    this.trimConsole();
  }

  private appendConsoleNode(node: HTMLElement, text: string) {
    this.flushConsole();
    this.openChunk().append(node);
    const n = countLines(text);
    this.chunkLines += n;
    this.lines += n;
    this.maybeCloseChunk(text.endsWith('\n'));
    this.trimConsole();
  }

  private noteDropped() {
    if (this.dropped && this.out.querySelector(':scope > .dropped')) return;
    this.dropped = true;
    const note = document.createElement('span');
    note.className = 'note dropped';
    note.textContent = `(Se descartaron líneas viejas: la consola guarda las últimas ${MAX_LINES}.)\n`;
    this.out.prepend(note);
  }

  /** Quita los bloques viejos mientras sobren líneas (la ventana queda entre `MAX_LINES` y un bloque más). */
  private trimConsole() {
    for (;;) {
      let first = this.out.firstElementChild as HTMLElement | null;
      if (first?.classList.contains('dropped')) first = first.nextElementSibling as HTMLElement | null;
      if (!first || first === this.chunk || !first.classList.contains('closed')) break;
      const n = Number(first.dataset.lines ?? 0);
      if (this.lines - n < MAX_LINES) break;
      first.remove();
      this.lines -= n;
      this.noteDropped();
    }
    this.scrollToEnd();
  }

  // ------------------------------------------------------------------ seguir el final (M79)

  /** ¿La consola sigue la salida? Deja de hacerlo si el alumno sube, hasta que vuelve al final. */
  private follow = true;
  private readonly toEnd: HTMLButtonElement;

  /** Al final, si la consola sigue la salida (o si `force`: una ejecución nueva). */
  private scrollToEnd(force = false) {
    if (force) this.follow = true;
    if (this.follow) this.out.scrollTop = this.out.scrollHeight;
    this.updateFollow();
  }

  private updateFollow() {
    this.toEnd.hidden = this.follow;
  }

  // ------------------------------------------------------------------ inspector (§4.7)

  // ------------------------------------------------------------------ lienzo (§3.3)

  private readonly canvas: HTMLCanvasElement;
  /** Capa de los cursores de `turtle`, encima del dibujo. */
  private readonly turtleLayer: HTMLCanvasElement;
  private turtles = new Map<number, Extract<DrawOp, { op: 'tortuga' }>>();
  private turtlesDirty = false;
  private drewThisRun = false;
  private drawnOps: DrawOp[] = [];
  private lienzoBg = '#ffffff';

  private updateLienzoExportButtons() {
    const png = document.getElementById('lienzo-export-png') as HTMLButtonElement | null;
    const svg = document.getElementById('lienzo-export-svg') as HTMLButtonElement | null;
    const off = !this.drewThisRun;
    if (png) png.disabled = off;
    if (svg) svg.disabled = off;
  }

  exportLienzoSvg(): string {
    return drawOpsToSvg(this.drawnOps, this.canvas.width, this.canvas.height, this.lienzoBg);
  }

  exportLienzoPng(): Promise<Blob> {
    const bg = this.canvas.style.background || this.lienzoBg;
    return compositeCanvasPng(this.canvas, this.turtleLayer, bg);
  }

  showTab(t: Tab) {
    this.d.showPanel(t);
  }

  private clearCanvas() {
    const ctx = this.canvas.getContext('2d');
    ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.canvas.style.background = '';
    this.lienzoBg = '#ffffff';
    this.drawnOps = [];
    this.turtles.clear();
    this.drawTurtles();
    this.updateLienzoExportButtons();
  }

  /** Cursor de cada tortuga visible: la flecha clásica de turtle. */
  private drawTurtles() {
    this.turtlesDirty = false;
    const ctx = this.turtleLayer.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.turtleLayer.width, this.turtleLayer.height);
    for (const t of this.turtles.values()) {
      if (!t.visible) continue;
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate((t.angulo * Math.PI) / 180);
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-5, 6);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, -6);
      ctx.closePath();
      ctx.fillStyle = t.color;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Dibuja las operaciones del `lienzo` (ya validadas por el protocolo). */
  private draw(ops: DrawOp[]) {
    const empty = document.getElementById('lienzo-empty');
    if (empty) empty.hidden = true;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    if (!this.drewThisRun) {
      this.drewThisRun = true;
      this.showTab('lienzo');
      this.updateLienzoExportButtons();
    }
    this.drawnOps.push(...ops);
    for (const o of ops) {
      ctx.save();
      switch (o.op) {
        case 'limpiar':
          ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          break;
        case 'linea':
          ctx.strokeStyle = o.color;
          ctx.lineWidth = o.grosor;
          ctx.beginPath();
          ctx.moveTo(o.x1, o.y1);
          ctx.lineTo(o.x2, o.y2);
          ctx.stroke();
          break;
        case 'rect':
          if (o.relleno) {
            ctx.fillStyle = o.color;
            ctx.fillRect(o.x, o.y, o.ancho, o.alto);
          } else {
            ctx.strokeStyle = o.color;
            ctx.strokeRect(o.x, o.y, o.ancho, o.alto);
          }
          break;
        case 'circulo':
          ctx.beginPath();
          ctx.arc(o.x, o.y, o.radio, 0, 2 * Math.PI);
          if (o.relleno) {
            ctx.fillStyle = o.color;
            ctx.fill();
          } else {
            ctx.strokeStyle = o.color;
            ctx.stroke();
          }
          break;
        case 'texto':
          ctx.fillStyle = o.color;
          ctx.font = `${o.tamaño}px system-ui, sans-serif`;
          if (o.alinear) ctx.textAlign = o.alinear;
          ctx.fillText(o.texto, o.x, o.y);
          break;
        case 'poligono':
          ctx.beginPath();
          o.puntos.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath();
          if (o.relleno) {
            ctx.fillStyle = o.color;
            ctx.fill();
          } else {
            ctx.strokeStyle = o.color;
            ctx.lineWidth = o.grosor;
            ctx.stroke();
          }
          break;
        case 'fondo':
          this.canvas.style.background = o.color;
          this.lienzoBg = o.color;
          break;
        case 'tortuga':
          this.turtles.set(o.id, o);
          this.turtlesDirty = true;
          break;
      }
      ctx.restore();
    }
    if (this.turtlesDirty) this.drawTurtles();
  }

  private subexprs: Subexpr[] = [];

  /** Valores intermedios de la sentencia que está por ejecutarse (v2). */
  private renderSubexprs(fmt: (v: Value) => string) {
    if (!this.subexprs.length) return;
    const box = document.createElement('div');
    box.className = 'subexprs';
    const h = document.createElement('div');
    h.className = 'frame';
    h.textContent = 'Valores intermedios (antes de ejecutar)';
    box.append(h);
    for (const s of this.subexprs) {
      const r = document.createElement('div');
      r.className = `sub${s.error ? ' sub-error' : ''}${s.pending ? ' sub-pending' : ''}`;
      const value = s.error ? `✗ ${s.error}` : s.pending ? '(tiene una llamada: se calcula al ejecutar)' : s.value ? fmt(s.value) : '';
      r.textContent = `${s.text} → ${value}`;
      r.addEventListener('mouseenter', () => {
        // M22: son de la sentencia pausada, que puede ser de otro archivo.
        const shown = this.shownPause;
        if (!shown || this.keyOf(shown.pos.file) !== this.cur.key) return;
        markSubexpr(this.d.view, this.toCurrent(pyPosToRange(this.frozenText, this.starts, s.pos)));
      });
      r.addEventListener('mouseleave', () => markSubexpr(this.d.view, null));
      box.append(r);
    }
    this.vars.append(box);
  }

  private memoryView = false;
  /** El formato del inspector de la última pausa, con sus etiquetas `#n` (M83). */
  private valueFmt: ((v: Value) => string) | null = null;

  /**
   * M83: el valor de `name` en el frame más interno de la función `frame`
   * (`<módulo>` para las globales), con el formato del inspector. Sale de los
   * datos de la pausa, sin pedirle nada al Worker; fuera de una pausa, nada.
   */
  valueIn(frame: string, name: string): string | null {
    if (this.state !== 'paused' || !this.lastVars || !this.valueFmt) return null;
    // M22: el frame tiene que ser del archivo que se ve.
    const f = this.lastVars[0].find((x) => x.name === frame && this.keyOf(x.file) === this.cur.key);
    const v = f?.vars.find(([n]) => n === name)?.[1];
    return v ? this.valueFmt(v) : null;
  }

  /** La pila de la pausa anterior y lo que cambió desde ella (M81). */
  private prevStack: Frame[] | null = null;
  private changes = new Map<string, Map<string, Change>>();
  private lastVars: [Frame[], Value | undefined, boolean, { type: string; message: string } | undefined] | null = null;

  private showVars(stack: Frame[], ret: Value | undefined, truncated: boolean, exc?: { type: string; message: string }) {
    this.lastVars = [stack, ret, truncated, exc];
    const labels = new Map<number, string>();
    const label = (id: number) => {
      let l = labels.get(id);
      if (l === undefined) {
        l = `#${labels.size + 1}`;
        labels.set(id, l);
      }
      return l;
    };
    const fmt = (v: Value): string => {
      switch (v.t) {
        case 'str':
          return JSON.stringify(v.v) + (v.cut ? '…' : '');
        case 'list':
        case 'tuple':
        case 'set':
        case 'dict': {
          const [o, c] = v.t === 'list' ? ['[', ']'] : v.t === 'tuple' ? ['(', ')'] : ['{', '}'];
          const items = v.items.map((x) => (Array.isArray(x) ? `${fmt(x[0])}: ${fmt(x[1])}` : fmt(x as Value)));
          if (v.cut) items.push(`… +${v.cut}`);
          return `${o}${items.join(', ')}${c} ${label(v.id)}`;
        }
        case 'ref':
          return `→ ${label(v.id)} (el mismo objeto)`;
        default:
          return v.v;
      }
    };
    this.valueFmt = fmt;
    if (this.memoryView) {
      renderMemory(this.vars, stack, ret);
      this.renderSubexprs((v) => ('v' in v ? (v.t === 'str' ? JSON.stringify(v.v) : v.v) : v.t === 'ref' ? '(un objeto de la memoria)' : `${v.t}`));
      if (exc) {
        const r = document.createElement('div');
        r.className = 'exc';
        r.textContent = `${exc.type}: ${exc.message}`;
        this.vars.prepend(r);
      }
      return;
    }
    const rows: HTMLElement[] = [];
    if (exc) {
      const r = document.createElement('div');
      r.className = 'exc';
      r.textContent = `${exc.type}: ${exc.message}`;
      rows.push(r);
    }
    if (ret) {
      const r = document.createElement('div');
      r.className = 'ret';
      r.textContent = `devuelve ${fmt(ret)}`;
      rows.push(r);
    }
    stack.forEach((f, i) => {
      // M84: la cabecera lleva a la línea del frame (la llamada, en los de afuera).
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'frame frame-link';
      // M22: el archivo, si no es el que se ejecuta.
      const where = f.file ? `${f.file}, línea ${f.line}` : `línea ${f.line}`;
      h.textContent = f.name === '<módulo>' ? (f.file ? `Variables globales de ${f.file}` : 'Variables globales') : `En ${f.name}() · ${where}`;
      h.title = i === 0 ? `Ir a la ${where}, donde está detenido` : `Ir a la ${where}, la llamada a ${stack[i - 1]!.name}()`;
      h.addEventListener('click', () => void this.goToFrameLine(f.line, f.file));
      rows.push(h);
      const changed = this.changes.get(frameKey(stack, i));
      for (const [name, v] of f.vars) {
        const r = document.createElement('div');
        r.className = 'var';
        r.textContent = `${name} = ${fmt(v)}`;
        const c = changed?.get(name);
        if (c) {
          // La marca dice con palabras qué pasó: no depende solo del color.
          r.classList.add(c.kind === 'nueva' ? 'var-new' : 'var-changed');
          const badge = document.createElement('span');
          badge.className = 'var-badge';
          badge.textContent = c.kind;
          r.append(' ', badge);
          r.title = c.kind === 'nueva' ? 'Apareció en el último paso' : `Antes: ${c.antes}`;
        }
        rows.push(r);
      }
    });
    if (truncated) {
      const t = document.createElement('div');
      t.className = 'note';
      t.textContent = '(Se muestran valores recortados.)';
      rows.push(t);
    }
    this.vars.replaceChildren(...rows);
    this.renderSubexprs(fmt);
  }
}
