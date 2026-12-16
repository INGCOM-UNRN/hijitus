/**
 * Modelo de bloques ⇄ JSON de serialización de Blockly.
 *
 * Es puro (no importa Blockly en tiempo de ejecución) para poder probarlo en
 * Node. Lo que Blockly no muestra (comentarios internos, líneas en blanco,
 * comentarios de `elif`/`else`) viaja en `extraState.meta`. El comentario
 * final de una sentencia se muestra como el ícono de comentario del bloque.
 */
import { genExpr, genStmtLines } from '../sync/generate.js';
import type { CmpOp, Expr, Handler, Kwarg, Module, Stmt, Target } from '../sync/model.js';
import { deriveDraftIds } from '../sync/model.js';

/** Subconjunto de `Blockly.serialization.blocks.State` que usamos. */
export interface BState {
  type: string;
  id?: string;
  x?: number;
  y?: number;
  // biome-ignore lint/suspicious/noExplicitAny: el mismo tipo que `Blockly.serialization.blocks.State`.
  extraState?: any;
  /** Motivos de deshabilitado (un bloque deshabilitado es un borrador, SPEC §2.5). */
  disabledReasons?: string[];
  enabled?: boolean;
  /** Metadatos del borrador, en el primer bloque del tramo. */
  data?: string;
  icons?: { comment?: { text: string; pinned?: boolean } };
  // biome-ignore lint/suspicious/noExplicitAny: el mismo tipo que `Blockly.serialization.blocks.State`.
  fields?: Record<string, any>;
  inputs?: Record<string, { block?: BState }>;
  next?: { block?: BState };
}

// ---------------------------------------------------------------- modelo → JSON

