/** Generador de workspaces aleatorios dentro del subconjunto (para pruebas). */
import { genExpr, genStmtLines } from '../src/sync/generate.js';
import type { CmpOp, Expr, Module, Stmt, StmtBody, Target } from '../src/sync/model.js';

/** mulberry32 */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ctx {
  inLoop: boolean;
  inDef: boolean;
  atModule?: boolean;
}

export class Gen {
  private n = 0;
  constructor(private readonly r: () => number) {}
  int(k: number) {
    return Math.floor(this.r() * k);
  }
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)]!;
  }
  chance(p: number) {
    return this.r() < p;
  }
  id() {
    return `g${++this.n}`;
  }

  name(): string {
    return this.pick(['x', 'y', 'total', 'año', 'lista', 'i', 'n', 'señal']);
  }

  expr(d: number): Expr {
    if (d <= 0 || this.chance(0.3)) return this.leaf();
    const sub = () => this.expr(d - 1);
    switch (this.int(13)) {
      case 0:
        return { kind: 'binop', op: this.pick(['+', '-', '*', '/', '//', '%', '**'] as const), left: sub(), right: sub() };
      case 1:
        return { kind: 'unary', op: this.pick(['-', '+'] as const), operand: sub() };
      case 2:
        return { kind: 'not', operand: sub() };
      case 3:
        return { kind: 'boolop', op: this.pick(['and', 'or'] as const), values: [sub(), sub(), ...(this.chance(0.3) ? [sub()] : [])] };
      case 4: {
        const k = 1 + this.int(2);
        const ops: CmpOp[] = Array.from({ length: k }, () =>
          this.pick(['==', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'is', 'is not'] as const),
        );
        return { kind: 'compare', left: sub(), ops, rest: ops.map(sub) };
      }
      case 5: {
        const callee = this.pick(['print', 'len', 'range', 'int', 'str', 'abs', 'max', 'f', 'math.sqrt', 'random.randint']);
        const args = Array.from({ length: this.int(3) }, sub);
        const kwargs = callee === 'print' && this.chance(0.5) ? [{ name: this.pick(['sep', 'end'] as const), value: sub() }] : [];
        return { kind: 'call', callee, args, kwargs };
      }
      case 6: {
        // M23: el atributo de un objeto (`self.x`, `p.nombre`).
        if (this.chance(0.3)) return { kind: 'getattr', object: this.chance(0.5) ? { kind: 'name', name: 'self' } : sub(), attr: this.attr() };
        const method = this.pick(['append', 'pop', 'insert', 'keys', 'values', 'items', 'lower', 'count', 'forward', 'ñandú']);
        return { kind: 'method', object: sub(), method, args: Array.from({ length: this.int(3) }, sub) };
      }
      case 7:
        return { kind: 'subscript', value: sub(), index: sub() };
      case 8:
        return { kind: 'slice', value: sub(), lower: this.chance(0.5) ? sub() : null, upper: this.chance(0.5) ? sub() : null };
      case 9:
        return { kind: 'list', items: Array.from({ length: this.int(4) }, sub) };
      case 10:
        return { kind: 'dict', entries: Array.from({ length: this.int(3) }, () => ({ key: sub(), value: sub() })) };
      case 11:
        if (this.chance(0.3)) return this.fstring();
        if (this.chance(0.3)) return { kind: 'ifexp', body: sub(), test: sub(), orelse: sub() };
        if (this.chance(0.4)) {
          const targets = this.chance(0.7) ? [this.name()] : [this.name(), this.name()];
          return { kind: 'listcomp', elt: sub(), targets, iter: sub(), cond: this.chance(0.5) ? sub() : null };
        }
        return { kind: 'opaque', text: this.pick(['{v * 2 for v in lista}', 'lambda: 0', '{1, 2}', 'f"{x!r}"']) };
      default:
        return { kind: 'attribute', module: 'math', attr: this.pick(['pi', 'e']) };
    }
  }

  /** f-string con campos simples (§1.1); nunca dos partes de texto seguidas. */
  fstring(): Expr {
    const parts: ({ text: string } | { field: Expr })[] = [];
    for (let i = 0, k = 1 + this.int(4); i < k; i++) {
      const last = parts[parts.length - 1];
      if ((!last || 'field' in last) && this.chance(0.5)) parts.push({ text: this.pick(['Hola ', 'ñandú 🐍 ', ': ', '{{', '\\n']) });
      else {
        // Cualquier expresión (M04), también las que piden paréntesis en un campo: un dict o un lambda.
        const field: Expr = this.chance(0.4)
          ? { kind: 'name', name: this.name() }
          : this.chance(0.2)
            ? { kind: 'opaque', text: this.pick(['lambda: 0', '{1, 2}']) }
            : this.expr(1);
        parts.push({ field });
      }
    }
    return { kind: 'fstring', prefix: this.pick(['f', 'F']), quote: this.pick(['"', "'"]), parts };
  }

  attr(): string {
    return this.pick(['x', 'nombre', 'saldo', 'año']);
  }

  leaf(): Expr {
    switch (this.int(6)) {
      case 0:
        return { kind: 'number', raw: this.pick(['0', '1', '42', '3.14', '1_000', '0x1F']) };
      case 1:
        return { kind: 'string', raw: this.pick(["'hola'", '"chau"', '"ñandú 🐍"', "''"]) };
      case 2:
        return { kind: 'const', value: this.pick(['True', 'False', 'None'] as const) };
      case 3:
        return { kind: 'hole' };
      default:
        return { kind: 'name', name: this.name() };
    }
  }

  target(): Target {
    const r = this.r();
    if (r < 0.7) return { kind: 'name', name: this.name() };
    if (r < 0.85) return { kind: 'subscript', value: { kind: 'name', name: this.name() }, index: this.expr(1) };
    // M23: `self.x = …`.
    return { kind: 'getattr', object: { kind: 'name', name: this.pick(['self', 'p']) }, attr: this.attr() };
  }

  /** Expresión válida como sentencia, sin que `B` la reinterprete (docstring, `...`). */
  stmtExpr(d: number): Expr {
    for (;;) {
      const e = this.expr(d);
      if (e.kind !== 'string' && !(e.kind === 'opaque' && e.text.startsWith('f"'))) return e;
    }
  }

  comment(): string {
    return this.pick(['# nota', '# ñ 🐍', '#sin espacio', '# TODO: revisar']);
  }

  stmt(d: number, ctx: Ctx): Stmt {
    const e = (k = 2) => this.expr(k);
    const body = (c = ctx) => this.body(d - 1, { ...c, atModule: false });
    const simple: (() => StmtBody)[] = [
      () => ({ kind: 'expr', value: this.stmtExpr(2) }),
      () => ({ kind: 'assign', targets: [this.target()], value: e() }),
      () => {
        const k = 2 + this.int(2);
        const value: Expr = this.chance(0.5) ? { kind: 'tuple', items: Array.from({ length: k }, () => e(1)) } : e();
        return { kind: 'assign', targets: Array.from({ length: k }, () => ({ kind: 'name', name: this.name() })), value };
      },
      () => ({ kind: 'aug_assign', target: this.target(), op: this.pick(['+=', '-=', '*=', '/=', '//=', '%=', '**='] as const), value: e() }),
      () => ({ kind: 'pass' }),
      () => ({ kind: 'import', module: this.pick(['math', 'random'] as const) }),
      () => ({ kind: 'comment', text: this.comment() }),
      () => ({ kind: 'opaque', lines: [this.pick(['x: int = 3', 'del x', 'assert x > 0', 'raise ValueError("no")'])], verbatim: [false] }),
      () => ({ kind: 'opaque', lines: ['with open("x") as f:', '    x = """a', 'b"""'], verbatim: [false, false, true] }),
    ];
    if (ctx.inLoop) simple.push(() => ({ kind: 'break' }), () => ({ kind: 'continue' }));
    if (ctx.inDef)
      simple.push(
        () => ({ kind: 'return', value: this.chance(0.3) ? null : e() }),
        () => ({ kind: 'return', value: { kind: 'tuple', items: [e(1), e(1)] } }),
      );
    const compound: (() => StmtBody)[] = [
      () => {
        const handlers = Array.from({ length: this.int(3) }, () => {
          const typed = this.chance(0.7);
          return {
            type: typed ? ({ kind: 'name', name: this.pick(['ValueError', 'KeyError', 'Exception']) } as Expr) : null,
            name: typed && this.chance(0.4) ? 'e' : null,
            body: body(),
          };
        });
        // Un except sin tipo tiene que ser el último.
        const bare = handlers.findIndex((h) => h.type === null);
        if (bare >= 0) handlers.splice(bare + 1);
        const finalbody = !handlers.length || this.chance(0.3) ? body() : null;
        return { kind: 'try', body: body(), handlers, orelse: handlers.length && this.chance(0.3) ? body() : null, finalbody };
      },
      () => ({
        kind: 'if',
        clauses: Array.from({ length: 1 + this.int(3) }, (_, i) => ({
          test: e(),
          body: body(),
          ...(i > 0 && this.chance(0.2) ? { headerComment: this.comment() } : {}),
        })),
        orelse: this.chance(0.5) ? body() : null,
      }),
      () => ({ kind: 'while', test: e(), body: body({ ...ctx, inLoop: true }) }),
      () => ({
        kind: 'for',
        targets: this.chance(0.7) ? [this.name()] : ['k', 'v'],
        iter: e(),
        body: body({ ...ctx, inLoop: true }),
      }),
      () => ({
        kind: 'def',
        name: this.pick(['f', 'calcula', 'señal']),
        ...(() => {
          const params = Array.from({ length: this.int(3) }, (_, i) => `p${i}`);
          // Los valores por defecto son un sufijo (como en Python).
          const k = this.int(params.length + 1);
          return { params, defaults: params.map((_, i) => (i >= params.length - k ? this.expr(1) : null)) };
        })(),
        doc: this.chance(0.3) ? '"""Documentación."""' : null,
        body: body({ inLoop: false, inDef: true }),
      }),
      () => this.klass(d),
    ];
    if (this.chance(0.06)) return this.draft(d, ctx);
    const isCompound = d > 0 && this.chance(0.45);
    const b = this.pick(isCompound ? compound : simple)();
    const s: Stmt = { ...b, id: this.id() };
    const multiLineOpaque = s.kind === 'opaque' && s.lines.length > 1;
    if (s.kind !== 'comment' && s.kind !== 'draft' && !multiLineOpaque && this.chance(0.2)) s.trailing = this.comment();
    return s;
  }

  /**
   * M23: una clase con atributos de clase y métodos con `self`. Su cuerpo no
   * está en un bucle ni en una función (ahí `break` y `return` no valen).
   */
  klass(d: number): StmtBody {
    const ctx: Ctx = { inLoop: false, inDef: false, atModule: false };
    const body = this.body(d - 1, ctx);
    for (let k = this.int(3); k > 0; k--) {
      const params = ['self', ...Array.from({ length: this.int(3) }, (_, i) => `p${i}`)];
      const method: Stmt = {
        kind: 'def',
        id: this.id(),
        name: this.pick(['__init__', '__str__', 'mover', 'señal']),
        params,
        defaults: params.map(() => null),
        doc: this.chance(0.2) ? '"""Método."""' : null,
        body: this.body(Math.max(0, d - 2), { inLoop: false, inDef: true }),
      };
      body.splice(this.int(body.length + 1), 0, method);
    }
    return {
      kind: 'class',
      name: this.pick(['Punto', 'Cuenta', 'Ñandú']),
      base: this.chance(0.3) ? this.pick(['Punto', 'object', 'Exception']) : null,
      doc: this.chance(0.3) ? '"""Una clase."""' : null,
      body,
    };
  }

  body(d: number, ctx: Ctx, min = 0, spread = 4): Stmt[] {
    const inner = { ...ctx, atModule: false };
    const out = Array.from({ length: min + this.int(spread) }, () => this.stmt(d, ctx.atModule ? ctx : inner));
    out.forEach((s, i) => {
      if (i > 0 && this.chance(0.15)) s.blankBefore = 1 + this.int(2);
      // Dos borradores pegados serían un solo tramo en el texto.
      if (i > 0 && s.kind === 'draft' && out[i - 1]!.kind === 'draft') s.blankBefore ??= 1;
    });
    return out;
  }

  /** Borrador (SPEC §2.5): de valor a nivel de módulo, o de sentencias. */
  draft(d: number, ctx: Ctx): Stmt {
    if (ctx.atModule && this.chance(0.4)) {
      for (;;) {
        const value = this.expr(2);
        if (value.kind === 'call' || value.kind === 'method' || value.kind === 'hole' || value.kind === 'string') continue;
        return { kind: 'draft', id: this.id(), lines: genExpr(value).split('\n'), body: [], value };
      }
    }
    for (;;) {
      const s = this.stmt(Math.max(0, d - 1), { ...ctx, atModule: false });
      // Un `expr` suelto a nivel de módulo se leería como borrador de valor.
      if (s.kind === 'draft' || s.kind === 'comment' || (s.kind === 'expr' && ctx.atModule)) continue;
      delete s.blankBefore;
      return { kind: 'draft', id: this.id(), lines: genStmtLines(s, '', { noLeadingBlank: true }), body: [s], value: null };
    }
  }

  module(): Module {
    return { body: this.body(3, { inLoop: false, inDef: false, atModule: true }, 3, 10) };
  }
}

