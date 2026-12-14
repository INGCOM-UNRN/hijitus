/**
 * Estado de la sincronización entre el texto y los bloques (M18).
 *
 * Reemplaza las banderas sueltas de `main.ts` (`rendering`, `pendingReparse`,
 * `dirtyTops`, `blocksStale`, `blocksScheduled`) por estados explícitos.
 * No son una sola secuencia: mientras se espera el re-parseo de una edición
 * en los bloques, el alumno puede escribir en el texto o tocar otro bloque.
 * Por eso son varias máquinas chicas, cada una con sus transiciones válidas:
 *
 * - texto → bloques (`texto`): `al-dia` → `pendiente` (debounce, o la ventana
 *   de un error de sintaxis) → `sincronizando` → `al-dia` | `pendiente` |
 *   `error` (error persistente: bloques de solo lectura). Con más de
 *   `LIVE_SYNC_MAX_LINES` líneas, `grande`: se sincroniza a pedido.
 * - bloques → texto (`bloques`): `al-dia` → `programada` (microtarea) →
 *   `imprimiendo` → `al-dia`, o `arrastrando` mientras dura un arrastre.
 * - el re-parseo diferido de una edición en los bloques: a lo sumo uno, y
 *   quien lee el modelo lo completa antes (`completarReparseo`).
 * - `aplicando`: profundidad de los cambios que la sincronización hace en el
 *   lienzo; sus eventos no se re-sincronizan.
 * - las pilas sucias (`pilas`): cuáles hay que volver a leer del lienzo.
 *
 * Es puro (sin DOM ni Blockly) y se prueba en Node. Una transición inválida
 * es un bug: con `strict` (en desarrollo y en las pruebas) tira
 * `InvalidTransition`; sin él, avisa y la hace igual.
 */

export type TextoFase = 'al-dia' | 'pendiente' | 'sincronizando' | 'error' | 'grande';
export type BloquesFase = 'al-dia' | 'programada' | 'arrastrando' | 'imprimiendo';
/** Cómo terminó una sincronización texto → bloques. */
export type TextoResultado = 'al-dia' | 'espera' | 'error';

export class InvalidTransition extends Error {
  constructor(axis: string, event: string, from: string) {
    super(`Sincronización: «${event}» no es válida en ${axis} = ${from}`);
  }
}

/** Pilas del lienzo que hay que volver a leer (por ID de su primer bloque), o todas. */
export class PilasSucias {
  private sucias: Set<string> | 'todas' = 'todas';

  /** Crear, borrar o mover bloques, o un redibujo: se relee todo. */
  todas() {
    this.sucias = 'todas';
  }

  /** Un cambio dentro de la pila `top`; sin pila conocida, se relee todo. */
  marcar(top: string | null) {
    if (this.sucias === 'todas') return;
    if (top === null) this.sucias = 'todas';
    else this.sucias.add(top);
  }

  /** ¿Se puede usar lo leído antes de la pila `top`? */
  limpia(top: string): boolean {
    return this.sucias !== 'todas' && !this.sucias.has(top);
  }

  get todasSucias(): boolean {
    return this.sucias === 'todas';
  }

  /** Se acaba de leer el lienzo entero. */
  leidas() {
    this.sucias = new Set();
  }
}

const EDITABLE: readonly TextoFase[] = ['al-dia', 'pendiente', 'error', 'grande'];

export class SyncState {
  private _texto: TextoFase = 'al-dia';
  private _bloques: BloquesFase = 'al-dia';
  private reparse: (() => void) | null = null;
  private depth = 0;
  readonly pilas = new PilasSucias();

  constructor(
    private readonly strict = true,
    private readonly warn: (msg: string) => void = (m) => console.warn(m),
  ) {}

  get texto(): TextoFase {
    return this._texto;
  }

  get bloques(): BloquesFase {
    return this._bloques;
  }

  private check<S extends string>(axis: string, event: string, from: S, valid: readonly S[]) {
    if (valid.includes(from)) return;
    const e = new InvalidTransition(axis, event, from);
    if (this.strict) throw e;
    this.warn(e.message);
  }

  // ---------------------------------------------------------------- texto → bloques

  /** El alumno editó el texto. `grande`: el programa pasa el límite de la sincronización en vivo. */
  textoEditado(grande: boolean) {
    this.check('texto', 'editar', this._texto, EDITABLE);
    this._texto = grande ? 'grande' : 'pendiente';
  }

  /** Empieza una sincronización texto → bloques (el temporizador, el botón o un cambio de archivo). */
  textoEmpieza() {
    this.check('texto', 'empezar', this._texto, EDITABLE);
    this._texto = 'sincronizando';
  }

  /** Termina la sincronización: al día, a la espera (error reciente) o con un error persistente. */
  textoTermina(r: TextoResultado) {
    this.check('texto', 'terminar', this._texto, ['sincronizando']);
    this._texto = r === 'espera' ? 'pendiente' : r;
  }

  /** ¿Hay que sincronizar antes de leer el modelo? */
  get textoAtrasado(): boolean {
    return this._texto === 'pendiente' || this._texto === 'grande';
  }

  // ---------------------------------------------------------------- bloques → texto

  /**
   * Llegaron eventos del lienzo. Devuelve true si hay que programar la
   * sincronización (si ya está programada o se espera un arrastre, no).
   */
  bloquesCambiaron(): boolean {
    this.check('bloques', 'cambiar', this._bloques, ['al-dia', 'programada', 'arrastrando']);
    if (this._bloques !== 'al-dia') return false;
    this._bloques = 'programada';
    return true;
  }

  /** Empieza a imprimir el lienzo como texto (también a pedido, al renombrar). */
  bloquesEmpieza() {
    this.check('bloques', 'empezar', this._bloques, ['al-dia', 'programada', 'arrastrando']);
    this._bloques = 'imprimiendo';
  }

  /** Hay un arrastre en curso: se reintenta cuando termine. */
  bloquesArrastrando() {
    this.check('bloques', 'arrastrar', this._bloques, ['imprimiendo']);
    this._bloques = 'arrastrando';
  }

  bloquesTermina() {
    this.check('bloques', 'terminar', this._bloques, ['imprimiendo']);
    this._bloques = 'al-dia';
  }

  // ---------------------------------------------------------------- re-parseo diferido

  /** El texto ya cambió por una edición en los bloques; el re-parseo se hace después de pintar. */
  diferirReparseo(f: () => void) {
    this.check('reparseo', 'diferir', this.reparse ? 'pendiente' : 'ninguno', ['ninguno']);
    this.reparse = f;
  }

  get reparseoPendiente(): boolean {
    return this.reparse !== null;
  }

  /** Completa el re-parseo pendiente, si hay. Hay que llamarlo antes de leer el modelo. */
  completarReparseo() {
    const f = this.reparse;
    this.reparse = null;
    f?.();
  }

  // ---------------------------------------------------------------- cambios en el lienzo

  /** Corre `f`, que cambia el lienzo desde la sincronización: sus eventos no se re-sincronizan. */
  aplicar<T>(f: () => T): T {
    this.depth++;
    try {
      return f();
    } finally {
      this.depth--;
    }
  }

  get aplicando(): boolean {
    return this.depth > 0;
  }

  // ---------------------------------------------------------------- cambio de archivo

  /** Como al arrancar: el archivo nuevo se sincroniza desde cero. */
  reiniciar() {
    this.check('aplicando', 'reiniciar', this.depth > 0 ? 'sí' : 'no', ['no']);
    this._texto = 'al-dia';
    this._bloques = 'al-dia';
    this.reparse = null;
    this.pilas.todas();
  }
}