function exprState(e: Expr, id: string): BState | undefined {
  const sub = (x: Expr | null, k: string) => (x ? exprState(x, `${id}.${k}`) : undefined);
  const inputs = (pairs: [string, Expr | null][]) => {
    const out: Record<string, { block?: BState }> = {};
    for (const [k, v] of pairs) {
      const b = sub(v, k);
      if (b) out[k] = { block: b };
    }
    return out;
  };
  switch (e.kind) {
    case 'hole':
      return undefined;
    case 'number':
      return { type: 'py_number', id, fields: { RAW: e.raw } };
    case 'string':
      return { type: 'py_string', id, fields: { RAW: e.raw } };
    case 'const':
      return { type: 'py_const', id, fields: { VALUE: e.value } };
    case 'name':
      return { type: 'py_name', id, fields: { NAME: e.name } };
    case 'binop':
      return { type: 'py_binop', id, fields: { OP: e.op }, inputs: inputs([['A', e.left], ['B', e.right]]) };
    case 'unary':
      return { type: 'py_unary', id, fields: { OP: e.op }, inputs: inputs([['X', e.operand]]) };
    case 'not':
      return { type: 'py_not', id, inputs: inputs([['X', e.operand]]) };
    case 'boolop':
      return {
        type: 'py_boolop',
        id,
        extraState: { n: e.values.length },
        fields: { OP: e.op },
        inputs: inputs(e.values.map((v, i) => [`V${i}`, v])),
      };
    case 'compare':
      return {
        type: 'py_compare',
        id,
        extraState: { n: e.ops.length },
        fields: Object.fromEntries(e.ops.map((o, i) => [`OP${i}`, o])),
        inputs: inputs([['L', e.left], ...e.rest.map((r, i): [string, Expr] => [`R${i}`, r])]),
      };
    case 'call':
      return {
        type: 'py_call',
        id,
        extraState: { n: e.args.length, kw: e.kwargs.map((k) => k.name) },
        fields: { CALLEE: e.callee },
        inputs: inputs([
          ...e.args.map((a, i): [string, Expr] => [`A${i}`, a]),
          ...e.kwargs.map((k): [string, Expr] => [`KW_${k.name}`, k.value]),
        ]),
      };
    case 'method':
      return {
        type: 'py_method',
        id,
        extraState: { n: e.args.length },
        fields: { METHOD: e.method },
        inputs: inputs([['OBJ', e.object], ...e.args.map((a, i): [string, Expr] => [`A${i}`, a])]),
      };
    case 'attribute':
      return { type: 'py_attribute', id, fields: { MODULE: e.module, ATTR: e.attr } };
    case 'getattr':
      return { type: 'py_getattr', id, fields: { ATTR: e.attr }, inputs: inputs([['OBJ', e.object]]) };
    case 'subscript':
      return { type: 'py_subscript', id, inputs: inputs([['VALUE', e.value], ['INDEX', e.index]]) };
    case 'slice':
      return {
        type: 'py_slice',
        id,
        inputs: inputs([['VALUE', e.value], ['LO', e.lower], ['HI', e.upper]]),
      };
    case 'list':
    case 'tuple':
      return {
        type: e.kind === 'list' ? 'py_list' : 'py_tuple',
        id,
        extraState: { n: e.items.length },
        inputs: inputs(e.items.map((x, i) => [`I${i}`, x])),
      };
    case 'dict':
      return {
        type: 'py_dict',
        id,
        extraState: { n: e.entries.length },
        inputs: inputs(e.entries.flatMap((x, i): [string, Expr][] => [[`K${i}`, x.key], [`V${i}`, x.value]])),
      };
    case 'ifexp':
      return { type: 'py_ifexp', id, inputs: inputs([['BODY', e.body], ['TEST', e.test], ['ORELSE', e.orelse]]) };
    case 'fstring': {
      const fields: Record<string, string> = {};
      const ins: [string, Expr | null][] = [];
      e.parts.forEach((p, i) => {
        if ('text' in p) fields[`T${i}`] = p.text;
        else ins.push([`F${i}`, p.field]);
      });
      return {
        type: 'py_fstring',
        id,
        extraState: { parts: e.parts.map((p) => ('text' in p ? 't' : 'f')), prefix: e.prefix, quote: e.quote },
        fields,
        inputs: inputs(ins),
      };
    }
    case 'listcomp':
      return {
        type: 'py_listcomp',
        id,
        extraState: { n: e.targets.length, cond: e.cond !== null },
        fields: Object.fromEntries(e.targets.map((t, i) => [`T${i}`, t])),
        inputs: inputs([['ELT', e.elt], ['ITER', e.iter], ['COND', e.cond]]),
      };
    case 'opaque':
      return { type: 'py_opaque_expr', id, fields: { TEXT: e.text }, ...(e.why ? { extraState: { why: e.why } } : {}) };
    default: {
      // Exhaustividad: un tipo de expresión nuevo tiene que tener su bloque.
      const never: never = e;
      throw new Error(`Expresión sin bloque: ${JSON.stringify(never)}`);
    }
  }
}

function targetExpr(t: Target): Expr {
  if (t.kind === 'name') return t.name === '___' ? { kind: 'hole' } : t;
  return t;
}

export const MANUALLY_DISABLED = 'MANUALLY_DISABLED';

interface DraftData {
  /** Líneas originales del texto. */
  lines: string[];
  /** Forma canónica de esas líneas: si el bloque no cambió, se reemiten las originales. */
  canon: string;
}

function draftCanon(stmts: Stmt[]): string[] {
  // Una "línea" generada puede tener saltos adentro (un string multilínea):
  // cada línea física lleva su propio prefijo de borrador (§2.5).
  return stmts.flatMap((s) => genStmtLines(s, '', { noLeadingBlank: true })).flatMap((l) => l.split('\n'));
}

/**
 * Sentencias de un borrador, con IDs derivados del suyo (el primer bloque
 * lleva el ID del borrador). Un borrador vacío es un bloque opaco.
 */
export function expandDraft(d: Stmt & { kind: 'draft' }): Stmt[] {
  const body: Stmt[] = d.body.length
    ? structuredClone(d.body)
    : [{ kind: 'opaque', id: '', lines: d.lines, verbatim: d.lines.map(() => false) }];
  deriveDraftIds(d, body);
  // Las líneas en blanco antes del borrador viajan en su primer bloque.
  if (d.blankBefore) body[0]!.blankBefore = d.blankBefore;
  else delete body[0]!.blankBefore;
  return body;
}

