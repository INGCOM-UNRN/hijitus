/**
 * Set de bloques propio (SPEC §1.4). Las etiquetas muestran sintaxis Python
 * (§0); no se usa ningún bloque ni generador estándar de Blockly.
 *
 * Los bloques de forma variable guardan su forma en `extraState` (que además
 * transporta `meta`, ver `convert.ts`) y se reconstruyen con `rebuild()`,
 * conservando valores de campos y conexiones por nombre de input.
 */
import * as Blockly from 'blockly/core';
import { FieldMultilineInput, registerFieldMultilineInput } from '@blockly/field-multilineinput';
import { GREY, HSV_SATURATION, HSV_VALUE, HUE as PALETTE_HUE } from './palette.js';
import { FieldCode } from './fieldcode.js';
import { CALL_KWARGS, COMMON_METHODS } from '../sync/model.js';

const HUE = { ...PALETTE_HUE, opaque: GREY.opaque, comment: GREY.comment };

// biome-ignore lint/suspicious/noExplicitAny: el estado extra de Blockly (`saveExtraState`) es `any`.
type St = Record<string, any>;

/**
 * La forma de un bloque vive en `extraState`, que Blockly no reporta como
 * evento: quien sincroniza se registra acá para enterarse.
 */
let shapeListener: (b: Blockly.BlockSvg) => void = () => {};
export function onShapeChange(f: (b: Blockly.BlockSvg) => void) {
  shapeListener = f;
}
function shapeChanged(b: Blockly.BlockSvg) {
  shapeListener(b);
}

/**
 * Nombres visibles en la posición de un bloque de variable (SPEC §1.5) y
 * renombrado en su ámbito: los provee quien conoce el modelo.
 */
export interface NameServices {
  visible(b: Blockly.Block): string[];
  rename(b: Blockly.Block, from: string): void;
}
let names: NameServices = { visible: () => [], rename: () => {} };
export function setNameServices(n: NameServices) {
  names = n;
}

/** Breakpoints desde el menú contextual del bloque (§4.4): los provee quien conoce el texto. */
export interface BreakpointServices {
  has(b: Blockly.Block): boolean | null;
  toggle(b: Blockly.Block): void;
  /** M24: editar la condición del breakpoint del bloque (y ponerlo si no estaba). */
  condition(b: Blockly.Block): void;
}
let bps: BreakpointServices = { has: () => null, toggle: () => {}, condition: () => {} };
export function setBreakpointServices(s: BreakpointServices) {
  bps = s;
}

/** Opciones del menú de una sentencia que editan el texto (M65–M67): las provee quien conoce el texto. */
export interface MenuItem {
  text: string;
  enabled: boolean;
  callback: () => void;
}
let stmtMenu: (b: Blockly.Block) => MenuItem[] = () => [];
export function setStmtServices(menu: (b: Blockly.Block) => MenuItem[]) {
  stmtMenu = menu;
}

const OTHER_NAME = '\u0000otro';
const IDENT = /^[A-Za-z_\u00C0-\uFFFF][\w\u00C0-\uFFFF]*$/;

/** Desplegable de nombres visibles, con "otro nombre…" para crear uno nuevo. */
class NameField extends Blockly.FieldDropdown {
  private extra: string | null = null;
  constructor(value: string) {
    super(function (this: Blockly.FieldDropdown) {
      const f = this as NameField;
      const block = f.getSourceBlock();
      const opts = new Set(block ? names.visible(block) : []);
      const cur = f.getValue();
      if (cur && cur !== OTHER_NAME) opts.add(cur);
      if (f.extra) opts.add(f.extra);
      return [...[...opts].map((n) => [n, n] as [string, string]), ['otro nombre…', OTHER_NAME] as [string, string]];
    });
    this.extra = value;
    this.setValue(value);
    this.setValidator((v: string) => {
      if (v !== OTHER_NAME) return v;
      const n = window.prompt('Nombre de la variable:', '')?.trim();
      if (!n || !IDENT.test(n)) return null;
      this.extra = n;
      return n;
    });
  }
  /** Al cargar desde JSON el valor puede no estar entre los visibles todavía. */
  override doClassValidation_(v?: string): string | null {
    if (typeof v === 'string' && v !== OTHER_NAME && IDENT.test(v)) {
      this.extra = v;
      return v;
    }
    return super.doClassValidation_(v) as string | null;
  }
}

interface ShapedBlock extends Blockly.BlockSvg {
  st: St;
  rebuild(): void;
}

interface Spec {
  kind: 'stmt' | 'expr';
  colour: number | string;
  tooltip?: string | ((b: ShapedBlock) => string);
  /** Estado inicial (bloque recién sacado de la caja de herramientas). */
  init?: St;
  /** Agrega inputs y campos según `b.st`. */
  build(b: ShapedBlock): void;
  /** Opciones extra del menú contextual (agregar/quitar huecos). */
  menu?(b: ShapedBlock): { text: string; enabled: boolean; callback: () => void }[];
}

