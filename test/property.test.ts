/**
 * Pruebas basadas en propiedades (SPEC §6.3): workspaces aleatorios dentro
 * del subconjunto. Casos por corrida: PBT_CASES (por defecto 1000; CI: 10000).
 * Semilla: PBT_SEED.
 */
import { describe, expect, it } from 'vitest';
import { generate, genExpr, genStmtLines } from '../src/sync/generate.js';
import type { CmpOp, Expr, Module, Stmt, StmtBody, Target } from '../src/sync/model.js';
import { blocksOf, judge, structure } from './helpers.js';

const CASES = Number(process.env.PBT_CASES ?? 1000);
const SEED = Number(process.env.PBT_SEED ?? 20261124);

/** mulberry32 */
function rng(seed: number) {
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

class Gen {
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
        const method = this.pick(['append', 'pop', 'insert', 'keys', 'values', 'items'] as const);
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
        return { kind: 'opaque', text: this.pick(['[v * 2 for v in lista]', 'lambda: 0', 'x if y else n', '{1, 2}', 'f"{x}"']) };
      default:
        return { kind: 'attribute', module: 'math', attr: this.pick(['pi', 'e']) };
    }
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
    return this.chance(0.8) ? { kind: 'name', name: this.name() } : { kind: 'subscript', value: { kind: 'name', name: this.name() }, index: this.expr(1) };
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
      () => ({ kind: 'opaque', lines: ['try:', '    x = 1', 'except ValueError:', '    x = """a', 'b"""'], verbatim: [false, false, false, false, true] }),
    ];
    if (ctx.inLoop) simple.push(() => ({ kind: 'break' }), () => ({ kind: 'continue' }));
    if (ctx.inDef)
      simple.push(
        () => ({ kind: 'return', value: this.chance(0.3) ? null : e() }),
        () => ({ kind: 'return', value: { kind: 'tuple', items: [e(1), e(1)] } }),
      );
    const compound: (() => StmtBody)[] = [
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
        params: Array.from({ length: this.int(3) }, (_, i) => `p${i}`),
        doc: this.chance(0.3) ? '"""Documentación."""' : null,
        body: body({ inLoop: false, inDef: true }),
      }),
    ];
    if (this.chance(0.06)) return this.draft(d, ctx);
    const isCompound = d > 0 && this.chance(0.45);
    const b = this.pick(isCompound ? compound : simple)();
    const s: Stmt = { ...b, id: this.id() };
    const multiLineOpaque = s.kind === 'opaque' && s.lines.length > 1;
    if (s.kind !== 'comment' && s.kind !== 'draft' && !multiLineOpaque && this.chance(0.2)) s.trailing = this.comment();
    return s;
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

describe(`propiedades sobre ${CASES} workspaces aleatorios (seed ${SEED})`, () => {
  const g = new Gen(rng(SEED));
  const modules = Array.from({ length: CASES }, () => g.module());
  const texts = modules.map(generate);

  it('G siempre produce Python válido', () => {
    judge(texts).forEach((j, i) => expect(j.error, texts[i]).toBeNull());
  });

  it('2. bloques → texto → bloques conserva la estructura', async () => {
    for (const [i, m] of modules.entries()) {
      const back = await blocksOf(texts[i]!);
      expect(structure(back), texts[i]).toEqual(structure(m));
    }
  });

  it('1. texto → bloques → texto conserva AST y comentarios', async () => {
    const again = await Promise.all(texts.map(async (t) => generate(await blocksOf(t))));
    const js = judge([...texts, ...again]);
    texts.forEach((t, i) => {
      const [a, b] = [js[i]!, js[CASES + i]!];
      expect(b.ast, t).toBe(a.ast);
      expect(b.comments, t).toEqual(a.comments);
    });
  });
});