/** Bloques de una cadena; los borradores se expanden en bloques deshabilitados. */
function chainStates(body: Stmt[]): BState[] {
  const out: BState[] = [];
  for (const s of body) {
    if (s.kind !== 'draft') {
      out.push(stmtState(s));
      continue;
    }
    const stmts = expandDraft(s);
    stmts.forEach((x, i) => {
      const st = stmtState(x);
      st.disabledReasons = [MANUALLY_DISABLED];
      if (i === 0) st.data = JSON.stringify({ lines: s.lines, canon: draftCanon(stmts).join('\n') } satisfies DraftData);
      out.push(st);
    });
  }
  return out;
}

function chain(body: Stmt[]): { block?: BState } | undefined {
  let next: { block?: BState } | undefined;
  const states = chainStates(body);
  for (let i = states.length - 1; i >= 0; i--) {
    const b = states[i]!;
    if (next) b.next = next;
    next = { block: b };
  }
  return next;
}

/** Bloque de valor suelto de un borrador de valor. */
export function valueDraftState(d: Stmt & { kind: 'draft' }): BState {
  const st = exprState(d.value!, d.id) ?? { type: 'py_opaque_expr', id: d.id, fields: { TEXT: '___' } };
  st.disabledReasons = [MANUALLY_DISABLED];
  st.data = JSON.stringify({ lines: d.lines, canon: genExpr(d.value!) } satisfies DraftData);
  if (d.blankBefore) st.extraState = { ...(st.extraState ?? {}), meta: { blankBefore: d.blankBefore } };
  return st;
}

/** Bloque de valor suelto → borrador de valor. */
export function stateValueDraft(b: BState): Stmt {
  const value = stateExpr(b);
  const canon = genExpr(value);
  const data = parseData(b);
  const lines = data && data.canon === canon ? data.lines : canon.split('\n');
  const d: Stmt = { kind: 'draft', id: b.id ?? '', lines, body: [], value };
  const blank = (b.extraState?.meta?.blankBefore as number | undefined) ?? 0;
  if (blank) d.blankBefore = blank;
  return d;
}

function parseData(b: BState): DraftData | null {
  if (!b.data) return null;
  try {
    const d = JSON.parse(b.data) as DraftData;
    return Array.isArray(d.lines) && typeof d.canon === 'string' ? d : null;
  } catch {
    return null;
  }
}

function isDisabled(b: BState): boolean {
  return (b.disabledReasons?.length ?? 0) > 0 || b.enabled === false;
}

/** `__name__ == "__main__"`, como lo emite un bloque `py_main` nuevo. */
const MAIN_TEST: Expr = { kind: 'compare', left: { kind: 'name', name: '__name__' }, ops: ['=='], rest: [{ kind: 'string', raw: '"__main__"' }] };

function isMainString(e: Expr): boolean {
  return e.kind === 'string' && (e.raw === '"__main__"' || e.raw === "'__main__'");
}

/**
 * `if __name__ == "__main__":` sin elif ni else (en cualquier orden y con
 * cualquiera de las dos comillas): se dibuja como el bloque `py_main`.
 */
export function isMainGuard(s: Stmt): boolean {
  if (s.kind !== 'if' || s.clauses.length !== 1 || s.orelse !== null) return false;
  const t = s.clauses[0]!.test;
  if (t.kind !== 'compare' || t.ops.length !== 1 || t.ops[0] !== '==') return false;
  const [a, b] = [t.left, t.rest[0]!];
  const isName = (e: Expr) => e.kind === 'name' && e.name === '__name__';
  return (isName(a) && isMainString(b)) || (isMainString(a) && isName(b));
}