/**
 * Nombre de un método: el menú ofrece los comunes (`COMMON_METHODS`) y
 * acepta cualquier identificador, que se suma a las opciones (M04).
 */
class FieldMethod extends Blockly.FieldDropdown {
  constructor(value: string) {
    super(function (this: Blockly.FieldDropdown) {
      const cur = this.getValue();
      const opts: string[] = [...COMMON_METHODS];
      if (cur && !opts.includes(cur)) opts.unshift(cur);
      return opts.map((o) => [o, o] as [string, string]);
    });
    this.setValue(value);
  }
  override getOptions(): Blockly.MenuOption[] {
    // Sin caché: las opciones dependen del valor actual.
    return super.getOptions(false);
  }
  protected override doClassValidation_(v?: string): string | null {
    return typeof v === 'string' && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(v) ? v : null;
  }
}

const dd = (opts: readonly string[]) => new Blockly.FieldDropdown(opts.map((o) => [o, o] as [string, string]));
const txt = (v: string) => new Blockly.FieldTextInput(v);

/** Tooltip de un opaco: el motivo (M05), si lo trae, y qué hace el bloque. */
function opaqueTip(base: string, b: ShapedBlock): string {
  const why = b.st.why;
  return typeof why === 'string' ? `Sin bloque: ${why}.\n${base}` : base;
}

function define(type: string, spec: Spec) {
  Blockly.Blocks[type] = {
    init(this: ShapedBlock) {
      this.st = structuredClone(spec.init ?? {});
      if (spec.kind === 'expr') this.setOutput(true);
      else {
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      }
      this.setColour(spec.colour);
      this.setInputsInline(true);
      const tip = spec.tooltip;
      if (typeof tip === 'function') this.setTooltip(() => tip(this));
      else if (tip) this.setTooltip(tip);
      this.rebuild();
    },
    saveExtraState(this: ShapedBlock) {
      return Object.keys(this.st).length ? this.st : null;
    },
    loadExtraState(this: ShapedBlock, st: St) {
      this.st = st ?? {};
      this.rebuild();
    },
    rebuild(this: ShapedBlock) {
      const fields = new Map<string, unknown>();
      const conns = new Map<string, Blockly.Connection>();
      for (const input of [...this.inputList]) {
        for (const f of input.fieldRow) if (f.name) fields.set(f.name, f.getValue());
        const target = input.connection?.targetConnection;
        if (target) conns.set(input.name, target);
        this.removeInput(input.name, true);
      }
      spec.build(this);
      for (const [name, value] of fields) {
        const f = this.getField(name);
        if (f) f.setValue(value);
      }
      for (const [name, target] of conns) {
        const c = this.getInput(name)?.connection;
        if (c && !target.isConnected()) c.connect(target);
      }
    },
    customContextMenu(this: ShapedBlock, options: (Blockly.ContextMenuRegistry.ContextMenuOption | Blockly.ContextMenuRegistry.LegacyContextMenuOption)[]) {
      if (this.isInFlyout) return;
      if (spec.kind === 'stmt') {
        const has = bps.has(this);
        if (has !== null) {
          options.push({ text: has ? 'Quitar breakpoint' : 'Agregar breakpoint', enabled: true, callback: () => bps.toggle(this) });
          options.push({ text: 'Breakpoint con condición…', enabled: true, callback: () => bps.condition(this) });
        }
        options.push(...stmtMenu(this));
      }
      if (spec.menu) for (const o of spec.menu(this)) options.push(o);
    },
  };
}

/** Opciones ＋/− para un contador `key` del estado. */
function counter(b: ShapedBlock, key: string, what: string, min: number) {
  const n = (b.st[key] as number | undefined) ?? min;
  const set = (v: number) => {
    b.st[key] = v;
    b.rebuild();
    shapeChanged(b);
  };
  return [
    { text: `＋ ${what}`, enabled: true, callback: () => set(n + 1) },
    { text: `− ${what}`, enabled: n > min, callback: () => set(n - 1) },
  ];
}

function toggle(b: ShapedBlock, key: string, on: string, off: string) {
  return {
    text: b.st[key] ? off : on,
    enabled: true,
    callback: () => {
      b.st[key] = !b.st[key];
      b.rebuild();
      shapeChanged(b);
    },
  };
}

/** Lista de valores `PRE0, PRE1, …` separados por `sep`. */
function valueList(b: ShapedBlock, pre: string, n: number, sep = ', ') {
  for (let i = 0; i < n; i++) b.appendValueInput(`${pre}${i}`).appendField(i === 0 ? '' : sep);
}