export function stmtState(s: Stmt): BState {
  const meta: Record<string, unknown> = {};
  if (s.inner) meta.inner = s.inner;
  if (s.blankBefore) meta.blankBefore = s.blankBefore;
  const st: BState = { type: '', id: s.id };
  const inputs: Record<string, { block?: BState }> = {};
  // biome-ignore lint/suspicious/noExplicitAny: el mismo tipo que `Blockly.serialization.blocks.State`.
  const fields: Record<string, any> = {};
  let extra: Record<string, unknown> = {};
  const put = (k: string, e: Expr | null) => {
    const b = e ? exprState(e, `${s.id}~${k}`) : undefined;
    if (b) inputs[k] = { block: b };
  };
  const body = (k: string, b: Stmt[]) => {
    const c = chain(b);
    if (c) inputs[k] = c;
  };
  switch (s.kind) {
    case 'expr':
      st.type = 'py_expr';
      put('VALUE', s.value);
      break;
    case 'assign':
      st.type = 'py_assign';
      extra = { n: s.targets.length };
      s.targets.forEach((t, i) => put(`T${i}`, targetExpr(t)));
      put('VALUE', s.value);
      break;
    case 'aug_assign':
      st.type = 'py_aug_assign';
      fields.OP = s.op;
      put('TARGET', targetExpr(s.target));
      put('VALUE', s.value);
      break;
    case 'if':
      if (isMainGuard(s)) {
        // Punto de entrada (§1.1): el modelo sigue siendo un `if`; la
        // comparación viaja en meta para reemitirla igual (comillas, orden).
        st.type = 'py_main';
        meta.test = s.clauses[0]!.test;
        body('DO0', s.clauses[0]!.body);
        break;
      }
      st.type = 'py_if';
      extra = { elifs: s.clauses.length - 1, else: s.orelse !== null };
      s.clauses.forEach((c, i) => {
        put(`IF${i}`, c.test);
        body(`DO${i}`, c.body);
      });
      if (s.orelse) body('ELSE', s.orelse);
      {
        const hc = s.clauses.map((c) => c.headerComment ?? null);
        if (hc.some((x) => x !== null)) meta.headerComments = hc;
        if (s.elseComment !== undefined) meta.elseComment = s.elseComment;
      }
      break;
    case 'while':
      st.type = 'py_while';
      put('COND', s.test);
      body('DO', s.body);
      break;
    case 'try':
      st.type = 'py_try';
      extra = {
        handlers: s.handlers.map((h) => ({ type: h.type !== null, name: h.name !== null })),
        else: s.orelse !== null,
        finally: s.finalbody !== null,
      };
      body('DO', s.body);
      s.handlers.forEach((h, i) => {
        if (h.type) put(`T${i}`, h.type);
        if (h.name !== null) fields[`N${i}`] = h.name;
        body(`H${i}`, h.body);
      });
      if (s.orelse) body('ELSE', s.orelse);
      if (s.finalbody) body('FINALLY', s.finalbody);
      {
        const hc = s.handlers.map((h) => h.headerComment ?? null);
        if (hc.some((c) => c !== null)) meta.headerComments = hc;
        if (s.elseComment !== undefined) meta.elseComment = s.elseComment;
        if (s.finallyComment !== undefined) meta.finallyComment = s.finallyComment;
      }
      break;
    case 'for':
      st.type = 'py_for';
      extra = { n: s.targets.length };
      s.targets.forEach((t, i) => (fields[`T${i}`] = t));
      put('ITER', s.iter);
      body('DO', s.body);
      break;
    case 'def':
      st.type = 'py_def';
      extra = { n: s.params.length, doc: s.doc !== null, defaults: s.defaults.filter((d) => d !== null).length };
      fields.NAME = s.name;
      s.params.forEach((p, i) => (fields[`P${i}`] = p));
      s.defaults.forEach((d, i) => d && put(`D${i}`, d));
      if (s.doc !== null) fields.DOC = s.doc;
      body('DO', s.body);
      break;
    case 'class':
      st.type = 'py_class';
      extra = { base: s.base !== null, doc: s.doc !== null };
      fields.NAME = s.name;
      if (s.base !== null) fields.BASE = s.base;
      if (s.doc !== null) fields.DOC = s.doc;
      body('DO', s.body);
      break;
    case 'return':
      st.type = 'py_return';
      extra = { value: s.value !== null };
      put('VALUE', s.value);
      break;
    case 'break':
    case 'continue':
    case 'pass':
      st.type = `py_${s.kind}`;
      break;
    case 'import':
      st.type = 'py_import';
      fields.MODULE = s.module;
      break;
    case 'comment':
      st.type = 'py_comment';
      fields.TEXT = s.text;
      break;
    case 'opaque':
      st.type = 'py_opaque_stmt';
      fields.TEXT = s.lines.join('\n');
      extra = { verbatim: s.verbatim, ...(s.why ? { why: s.why } : {}) };
      break;
  }
  if (!st.type) throw new Error(`Sentencia sin bloque: ${s.kind}`);
  if (Object.keys(meta).length) extra.meta = meta;
  if (Object.keys(extra).length) st.extraState = extra;
  if (Object.keys(fields).length) st.fields = fields;
  if (Object.keys(inputs).length) st.inputs = inputs;
  if (s.trailing !== undefined) st.icons = { comment: { text: s.trailing, pinned: false } };
  return st;
}