export function defineBlocks() {
  registerFieldMultilineInput();
  // Colores con contraste AA para el texto blanco de los bloques (palette.ts).
  Blockly.utils.colour.setHsvSaturation(HSV_SATURATION);
  Blockly.utils.colour.setHsvValue(HSV_VALUE);

  // ------------------------------------------------------------ sentencias
  define('py_expr', {
    kind: 'stmt',
    colour: HUE.io,
    tooltip: 'Expresión usada como sentencia (por ejemplo, una llamada a función).',
    build: (b) => void b.appendValueInput('VALUE'),
  });

  define('py_assign', {
    kind: 'stmt',
    colour: HUE.vars,
    init: { n: 1 },
    tooltip: 'Asignación. Con varios destinos: a, b = b, a',
    build(b) {
      valueList(b, 'T', b.st.n ?? 1);
      b.appendValueInput('VALUE').appendField('=');
    },
    menu: (b) => counter(b, 'n', 'destino', 1),
  });

  define('py_aug_assign', {
    kind: 'stmt',
    colour: HUE.vars,
    tooltip: 'Asignación compuesta: x += 1, total *= 2',
    build(b) {
      b.appendValueInput('TARGET');
      b.appendValueInput('VALUE').appendField(dd(['+=', '-=', '*=', '/=', '//=', '%=', '**=']), 'OP');
    },
  });

  define('py_if', {
    kind: 'stmt',
    colour: HUE.control,
    init: { elifs: 0, else: false },
    tooltip: 'Condicional: if cond: … elif cond2: … else: …',
    build(b) {
      const k = 1 + (b.st.elifs ?? 0);
      for (let i = 0; i < k; i++) {
        b.appendValueInput(`IF${i}`).appendField(i === 0 ? 'if' : 'elif');
        b.appendDummyInput(`COLON${i}`).appendField(':');
        b.appendStatementInput(`DO${i}`);
      }
      if (b.st.else) {
        b.appendDummyInput('ELSE_LABEL').appendField('else:');
        b.appendStatementInput('ELSE');
      }
    },
    menu: (b) => [...counter(b, 'elifs', 'elif', 0), toggle(b, 'else', '＋ else', '− else')],
  });

  define('py_main', {
    kind: 'stmt',
    colour: HUE.fn,
    tooltip: 'Punto de entrada del programa: el cuerpo corre cuando el archivo se ejecuta, no cuando otro lo importa.',
    build(b) {
      b.appendDummyInput('HEAD').appendField('if __name__ == "__main__":');
      b.appendStatementInput('DO0');
    },
  });

  define('py_try', {
    kind: 'stmt',
    colour: HUE.control,
    init: { handlers: [{ type: true, name: false }], else: false, finally: false },
    tooltip: 'try/except: si el cuerpo lanza una excepción, se ejecuta el except que coincida.',
    build(b) {
      b.appendDummyInput('TRY').appendField('try:');
      b.appendStatementInput('DO');
      const hs = (b.st.handlers ?? []) as { type: boolean; name: boolean }[];
      hs.forEach((h, i) => {
        if (h.type) {
          b.appendValueInput(`T${i}`).appendField('except');
          const tail = b.appendDummyInput(`HD${i}`);
          if (h.name) tail.appendField('as').appendField(txt('e'), `N${i}`);
          tail.appendField(':');
        } else {
          b.appendDummyInput(`HD${i}`).appendField('except:');
        }
        b.appendStatementInput(`H${i}`);
      });
      if (b.st.else) {
        b.appendDummyInput('ELSE_LABEL').appendField('else:');
        b.appendStatementInput('ELSE');
      }
      if (b.st.finally) {
        b.appendDummyInput('FINALLY_LABEL').appendField('finally:');
        b.appendStatementInput('FINALLY');
      }
    },
    menu(b) {
      const hs = ((b.st.handlers ?? []) as { type: boolean; name: boolean }[]).map((h) => ({ ...h }));
      const set = (patch: Record<string, unknown>) => {
        Object.assign(b.st, patch);
        b.rebuild();
        shapeChanged(b);
      };
      const last = hs[hs.length - 1];
      return [
        { text: '＋ except', enabled: true, callback: () => set({ handlers: [...hs, { type: true, name: false }] }) },
        // Python exige al menos un except o un finally.
        { text: '− except', enabled: hs.length > (b.st.finally ? 0 : 1), callback: () => set({ handlers: hs.slice(0, -1) }) },
        {
          text: last?.name ? '− as nombre' : '＋ as nombre',
          enabled: !!last?.type,
          callback: () => set({ handlers: [...hs.slice(0, -1), { ...last!, name: !last!.name }] }),
        },
        toggle(b, 'else', '＋ else', '− else'),
        { text: b.st.finally ? '− finally' : '＋ finally', enabled: !b.st.finally || hs.length > 0, callback: () => set({ finally: !b.st.finally }) },
      ];
    },
  });

  define('py_while', {
    kind: 'stmt',
    colour: HUE.control,
    tooltip: 'Bucle: while cond: repite mientras sea True (while n > 0:)',
    build(b) {
      b.appendValueInput('COND').appendField('while');
      b.appendDummyInput().appendField(':');
      b.appendStatementInput('DO');
    },
  });

  define('py_for', {
    kind: 'stmt',
    colour: HUE.control,
    init: { n: 1 },
    tooltip: 'Bucle: for x in iterable: recorre elementos (for i in range(5):)',
    build(b) {
      const head = b.appendValueInput('ITER').appendField('for');
      const n = b.st.n ?? 1;
      for (let i = 0; i < n; i++) head.appendField(i === 0 ? '' : ',').appendField(txt(i === 0 ? 'x' : 'y'), `T${i}`);
      head.appendField('in');
      b.appendDummyInput().appendField(':');
      b.appendStatementInput('DO');
    },
    menu: (b) => counter(b, 'n', 'variable', 1),
  });

  define('py_def', {
    kind: 'stmt',
    colour: HUE.fn,
    init: { n: 0, doc: false, defaults: 0 },
    tooltip: 'Función: def nombre(p0, p1=0): …',
    build(b) {
      const n = b.st.n ?? 0;
      // Los últimos `defaults` parámetros tienen valor por defecto (v2): `p=valor`.
      const withDefault = (i: number) => i >= n - Math.min(b.st.defaults ?? 0, n);
      b.appendDummyInput('HEAD').appendField('def').appendField(txt('f'), 'NAME').appendField('(');
      for (let i = 0; i < n; i++) {
        const sep = i === 0 ? '' : ',';
        if (withDefault(i)) b.appendValueInput(`D${i}`).appendField(sep).appendField(txt(`p${i}`), `P${i}`).appendField('=');
        else b.appendDummyInput(`PR${i}`).appendField(sep).appendField(txt(`p${i}`), `P${i}`);
      }
      b.appendEndRowInput('CLOSE').appendField('):');
      if (b.st.doc) b.appendDummyInput('DOC_ROW').appendField(new FieldMultilineInput('"""Descripción."""'), 'DOC');
      b.appendStatementInput('DO');
    },
    menu: (b) => {
      const n = b.st.n ?? 0;
      const k = Math.min(b.st.defaults ?? 0, n);
      const setDefaults = (v: number) => {
        b.st.defaults = v;
        b.rebuild();
        shapeChanged(b);
      };
      return [
        ...counter(b, 'n', 'parámetro', 0),
        { text: '＋ valor por defecto', enabled: k < n, callback: () => setDefaults(k + 1) },
        { text: '− valor por defecto', enabled: k > 0, callback: () => setDefaults(k - 1) },
        toggle(b, 'doc', '＋ docstring', '− docstring'),
      ];
    },
  });

  define('py_class', {
    kind: 'stmt',
    colour: HUE.fn,
    init: { base: false, doc: false },
    tooltip: 'Clase: class Nombre: con sus métodos (def __init__(self): …). Con base: class Hija(Madre):',
    build(b) {
      const head = b.appendDummyInput('HEAD').appendField('class').appendField(txt('Clase'), 'NAME');
      if (b.st.base) head.appendField('(').appendField(txt('Base'), 'BASE').appendField(')');
      b.appendEndRowInput('CLOSE').appendField(':');
      if (b.st.doc) b.appendDummyInput('DOC_ROW').appendField(new FieldMultilineInput('"""Descripción."""'), 'DOC');
      b.appendStatementInput('DO');
    },
    menu: (b) => [toggle(b, 'base', '＋ clase base', '− clase base'), toggle(b, 'doc', '＋ docstring', '− docstring')],
  });

  define('py_return', {
    kind: 'stmt',
    colour: HUE.fn,
    init: { value: true },
    tooltip: 'return valor: devuelve el resultado de una función',
    build(b) {
      if (b.st.value) b.appendValueInput('VALUE').appendField('return');
      else b.appendDummyInput().appendField('return');
    },
    menu: (b) => [toggle(b, 'value', '＋ valor', '− valor')],
  });

  const controlTips = {
    break: 'break: sale del bucle actual',
    continue: 'continue: salta a la siguiente iteración del bucle',
    pass: 'pass: sentencia vacía (no hace nada)',
  } as const;
  for (const k of ['break', 'continue', 'pass'] as const) {
    define(`py_${k}`, { kind: 'stmt', colour: HUE.control, tooltip: controlTips[k], build: (b) => void b.appendDummyInput().appendField(k) });
  }

  define('py_import', {
    kind: 'stmt',
    colour: HUE.io,
    tooltip: 'import modulo: carga un módulo (import math)',
    build: (b) => void b.appendDummyInput().appendField('import').appendField(dd(['math', 'random', 'lienzo', 'turtle']), 'MODULE'),
  });

  define('py_comment', {
    kind: 'stmt',
    colour: HUE.comment,
    tooltip: '# comentario: nota que Python ignora al ejecutar',
    build: (b) => void b.appendDummyInput().appendField(txt('# comentario'), 'TEXT'),
  });

  define('py_opaque_stmt', {
    kind: 'stmt',
    colour: HUE.opaque,
    tooltip: (b) => opaqueTip('Código fuera del subconjunto de bloques: se conserva tal cual (editable como texto).', b),
    build: (b) => void b.appendDummyInput().appendField(new FieldCode('') as unknown as Blockly.Field, 'TEXT'),
  });

  // ------------------------------------------------------------ expresiones
  define('py_number', {
    kind: 'expr',
    colour: HUE.math,
    tooltip: 'Número entero o decimal (0, 42, 3.14)',
    build: (b) =>
      void b.appendDummyInput().appendField(
        txt('0'),
        'RAW',
      ),
  });
  define('py_string', {
    kind: 'expr',
    colour: HUE.text,
    tooltip: 'Cadena de texto ("hola", \'abc\')',
    build: (b) => void b.appendDummyInput().appendField(txt('""'), 'RAW'),
  });
  define('py_const', {
    kind: 'expr',
    colour: HUE.logic,
    tooltip: 'Constante lógica o nula: True, False, None',
    build: (b) => void b.appendDummyInput().appendField(dd(['True', 'False', 'None']), 'VALUE'),
  });
  define('py_name', {
    kind: 'expr',
    colour: HUE.vars,
    tooltip: 'Variable o nombre en su ámbito (x, total)',
    build: (b) => void b.appendDummyInput().appendField(new NameField('x') as unknown as Blockly.FieldDropdown, 'NAME'),
    menu: (b) => [
      {
        text: `Renombrar «${String(b.getFieldValue('NAME'))}» en su ámbito…`,
        enabled: !b.workspace.isReadOnly(),
        callback: () => names.rename(b, String(b.getFieldValue('NAME'))),
      },
    ],
  });

  define('py_binop', {
    kind: 'expr',
    colour: HUE.math,
    tooltip: 'Operación aritmética: a + b, a // b, a ** b',
    build(b) {
      b.appendValueInput('A');
      b.appendValueInput('B').appendField(dd(['+', '-', '*', '/', '//', '%', '**']), 'OP');
    },
  });
  define('py_unary', {
    kind: 'expr',
    colour: HUE.math,
    tooltip: 'Signo unario: -x, +x',
    build: (b) => void b.appendValueInput('X').appendField(dd(['-', '+']), 'OP'),
  });
  define('py_listcomp', {
    kind: 'expr',
    colour: HUE.data,
    init: { n: 1, cond: false },
    tooltip: 'Lista por comprensión: una lista con el valor de la izquierda para cada elemento (y, con if, solo los que cumplen la condición).',
    build(b) {
      b.appendValueInput('ELT').appendField('[');
      const head = b.appendValueInput('ITER').appendField('for');
      const n = b.st.n ?? 1;
      for (let i = 0; i < n; i++) head.appendField(i === 0 ? '' : ',').appendField(txt(i === 0 ? 'x' : 'y'), `T${i}`);
      head.appendField('in');
      if (b.st.cond) b.appendValueInput('COND').appendField('if');
      b.appendDummyInput('CLOSE').appendField(']');
    },
    menu: (b) => [...counter(b, 'n', 'variable', 1), toggle(b, 'cond', '＋ if', '− if')],
  });

  define('py_ifexp', {
    kind: 'expr',
    colour: HUE.logic,
    tooltip: 'Operador ternario: el valor de la izquierda si la condición es verdadera; si no, el de la derecha.',
    build(b) {
      b.appendValueInput('BODY');
      b.appendValueInput('TEST').appendField('if');
      b.appendValueInput('ORELSE').appendField('else');
    },
  });

  define('py_not', {
    kind: 'expr',
    colour: HUE.logic,
    tooltip: 'not x: negación lógica (True si x es falso)',
    build: (b) => void b.appendValueInput('X').appendField('not'),
  });

  define('py_boolop', {
    kind: 'expr',
    colour: HUE.logic,
    init: { n: 2 },
    tooltip: 'Operación lógica: a and b, a or b',
    build(b) {
      const n = b.st.n ?? 2;
      b.appendValueInput('V0');
      b.appendValueInput('V1').appendField(dd(['and', 'or']), 'OP');
      for (let i = 2; i < n; i++) b.appendValueInput(`V${i}`).appendField(new Blockly.FieldLabel('…'), undefined);
      // Los operadores siguientes repiten el del primer hueco.
      const sync = () => {
        const op = String(b.getFieldValue('OP') ?? 'and');
        for (let i = 2; i < n; i++) (b.getInput(`V${i}`)!.fieldRow[0] as Blockly.FieldLabel).setValue(op);
      };
      sync();
      b.getField('OP')!.setValidator((v: string) => {
        setTimeout(sync);
        return v;
      });
    },
    menu: (b) => counter(b, 'n', 'operando', 2),
  });

  define('py_compare', {
    kind: 'expr',
    colour: HUE.logic,
    init: { n: 1 },
    tooltip: 'Comparación: a == b, a < b, x in xs',
    build(b) {
      b.appendValueInput('L');
      const n = b.st.n ?? 1;
      for (let i = 0; i < n; i++)
        b.appendValueInput(`R${i}`).appendField(dd(['==', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'is', 'is not']), `OP${i}`);
    },
    menu: (b) => counter(b, 'n', 'comparación', 1),
  });

  define('py_call', {
    kind: 'expr',
    colour: HUE.io,
    init: { n: 1, kw: [] },
    tooltip: 'Llamada a función: f(a, b) o print(x, end=" ")',
    build(b) {
      const head = b.appendDummyInput('HEAD').appendField(txt('print'), 'CALLEE').appendField('(');
      void head;
      valueList(b, 'A', b.st.n ?? 0);
      for (const [i, k] of ((b.st.kw ?? []) as string[]).entries())
        b.appendValueInput(`KW_${k}`).appendField((b.st.n ?? 0) + i > 0 ? `, ${k}=` : `${k}=`);
      b.appendDummyInput('CLOSE').appendField(')');
    },
    menu(b) {
      const kw = (b.st.kw ?? []) as string[];
      const opts = counter(b, 'n', 'argumento', 0);
      // Los argumentos por nombre que tiene esta función (print: sep/end; lienzo: color…).
      for (const k of CALL_KWARGS.get(b.getFieldValue('CALLEE')) ?? []) {
        opts.push({
          text: kw.includes(k) ? `− ${k}=` : `＋ ${k}=`,
          enabled: true,
          callback: () => {
            b.st.kw = kw.includes(k) ? kw.filter((x) => x !== k) : [...kw, k];
            b.rebuild();
            shapeChanged(b);
          },
        });
      }
      return opts;
    },
  });

  define('py_method', {
    kind: 'expr',
    colour: HUE.data,
    init: { n: 1 },
    tooltip: 'Llamada a método: obj.metodo(a) (xs.append(1))',
    build(b) {
      b.appendValueInput('OBJ');
      b.appendDummyInput('M').appendField('.').appendField(new FieldMethod('append') as unknown as Blockly.Field, 'METHOD').appendField('(');
      valueList(b, 'A', b.st.n ?? 0);
      b.appendDummyInput('CLOSE').appendField(')');
    },
    menu: (b) => counter(b, 'n', 'argumento', 0),
  });

  define('py_attribute', {
    kind: 'expr',
    colour: HUE.math,
    tooltip: 'Atributo de módulo: modulo.nombre (math.pi)',
    build: (b) =>
      void b.appendDummyInput().appendField(dd(['math', 'random', 'lienzo', 'turtle']), 'MODULE').appendField('.').appendField(txt('pi'), 'ATTR'),
  });

  define('py_getattr', {
    kind: 'expr',
    colour: HUE.data,
    tooltip: 'Atributo de un objeto: obj.nombre (self.x, p.nombre)',
    build(b) {
      b.appendValueInput('OBJ');
      b.appendDummyInput('A').appendField('.').appendField(txt('x'), 'ATTR');
    },
  });

  define('py_subscript', {
    kind: 'expr',
    colour: HUE.data,
    tooltip: 'Acceso por índice o clave: xs[i], d["k"]',
    build(b) {
      b.appendValueInput('VALUE');
      b.appendValueInput('INDEX').appendField('[');
      b.appendDummyInput().appendField(']');
    },
  });
  define('py_slice', {
    kind: 'expr',
    colour: HUE.data,
    tooltip: 'Rebanada: xs[inicio:fin] (xs[1:4])',
    build(b) {
      b.appendValueInput('VALUE');
      b.appendValueInput('LO').appendField('[');
      b.appendValueInput('HI').appendField(':');
      b.appendDummyInput().appendField(']');
    },
  });

  for (const [type, open, close, tip] of [
    ['py_list', '[', ']', 'Lista mutable: [a, b, c]'],
    ['py_tuple', '', '', 'Tupla inmutable: a, b'],
  ] as const) {
    define(type, {
      kind: 'expr',
      colour: HUE.data,
      init: { n: 2 },
      tooltip: tip,
      build(b) {
        if (open) b.appendDummyInput('OPEN').appendField(open);
        valueList(b, 'I', b.st.n ?? 0);
        if (close) b.appendDummyInput('CLOSE').appendField(close);
      },
      menu: (b) => counter(b, 'n', 'elemento', type === 'py_tuple' ? 2 : 0),
    });
  }

  define('py_dict', {
    kind: 'expr',
    colour: HUE.data,
    init: { n: 1 },
    tooltip: 'Diccionario clave-valor: {"a": 1, "b": 2}',
    build(b) {
      b.appendDummyInput('OPEN').appendField('{');
      for (let i = 0; i < (b.st.n ?? 0); i++) {
        b.appendValueInput(`K${i}`).appendField(i === 0 ? '' : ',');
        b.appendValueInput(`V${i}`).appendField(':');
      }
      b.appendDummyInput('CLOSE').appendField('}');
    },
    menu: (b) => counter(b, 'n', 'par clave: valor', 0),
  });

  define('py_fstring', {
    kind: 'expr',
    colour: HUE.text,
    init: { parts: ['t', 'f'], prefix: 'f', quote: '"' },
    tooltip: 'f-string: texto con campos {expresión}, como {nombre}, {lista[i]} o {len(lista)}.',
    build(b) {
      const parts = (b.st.parts ?? []) as ('t' | 'f')[];
      const q = String(b.st.quote ?? '"');
      b.appendDummyInput('OPEN').appendField(`${b.st.prefix ?? 'f'}${q}`);
      parts.forEach((k, i) => {
        if (k === 't') b.appendDummyInput(`TX${i}`).appendField(txt(i === 0 ? 'Hola ' : ''), `T${i}`);
        else {
          b.appendValueInput(`F${i}`).appendField('{');
          b.appendDummyInput(`FC${i}`).appendField('}');
        }
      });
      b.appendDummyInput('CLOSE').appendField(q);
    },
    menu(b) {
      const parts = (b.st.parts ?? []) as ('t' | 'f')[];
      const set = (p: ('t' | 'f')[]) => {
        b.st.parts = p;
        b.rebuild();
        shapeChanged(b);
      };
      return [
        { text: '＋ texto', enabled: parts[parts.length - 1] !== 't', callback: () => set([...parts, 't']) },
        { text: '＋ campo {…}', enabled: true, callback: () => set([...parts, 'f']) },
        { text: '− última parte', enabled: parts.length > 0, callback: () => set(parts.slice(0, -1)) },
      ];
    },
  });

  define('py_opaque_expr', {
    kind: 'expr',
    colour: HUE.opaque,
    tooltip: (b) => opaqueTip('Expresión fuera del subconjunto de bloques: se conserva tal cual.', b),
    build: (b) => void b.appendDummyInput().appendField(new FieldCode('') as unknown as Blockly.Field, 'TEXT'),
  });
}