/** Cuerpos de una sentencia compuesta, con el nombre de su input de Blockly. */
export function bodyInputs(s: Stmt): [string, Stmt[]][] {
  switch (s.kind) {
    case 'if':
      return [...s.clauses.map((c, i): [string, Stmt[]] => [`DO${i}`, c.body]), ...(s.orelse ? [['ELSE', s.orelse] as [string, Stmt[]]] : [])];
    case 'try':
      return [
        ['DO', s.body],
        ...s.handlers.map((h, i): [string, Stmt[]] => [`H${i}`, h.body]),
        ...(s.orelse ? [['ELSE', s.orelse] as [string, Stmt[]]] : []),
        ...(s.finalbody ? [['FINALLY', s.finalbody] as [string, Stmt[]]] : []),
      ];
    case 'while':
    case 'for':
    case 'def':
    case 'class':
      return [['DO', s.body]];
    default:
      return [];
  }
}

export type RunKind = 'def' | 'code' | 'value';

/**
 * Tramos del módulo: un `def` por pila, el código de módulo agrupado y cada
 * borrador de valor como bloque suelto (SPEC §2.5, §2.6).
 */
export function moduleRuns(m: Module): { kind: RunKind; stmts: Stmt[] }[] {
  const out: { kind: RunKind; stmts: Stmt[] }[] = [];
  let run: Stmt[] = [];
  const flush = () => {
    if (run.length) out.push({ kind: 'code', stmts: run });
    run = [];
  };
  for (const s of m.body) {
    if (s.kind === 'def' || s.kind === 'class') {
      flush();
      out.push({ kind: 'def', stmts: [s] });
    } else if (s.kind === 'draft' && s.value) {
      flush();
      out.push({ kind: 'value', stmts: [s] });
    } else run.push(s);
  }
  flush();
  return out;
}

/** Una pila por `def` y una por cada tramo de código de módulo (SPEC §2.6). */
export function moduleStacks(m: Module): { kind: RunKind; first: Stmt; state: BState }[] {
  return moduleRuns(m).map((r) => {
    const first = r.stmts[0]!;
    const state = r.kind === 'value' && first.kind === 'draft' ? valueDraftState(first) : chain(r.stmts)!.block!;
    return { kind: r.kind, first, state };
  });
}

/** Pila suelta del workspace → sentencias (un bloque de valor suelto es un borrador). */
export function stackBody(b: BState): Stmt[] {
  return b.type === 'py_expr' || !isExprType(b.type) ? stateBody(b) : [stateValueDraft(b)];
}