/** Una llamada `callee(…)` con `n` argumentos (los que se den, y huecos). */
const callBlock = (callee: string, n: number, args: Record<string, unknown> = {}) => ({
  type: 'py_call',
  extraState: { n, kw: [] },
  fields: { CALLEE: callee },
  inputs: args,
});

/**
 * Bloques preparados (M63): las formas más usadas, ya armadas, al principio
 * de su categoría. Cada una produce exactamente el texto de su comentario.
 */
export const PRESETS = {
  /** `for x in range(___):` */
  forRange: { kind: 'block', type: 'py_for', extraState: { n: 1 }, fields: { T0: 'x' }, inputs: { ITER: { block: callBlock('range', 1) } } },
  /** `print(___)` */
  print: { kind: 'block', type: 'py_expr', inputs: { VALUE: { block: callBlock('print', 1) } } },
  /** `x = int(input("Ingresá un número: "))` */
  inputInt: {
    kind: 'block',
    type: 'py_assign',
    extraState: { n: 1 },
    inputs: {
      T0: { block: { type: 'py_name', fields: { NAME: 'x' } } },
      VALUE: {
        block: callBlock('int', 1, {
          A0: { block: callBlock('input', 1, { A0: { block: { type: 'py_string', fields: { RAW: '"Ingresá un número: "' } } } }) },
        }),
      },
    },
  },
} as const;

/** Caja de herramientas: un bloque de cada tipo, en categorías. */
export const toolbox = {
  kind: 'categoryToolbox',
  contents: [
    // Los últimos bloques usados (M62): la arma src/app/paleta.ts.
    { kind: 'category', name: 'Recientes', colour: HUE.comment, custom: 'RECIENTES' },
    {
      kind: 'category',
      name: 'Control',
      colour: String(HUE.control),
      contents: [PRESETS.forRange, ...['py_if', 'py_while', 'py_for', 'py_try', 'py_break', 'py_continue', 'py_pass'].map((type) => ({ kind: 'block', type }))],
    },
    {
      kind: 'category',
      name: 'Variables',
      colour: String(HUE.vars),
      contents: [PRESETS.inputInt, ...['py_assign', 'py_aug_assign', 'py_name'].map((type) => ({ kind: 'block', type }))],
    },
    {
      kind: 'category',
      name: 'Valores',
      colour: String(HUE.math),
      contents: ['py_number', 'py_string', 'py_fstring', 'py_const', 'py_binop', 'py_unary', 'py_compare', 'py_boolop', 'py_not', 'py_ifexp', 'py_attribute'].map(
        (type) => ({ kind: 'block', type }),
      ),
    },
    {
      kind: 'category',
      name: 'Datos',
      colour: String(HUE.data),
      contents: [
        ...['py_list', 'py_listcomp', 'py_dict', 'py_subscript', 'py_slice', 'py_method', 'py_tuple'].map((type) => ({ kind: 'block', type })),
        // M23: `self.x`, con el objeto ya puesto.
        { kind: 'block', type: 'py_getattr', inputs: { OBJ: { block: { type: 'py_name', fields: { NAME: 'self' } } } } },
      ],
    },
    {
      kind: 'category',
      name: 'Funciones',
      colour: String(HUE.fn),
      contents: [
        PRESETS.print,
        { kind: 'block', type: 'py_expr', inputs: { VALUE: { block: { type: 'py_call' } } } },
        { kind: 'block', type: 'py_call' },
        { kind: 'block', type: 'py_def' },
        { kind: 'block', type: 'py_return' },
        // M23: una clase con su `__init__(self)`.
        {
          kind: 'block',
          type: 'py_class',
          inputs: {
            DO: {
              block: {
                type: 'py_def',
                extraState: { n: 1, doc: false, defaults: 0 },
                fields: { NAME: '__init__', P0: 'self' },
                inputs: { DO: { block: { type: 'py_pass' } } },
              },
            },
          },
        },
        // Punto de entrada, con la llamada a main() ya puesta.
        {
          kind: 'block',
          type: 'py_main',
          inputs: {
            DO0: { block: { type: 'py_expr', inputs: { VALUE: { block: { type: 'py_call', extraState: { n: 0, kw: [] }, fields: { CALLEE: 'main' } } } } } },
          },
        },
        { kind: 'block', type: 'py_import' },
      ],
    },
    {
      // Salida gráfica (§3.3, F3): un bloque por primitiva del módulo lienzo.
      kind: 'category',
      name: 'Lienzo',
      colour: String(HUE.io),
      contents: [
        { kind: 'block', type: 'py_import', fields: { MODULE: 'lienzo' } },
        ...(
          [
            ['lienzo.linea', 4],
            ['lienzo.rect', 4],
            ['lienzo.circulo', 3],
            ['lienzo.texto', 3],
            ['lienzo.limpiar', 0],
            ['lienzo.esperar', 1],
          ] as const
        ).map(([callee, n]) => ({
          kind: 'block',
          type: 'py_expr',
          inputs: { VALUE: { block: { type: 'py_call', extraState: { n, kw: [] }, fields: { CALLEE: callee } } } },
        })),
      ],
    },
    {
      // Tortuga (§3.3): subconjunto compatible con turtle sobre el lienzo.
      kind: 'category',
      name: 'Tortuga',
      colour: String(HUE.io),
      contents: [
        { kind: 'block', type: 'py_import', fields: { MODULE: 'turtle' } },
        ...(
          [
            ['turtle.forward', 1],
            ['turtle.backward', 1],
            ['turtle.left', 1],
            ['turtle.right', 1],
            ['turtle.penup', 0],
            ['turtle.pendown', 0],
            ['turtle.goto', 2],
            ['turtle.circle', 1],
            ['turtle.color', 1],
            ['turtle.pensize', 1],
            ['turtle.begin_fill', 0],
            ['turtle.end_fill', 0],
            ['turtle.speed', 1],
            ['turtle.write', 1],
            ['turtle.hideturtle', 0],
          ] as const
        ).map(([callee, n]) => ({
          kind: 'block',
          type: 'py_expr',
          inputs: { VALUE: { block: { type: 'py_call', extraState: { n, kw: [] }, fields: { CALLEE: callee } } } },
        })),
      ],
    },
    {
      kind: 'category',
      name: 'Otros',
      colour: HUE.comment,
      contents: ['py_comment', 'py_opaque_stmt', 'py_opaque_expr'].map((type) => ({ kind: 'block', type })),
    },
  ],
};