const EXPR_TYPES = new Set([
  'py_number',
  'py_string',
  'py_const',
  'py_name',
  'py_binop',
  'py_unary',
  'py_not',
  'py_boolop',
  'py_compare',
  'py_call',
  'py_method',
  'py_attribute',
  'py_subscript',
  'py_slice',
  'py_list',
  'py_tuple',
  'py_dict',
  'py_fstring',
  'py_ifexp',
  'py_listcomp',
  'py_opaque_expr',
]);
export function isExprType(type: string): boolean {
  return EXPR_TYPES.has(type);
}

// ---------------------------------------------------------------- JSON → modelo

const HOLE: Expr = { kind: 'hole' };

function inp(b: BState, k: string): BState | undefined {
  return b.inputs?.[k]?.block;
}

export function stateExpr(b: BState | undefined): Expr {
  if (!b) return HOLE;
  const f = b.fields ?? {};
  const n = (b.extraState?.n as number | undefined) ?? 0;
  const at = (k: string) => stateExpr(inp(b, k));
  const range = (pre: string) => Array.from({ length: n }, (_, i) => at(`${pre}${i}`));
  switch (b.type) {
    case 'py_number':
      return { kind: 'number', raw: String(f.RAW) };
    case 'py_string':
      return { kind: 'string', raw: String(f.RAW) };
    case 'py_const':
      return { kind: 'const', value: f.VALUE };
    case 'py_name':
      return f.NAME === '___' ? HOLE : { kind: 'name', name: String(f.NAME) };
    case 'py_binop':
      return { kind: 'binop', op: f.OP, left: at('A'), right: at('B') };
    case 'py_unary':
      return { kind: 'unary', op: f.OP, operand: at('X') };
    case 'py_not':
      return { kind: 'not', operand: at('X') };
    case 'py_boolop':
      return { kind: 'boolop', op: f.OP, values: range('V') };
    case 'py_compare':
      return {
        kind: 'compare',
        left: at('L'),
        ops: Array.from({ length: n }, (_, i) => f[`OP${i}`] as CmpOp),
        rest: range('R'),
      };
    case 'py_call': {
      const kw = (b.extraState?.kw as Kwarg['name'][] | undefined) ?? [];
      return {
        kind: 'call',
        callee: String(f.CALLEE),
        args: range('A'),
        kwargs: kw.map((name) => ({ name, value: at(`KW_${name}`) })),
      };
    }
    case 'py_method':
      return { kind: 'method', object: at('OBJ'), method: String(f.METHOD), args: range('A') };
    case 'py_attribute':
      return { kind: 'attribute', module: f.MODULE, attr: String(f.ATTR) };
    case 'py_getattr':
      return { kind: 'getattr', object: at('OBJ'), attr: String(f.ATTR) };
    case 'py_subscript':
      return { kind: 'subscript', value: at('VALUE'), index: at('INDEX') };
    case 'py_slice': {
      const lo = inp(b, 'LO');
      const hi = inp(b, 'HI');
      return { kind: 'slice', value: at('VALUE'), lower: lo ? stateExpr(lo) : null, upper: hi ? stateExpr(hi) : null };
    }
    case 'py_list':
      return { kind: 'list', items: range('I') };
    case 'py_tuple':
      return { kind: 'tuple', items: range('I') };
    case 'py_dict':
      return {
        kind: 'dict',
        entries: Array.from({ length: n }, (_, i) => ({ key: at(`K${i}`), value: at(`V${i}`) })),
      };
    case 'py_ifexp':
      return { kind: 'ifexp', body: at('BODY'), test: at('TEST'), orelse: at('ORELSE') };
    case 'py_listcomp':
      return {
        kind: 'listcomp',
        elt: at('ELT'),
        targets: Array.from({ length: Math.max(1, n) }, (_, i) => String(f[`T${i}`] ?? 'x')),
        iter: at('ITER'),
        cond: b.extraState?.cond ? at('COND') : null,
      };
    case 'py_fstring': {
      const kinds = (b.extraState?.parts as ('t' | 'f')[] | undefined) ?? [];
      return {
        kind: 'fstring',
        prefix: String(b.extraState?.prefix ?? 'f'),
        quote: String(b.extraState?.quote ?? '"'),
        parts: kinds.map((k, i) => (k === 't' ? { text: String(f[`T${i}`] ?? '') } : { field: at(`F${i}`) })),
      };
    }
    case 'py_opaque_expr': {
      const why = b.extraState?.why;
      return typeof why === 'string' ? { kind: 'opaque', text: String(f.TEXT), why } : { kind: 'opaque', text: String(f.TEXT) };
    }
    default:
      // Un bloque de sentencia no puede estar en un hueco de valor.
      return { kind: 'opaque', text: '___' };
  }
}

function stateTarget(b: BState | undefined): Target {
  const e = stateExpr(b);
  if (e.kind === 'name' || e.kind === 'subscript' || e.kind === 'getattr') return e;
  return { kind: 'name', name: '___' };
}

export function stateBody(first: BState | undefined): Stmt[] {
  const out: Stmt[] = [];
  for (let b = first; b; ) {
    if (!isDisabled(b)) {
      out.push(stateStmt(b));
      b = b.next?.block;
      continue;
    }
    // Tramo de bloques deshabilitados consecutivos → un borrador. El primer
    // bloque de cada borrador lleva sus datos (`data`): ahí empieza otro, así
    // dos borradores contiguos en el texto no se funden en uno (§2.5).
    const group: BState[] = [];
    while (b && isDisabled(b) && (group.length === 0 || !b.data)) {
      group.push(b);
      b = b.next?.block;
    }
    const stmts = group.map(stateStmt);
    const blankBefore = stmts[0]!.blankBefore;
    delete stmts[0]!.blankBefore;
    const canon = draftCanon(stmts);
    const data = parseData(group[0]!);
    const lines = data && data.canon === canon.join('\n') ? data.lines : canon;
    // Un borrador de solo líneas en blanco se dibuja como un opaco vacío.
    const only = stmts[0]!;
    const blank = stmts.length === 1 && only.kind === 'opaque' && only.lines.every((l) => l.trim() === '');
    const d: Stmt = { kind: 'draft', id: group[0]!.id ?? '', lines, body: blank ? [] : stmts, value: null };
    if (blankBefore) d.blankBefore = blankBefore;
    out.push(d);
  }
  return out;
}

/** Recalcula qué líneas de un opaco son contenido de strings multilínea. */
export type InteriorFn = (text: string) => boolean[];

let interior: InteriorFn = () => [];
export function setInteriorFn(f: InteriorFn) {
  interior = f;
}

export function stateStmt(b: BState): Stmt {
  const f = b.fields ?? {};
  const x = b.extraState ?? {};
  const meta = (x.meta ?? {}) as { inner?: string[]; blankBefore?: number; headerComments?: (string | null)[]; elseComment?: string; test?: Expr };
  const n = (x.n as number | undefined) ?? 0;
  const at = (k: string) => stateExpr(inp(b, k));
  const body = (k: string) => stateBody(inp(b, k));
  let s: Stmt;
  const id = b.id ?? '';
  switch (b.type) {
    case 'py_expr':
      s = { kind: 'expr', id, value: at('VALUE') };
      break;
    case 'py_assign':
      s = {
        kind: 'assign',
        id,
        targets: Array.from({ length: Math.max(n, 1) }, (_, i) => stateTarget(inp(b, `T${i}`))),
        value: at('VALUE'),
      };
      break;
    case 'py_aug_assign':
      s = { kind: 'aug_assign', id, target: stateTarget(inp(b, 'TARGET')), op: f.OP, value: at('VALUE') };
      break;
    case 'py_main':
      s = { kind: 'if', id, clauses: [{ test: meta.test ?? MAIN_TEST, body: body('DO0') }], orelse: null };
      break;
    case 'py_if': {
      const k = 1 + ((x.elifs as number | undefined) ?? 0);
      const hc = meta.headerComments ?? [];
      s = {
        kind: 'if',
        id,
        clauses: Array.from({ length: k }, (_, i) => {
          const c: { test: Expr; body: Stmt[]; headerComment?: string } = { test: at(`IF${i}`), body: body(`DO${i}`) };
          const h = hc[i];
          if (i > 0 && h) c.headerComment = h;
          return c;
        }),
        orelse: x.else ? body('ELSE') : null,
      };
      if (meta.elseComment !== undefined && x.else) s.elseComment = meta.elseComment;
      break;
    }
    case 'py_while':
      s = { kind: 'while', id, test: at('COND'), body: body('DO') };
      break;
    case 'py_try': {
      const hs = (x.handlers as { type: boolean; name: boolean }[] | undefined) ?? [];
      const hc = (meta as { headerComments?: (string | null)[] }).headerComments ?? [];
      s = {
        kind: 'try',
        id,
        body: body('DO'),
        handlers: hs.map((h, i) => {
          const out: Handler = { type: h.type ? at(`T${i}`) : null, name: h.name ? String(f[`N${i}`] ?? 'e') : null, body: body(`H${i}`) };
          const c = hc[i];
          if (c) out.headerComment = c;
          return out;
        }),
        orelse: x.else ? body('ELSE') : null,
        finalbody: x.finally ? body('FINALLY') : null,
      };
      const m = meta as { elseComment?: string; finallyComment?: string };
      if (m.elseComment !== undefined && x.else) s.elseComment = m.elseComment;
      if (m.finallyComment !== undefined && x.finally) s.finallyComment = m.finallyComment;
      break;
    }
    case 'py_for':
      s = {
        kind: 'for',
        id,
        targets: Array.from({ length: Math.max(n, 1) }, (_, i) => String(f[`T${i}`] ?? '___')),
        iter: at('ITER'),
        body: body('DO'),
      };
      break;
    case 'py_def':
      s = {
        kind: 'def',
        id,
        name: String(f.NAME),
        params: Array.from({ length: n }, (_, i) => String(f[`P${i}`])),
        // Los valores por defecto son un sufijo de los parámetros.
        defaults: Array.from({ length: n }, (_, i) => (i >= n - ((x.defaults as number | undefined) ?? 0) ? at(`D${i}`) : null)),
        doc: x.doc ? String(f.DOC) : null,
        body: body('DO'),
      };
      break;
    case 'py_class':
      s = {
        kind: 'class',
        id,
        name: String(f.NAME),
        base: x.base ? String(f.BASE ?? 'object') : null,
        doc: x.doc ? String(f.DOC) : null,
        body: body('DO'),
      };
      break;
    case 'py_return':
      s = { kind: 'return', id, value: x.value ? at('VALUE') : null };
      break;
    case 'py_break':
    case 'py_continue':
    case 'py_pass':
      s = { kind: b.type.slice(3) as 'break' | 'continue' | 'pass', id };
      break;
    case 'py_import':
      s = { kind: 'import', id, module: f.MODULE };
      break;
    case 'py_comment':
      s = { kind: 'comment', id, text: String(f.TEXT) };
      break;
    case 'py_opaque_stmt': {
      const lines = String(f.TEXT).split('\n');
      const v = x.verbatim as boolean[] | undefined;
      const verbatim =
        v && v.length === lines.length ? v : interior(lines.join('\n')).map((on, i) => on && lines[i]!.trim() !== '');
      s = { kind: 'opaque', id, lines, verbatim: lines.map((_, i) => verbatim[i] ?? false) };
      if (typeof x.why === 'string') s.why = x.why;
      break;
    }
    default:
      // Un bloque de valor suelto en la pila: borrador (SPEC §2.5, pendiente).
      s = { kind: 'expr', id, value: stateExpr(b) };
  }
  const t = b.icons?.comment?.text;
  if (t !== undefined && t.trim() !== '') s.trailing = t.trimStart().startsWith('#') ? t.trim() : `# ${t.trim()}`;
  if (meta.inner) s.inner = meta.inner;
  if (meta.blankBefore) s.blankBefore = meta.blankBefore;
  return s;
}
