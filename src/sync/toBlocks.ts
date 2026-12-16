/**
 * `B`: árbol de Tree-sitter → modelo de bloques (SPEC §1.2).
 *
 * Todo lo que cae fuera del subconjunto de SPEC §1.1 se envuelve en el nodo
 * más chico posible como bloque opaco (SPEC §1.3); nunca se pierde código.
 */
import type { Node, Tree } from 'web-tree-sitter';
import type {
  AllowedModule,
  AugOp,
  BinOp,
  CmpOp,
  Expr,
  FPart,
  Handler,
  Kwarg,
  Module,
  Range,
  Stmt,
  StmtBody,
  Target,
} from './model.js';
import { CALL_KWARGS, childBodies, isCode } from './model.js';
import { extraSyntaxIssues, type SyntaxIssue } from './lint.js';
import { genericReason, snippet } from './opacity.js';

export const HOLE = '___';

export interface ToBlocksResult {
  module: Module;
  /** Rangos con errores de sintaxis (nodos ERROR o MISSING de Tree-sitter). */
  errors: Range[];
  /**
   * Sentencias que Tree-sitter agrupó distinto que CPython (ver
   * `hasBareNewline`). Quedan opacas y la UI debe avisar (SPEC §2.1).
   */
  divergences: Range[];
  /** Errores que Tree-sitter no marca pero CPython rechaza, con mensaje en español (ver lint.ts). */
  issues: SyntaxIssue[];
}

export type IdGen = () => string;

/**
 * Memo de la conversión por sentencia (SPEC §6.1). La conversión de una
 * sentencia depende solo de su texto y de la sangría de su línea; las que no
 * cambiaron se clonan del resultado anterior con IDs nuevos (después la
 * reconciliación les devuelve los suyos) y rangos desplazados. Guarda solo lo
 * usado en la última conversión.
 */
export class StmtCache {
  // La sentencia se guarda serializada: cada acierto la clona con un solo
  // JSON.parse (sin el stringify), y nadie puede modificar la copia guardada.
  private map = new Map<string, { json: string; from: number }>();
  private next = new Map<string, { json: string; from: number }>();
  hits = 0;

  begin() {
    this.next = new Map();
    this.hits = 0;
  }

  end() {
    this.map = this.next;
  }

  get(key: string): { json: string; from: number } | undefined {
    const v = this.map.get(key);
    if (v) this.next.set(key, v);
    return v;
  }

  set(key: string, stmt: Stmt, from: number) {
    // Copia: después de devolverla, body() le agrega el comentario final y las líneas en blanco.
    this.next.set(key, { json: JSON.stringify(stmt), from });
  }
}

/** Clona la sentencia serializada con IDs nuevos y los rangos desplazados en `delta`. */
function relocate(json: string, delta: number, newId: IdGen): Stmt {
  // JSON: el modelo son datos planos, y en V8 es bastante más rápido que structuredClone.
  const c = JSON.parse(json) as Stmt;
  const visit = (x: Stmt) => {
    x.id = newId();
    if (x.range) x.range = { from: x.range.from + delta, to: x.range.to + delta };
    childBodies(x).forEach((b) => b.forEach(visit));
  };
  visit(c);
  return c;
}

/** Parser para el código de los borradores (sin él, quedan como un bloque opaco). */
export type SnippetParser = (code: string) => Tree;

const DRAFT_RE = /^# \[borrador\](?: |$)/;

function isDraftLine(text: string): boolean {
  return DRAFT_RE.test(text.trimEnd());
}

function draftCode(text: string): string {
  return text.replace(DRAFT_RE, '');
}

/** Los rangos de un borrador son del sub-texto, no del archivo. */
function stripRanges(body: Stmt[]) {
  for (const s of body) {
    delete s.range;
    childBodies(s).forEach(stripRanges);
  }
}

export function defaultIdGen(prefix = 'b'): IdGen {
  let n = 0;
  return () => `${prefix}${++n}`;
}

const BIN_OPS = new Set<string>(['+', '-', '*', '/', '//', '%', '**']);
const CMP_OPS = new Set<string>(['==', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'is', 'is not']);
const AUG_OPS = new Set<string>(['+=', '-=', '*=', '/=', '//=', '%=', '**=']);
const MODULES = new Set<string>(['math', 'random', 'lienzo', 'turtle']);

/**
 * Nodos que no son una expresión por sí solos: si aparecen como hijo, el
 * padre entero pasa a ser opaco (un bloque opaco de expresión tiene que ser
 * una expresión válida).
 */
const NON_EXPR = new Set([
  'list_splat',
  'dictionary_splat',
  'parenthesized_list_splat',
  'keyword_argument',
  'pair',
  'slice',
  'expression_list',
  'yield',
  'comment',
]);

const COMPOUND = new Set([
  'if_statement',
  'while_statement',
  'for_statement',
  'function_definition',
  'class_definition',
  'try_statement',
  'with_statement',
  'decorated_definition',
  'match_statement',
]);

/** Lo que no entra en el subconjunto de bloques; `why` es el motivo para el alumno (M05). */
class Unsupported extends Error {
  constructor(readonly why?: string) {
    super(why ?? 'fuera del subconjunto');
  }
}

/**
 * ¿Hay un salto de línea lógico (profundidad 0, fuera de strings y
 * comentarios, sin `\\` de continuación) dentro del texto de una sentencia
 * simple? Para CPython eso termina la sentencia; si Tree-sitter armó un solo
 * nodo, los dos parsers divergen. Caso conocido (tree-sitter-python 0.25):
 * `t = a, 1` seguido de una línea que empieza con `[` se lee como `1[...]`.
 */
export function hasBareNewline(t: string): boolean {
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (ch === '#') {
      while (i < t.length && t[i] !== '\n') i++;
      i--;
    } else if (ch === '\\') i++;
    else if (ch === '"' || ch === "'") {
      const q = t.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      i += q.length;
      while (i < t.length && !t.startsWith(q, i)) {
        if (t[i] === '\\') i++;
        else if (q.length === 1 && t[i] === '\n') break;
        i++;
      }
      i += q.length - 1;
    } else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ch === '\n' && depth === 0) return true;
  }
  return false;
}

function fail(why?: string): never {
  throw new Unsupported(why);
}

class Converter {
  /** Comentarios internos de la sentencia en curso (SPEC §2.3). */
  private inner: string[] = [];
  readonly errors: Range[] = [];
  readonly divergences: Range[] = [];

  constructor(
    private readonly text: string,
    private readonly newId: IdGen,
    private readonly snippet?: SnippetParser,
    private readonly cache?: StmtCache,
  ) {}

  // ---------- Contenedores de sentencias ----------

  /**
   * Convierte los hijos de `module` o de un `block`, junto con comentarios
   * extra que Tree-sitter dejó fuera del bloque (`pre`, `post`).
   */
  body(nodes: Node[], pre: Node[] = [], post: Node[] = [], atModule = false): Stmt[] {
    const out: Stmt[] = [];
    let prevNode: Node | null = null;
    let prevStmt: Stmt | null = null;
    const all = [...pre, ...nodes, ...post];
    for (let i = 0; i < all.length; i++) {
      const n = all[i]!;
      if (n.type === 'comment') {
        if (prevStmt && prevNode && n.startPosition.row === prevNode.endPosition.row) {
          this.attachTrailing(prevStmt, n);
          continue;
        }
        if (isDraftLine(n.text)) {
          // Tramo de líneas `# [borrador]` consecutivas, en la misma columna.
          const group = [n];
          for (let j = i + 1; j < all.length; j++) {
            const c = all[j]!;
            const last = group[group.length - 1]!;
            if (
              c.type !== 'comment' ||
              !isDraftLine(c.text) ||
              c.startPosition.row !== last.startPosition.row + 1 ||
              c.startPosition.column !== n.startPosition.column
            )
              break;
            group.push(c);
          }
          i += group.length - 1;
          const d = this.draft(group, atModule);
          this.setBlank(d, prevNode, n);
          out.push(d);
          prevNode = group[group.length - 1]!;
          prevStmt = d;
          continue;
        }
        const c: Stmt = { kind: 'comment', text: n.text.trimEnd(), id: this.newId(), range: rangeOf(n) };
        this.setBlank(c, prevNode, n);
        out.push(c);
        prevNode = n;
        prevStmt = c;
        continue;
      }
      const s = this.stmt(n);
      this.setBlank(s, prevNode, n);
      out.push(s);
      prevNode = n;
      prevStmt = s;
    }
    return out;
  }

  /** Borrador (SPEC §2.5): el código detrás del prefijo, interpretado como bloques. */
  private draft(group: Node[], atModule: boolean): Stmt {
    const lines = group.map((c) => draftCode(c.text.trimEnd()));
    const range = { from: group[0]!.startIndex, to: group[group.length - 1]!.endIndex };
    const code = lines.join('\n') + '\n';
    let body: Stmt[];
    if (this.snippet) {
      const tree = this.snippet(code);
      try {
        const sub = new Converter(code, this.newId, this.snippet);
        body = sub.body(tree.rootNode.namedChildren);
      } finally {
        tree.delete(); // los árboles viven en la memoria del WASM
      }
    } else {
      body = [{ kind: 'opaque', lines, verbatim: lines.map(() => false), id: this.newId(), why: 'borrador sin interpretar' }];
    }
    stripRanges(body);
    // Un borrador directamente adentro de otro (`# [borrador] # [borrador] …`)
    // no tiene forma en el lienzo: serían bloques deshabilitados seguidos, que
    // se leen como uno solo. Va entero como un opaco, como un borrador que no parsea.
    if (body.some((s) => s.kind === 'draft')) {
      body = [{ kind: 'opaque', lines, verbatim: lines.map(() => false), id: this.newId(), why: 'un borrador adentro de otro no tiene bloque' }];
    }
    const only = body[0];
    if (
      atModule &&
      body.length === 1 &&
      only!.kind === 'expr' &&
      only!.trailing === undefined &&
      only!.inner === undefined &&
      only!.value.kind !== 'call' &&
      only!.value.kind !== 'method'
    ) {
      return { kind: 'draft', lines, body: [], value: only!.value, id: this.newId(), range };
    }
    return { kind: 'draft', lines, body, value: null, id: this.newId(), range };
  }

  private setBlank(s: Stmt, prev: Node | null, cur: Node) {
    if (!prev) return;
    let blanks = 0;
    const lines = this.text.slice(prev.endIndex, cur.startIndex).split('\n');
    // El primer y el último segmento son restos de las líneas de prev y cur.
    for (let i = 1; i < lines.length - 1; i++) if (lines[i]!.trim() === '') blanks++;
    if (blanks > 0) s.blankBefore = Math.min(blanks, 2);
  }

  /** Comentario al final de la línea de `s`: se baja a la última sentencia anidada. */
  private attachTrailing(s: Stmt, c: Node) {
    const path = [s];
    let target = s;
    for (;;) {
      const bodies = childBodies(target);
      const last = bodies[bodies.length - 1];
      if (!last || last.length === 0) break;
      target = last[last.length - 1]!;
      path.push(target);
    }
    const text = c.text.trimEnd();
    if (target.trailing === undefined && target.kind !== 'comment') target.trailing = text;
    else {
      target.inner ??= [];
      target.inner.push(text);
    }
    for (const p of path) if (p.range && p.range.to < c.endIndex) p.range = { from: p.range.from, to: c.endIndex };
  }

  // ---------- Sentencias ----------

  stmt(n: Node): Stmt {
    // Con errores no se usa el caché: el mismo texto puede tener errores en un
    // árbol y no en otro (por ejemplo, dentro de un `def` roto).
    if (!this.cache || n.hasError || n.isMissing) return this.convertStmt(n);
    const lineStart = this.text.lastIndexOf('\n', n.startIndex - 1) + 1;
    const key = `${this.text.slice(lineStart, n.startIndex)}\u0000${n.parent?.type}\u0000${n.type}\u0000${n.text}`;
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.hits++;
      return relocate(hit.json, n.startIndex - hit.from, this.newId);
    }
    const [errs, divs] = [this.errors.length, this.divergences.length];
    const s = this.convertStmt(n);
    // Con errores o divergencias no se cachea: esos se reportan en cada conversión.
    if (this.errors.length === errs && this.divergences.length === divs) this.cache.set(key, s, n.startIndex);
    return s;
  }

  private convertStmt(n: Node): Stmt {
    const range = rangeOf(n);
    if (n.hasError || n.isMissing) this.errors.push(range);
    const outer = this.inner;
    this.inner = [];
    try {
      let body: StmtBody;
      try {
        body = this.stmtBody(n);
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        this.inner = [];
        body = this.opaqueStmt(n, e.why ?? genericReason(n));
      }
      const s: Stmt = { ...body, id: this.newId(), range };
      if (this.inner.length) s.inner = this.inner;
      return s;
    } finally {
      this.inner = outer;
    }
  }

  private stmtBody(n: Node): StmtBody {
    if (n.isError || n.hasError) fail('tiene un error de sintaxis');
    if (!COMPOUND.has(n.type) && hasBareNewline(n.text)) {
      this.divergences.push(rangeOf(n));
      fail('al leerla se pega con la línea siguiente: poné la tupla entre paréntesis');
    }
    switch (n.type) {
      case 'expression_statement':
        return this.exprStatement(n);
      case 'if_statement':
        return this.ifStmt(n);
      case 'try_statement':
        return this.tryStmt(n);
      case 'while_statement': {
        if (n.childForFieldName('alternative')) fail('`while` con `else` no tiene bloque');
        const test = this.expr(field(n, 'condition'));
        const { body, header } = this.clauseBody(n, 'body');
        return withHeader({ kind: 'while', test, body }, header);
      }
      case 'for_statement':
        return this.forStmt(n);
      case 'function_definition':
        return this.defStmt(n);
      case 'class_definition':
        return this.classStmt(n);
      case 'return_statement': {
        const v = this.named(n);
        if (v.length === 0) return { kind: 'return', value: null };
        if (v.length > 1) fail('este `return` no tiene bloque');
        return { kind: 'return', value: this.tupleOrExpr(v[0]!) };
      }
      case 'break_statement':
        return { kind: 'break' };
      case 'continue_statement':
        return { kind: 'continue' };
      case 'pass_statement':
        return { kind: 'pass' };
      case 'import_statement': {
        const names = this.named(n);
        if (names.length !== 1 || names[0]!.type !== 'dotted_name' || !MODULES.has(names[0]!.text)) {
          fail(`solo \`import ${[...MODULES].join('`, `')}\` tienen bloque, de a un módulo`);
        }
        return { kind: 'import', module: names[0]!.text as AllowedModule };
      }
      default:
        fail(genericReason(n));
    }
  }

  private exprStatement(n: Node): StmtBody {
    const kids = this.named(n);
    if (kids.length !== 1) fail(genericReason(n));
    const k = kids[0]!;
    if (k.type === 'assignment') return this.assignment(k);
    if (k.type === 'augmented_assignment') {
      const op = field(k, 'operator').type;
      if (!AUG_OPS.has(op)) fail(`el operador \`${op}\` no tiene bloque`);
      this.named(k);
      return {
        kind: 'aug_assign',
        target: this.target(field(k, 'left')),
        op: op as AugOp,
        value: this.expr(field(k, 'right')),
      };
    }
    if (NON_EXPR.has(k.type)) fail(genericReason(k));
    return { kind: 'expr', value: this.expr(k) };
  }

  private assignment(n: Node): StmtBody {
    if (n.childForFieldName('type')) fail('las anotaciones de tipo (`x: int`) no tienen bloque');
    this.named(n);
    const left = field(n, 'left');
    const right = n.childForFieldName('right');
    if (!right) fail('una anotación sin valor no tiene bloque');
    if (right.type === 'assignment' || right.type === 'augmented_assignment') fail('la asignación encadenada (`a = b = …`) no tiene bloque');
    let targets: Target[];
    if (left.type === 'pattern_list' || left.type === 'tuple_pattern') {
      const names = this.named(left);
      if (names.length < 2 || names.some((x) => x.type !== 'identifier')) fail('solo tienen bloque los destinos que son nombres (`a, b = …`)');
      targets = names.map((x) => ({ kind: 'name', name: x.text }));
    } else {
      targets = [this.target(left)];
    }
    return { kind: 'assign', targets, value: this.tupleOrExpr(right) };
  }

  private target(n: Node): Target {
    if (n.type === 'identifier') return { kind: 'name', name: n.text };
    if (n.type === 'subscript') {
      const e = this.subscript(n);
      if (e.kind === 'subscript') return e;
    }
    if (n.type === 'attribute') {
      // M23: `self.x = …`; el de un módulo (`math.pi = …`) no tiene sentido como bloque.
      const e = this.expr(n);
      if (e.kind === 'getattr') return e;
      fail(`asignar a un atributo de módulo (\`${snippet(n)} = …\`) no tiene bloque`);
    }
    fail(`asignar a \`${snippet(n)}\` no tiene bloque`);
  }

  private ifStmt(n: Node): StmtBody {
    const clauses: { test: Expr; body: Stmt[]; headerComment?: string }[] = [];
    let orelse: Stmt[] | null = null;
    let elseComment: string | undefined;
    const first = this.clauseBody(n, 'consequence');
    clauses.push({ test: this.expr(field(n, 'condition')), body: first.body });
    // Comentarios hijos directos del if_statement, entre cláusulas: van al
    // final del cuerpo anterior.
    const strays = new Map<number, Node[]>();
    let idx = 0;
    for (const c of n.children) {
      if (c.type === 'elif_clause' || c.type === 'else_clause') idx++;
      else if (c.type === 'comment' && c.startIndex > field(n, 'consequence').endIndex) {
        (strays.get(idx) ?? strays.set(idx, []).get(idx)!).push(c);
      }
    }
    const pending: { body: Stmt[]; idx: number }[] = [{ body: first.body, idx: 0 }];
    let k = 0;
    for (const alt of n.childrenForFieldName('alternative')) {
      k++;
      if (alt.type === 'elif_clause') {
        const r = this.clauseBody(alt, 'consequence');
        const cl: { test: Expr; body: Stmt[]; headerComment?: string } = {
          test: this.expr(field(alt, 'condition')),
          body: r.body,
        };
        if (r.header) cl.headerComment = r.header;
        clauses.push(cl);
        pending.push({ body: r.body, idx: k });
      } else if (alt.type === 'else_clause') {
        const r = this.clauseBody(alt, 'body');
        orelse = r.body;
        elseComment = r.header;
        pending.push({ body: r.body, idx: k });
      } else fail();
    }
    for (const p of pending) {
      const extra = strays.get(p.idx);
      if (extra) p.body.push(...this.body([], [], extra));
      dropLoneEllipsis(p.body);
    }
    const out: StmtBody = { kind: 'if', clauses, orelse };
    if (elseComment !== undefined) out.elseComment = elseComment;
    return withHeader(out, first.header);
  }

  /** try/except/else/finally (v2). `except*` y lo demás quedan opacos. */
  private tryStmt(n: Node): StmtBody {
    const first = this.clauseBody(n, 'body');
    const handlers: Handler[] = [];
    let orelse: Stmt[] | null = null;
    let finalbody: Stmt[] | null = null;
    let elseComment: string | undefined;
    let finallyComment: string | undefined;
    const bodies: Stmt[][] = [first.body];
    // Comentarios hijos directos del try_statement, entre cláusulas: van al
    // final del cuerpo anterior (como en el if).
    const strays = new Map<number, Node[]>();
    let idx = 0;
    const bodyEnd = field(n, 'body').endIndex;
    for (const c of n.children) {
      if (c.type === 'except_clause' || c.type === 'else_clause' || c.type === 'finally_clause') idx++;
      else if (c.type === 'except_group_clause') fail('`except*` no tiene bloque');
      else if (c.type === 'comment' && c.startIndex > bodyEnd) (strays.get(idx) ?? strays.set(idx, []).get(idx)!).push(c);
    }
    for (const c of n.children) {
      if (c.type === 'except_clause') {
        // `except*` (grupos de excepciones) es un except_clause con un token '*': opaco.
        if (c.children.some((x) => x.type === '*')) fail('`except*` no tiene bloque');
        const block = c.namedChildren.find((x) => x.type === 'block') ?? fail();
        const value = c.childForFieldName('value');
        let type: Expr | null = null;
        let name: string | null = null;
        if (value?.type === 'as_pattern') {
          const parts = this.named(value);
          const alias = value.childForFieldName('alias');
          const id = alias?.namedChildren.find((x) => x.type === 'identifier');
          if (!id || parts.length < 1) fail();
          type = this.expr(parts[0]!);
          name = id.text;
        } else if (value) {
          type =
            value.type === 'tuple'
              ? { kind: 'opaque', text: value.text, why: 'varias excepciones en un `except` no tienen bloque' }
              : this.expr(value);
        }
        const r = this.clauseBody(c, block);
        const h: Handler = { type, name, body: r.body };
        if (r.header !== undefined) h.headerComment = r.header;
        handlers.push(h);
        bodies.push(r.body);
      } else if (c.type === 'else_clause') {
        const r = this.clauseBody(c, 'body');
        orelse = r.body;
        elseComment = r.header;
        bodies.push(r.body);
      } else if (c.type === 'finally_clause') {
        const block = c.namedChildren.find((x) => x.type === 'block') ?? fail();
        const r = this.clauseBody(c, block);
        finalbody = r.body;
        finallyComment = r.header;
        bodies.push(r.body);
      }
    }
    if (!handlers.length && !finalbody) fail('un `try` sin `except` ni `finally` no tiene bloque');
    bodies.forEach((b, i) => {
      const extra = strays.get(i);
      if (extra) b.push(...this.body([], [], extra));
      dropLoneEllipsis(b);
    });
    const out: StmtBody = { kind: 'try', body: first.body, handlers, orelse, finalbody };
    if (elseComment !== undefined) out.elseComment = elseComment;
    if (finallyComment !== undefined) out.finallyComment = finallyComment;
    return withHeader(out, first.header);
  }

  private forStmt(n: Node): StmtBody {
    if (n.childForFieldName('alternative')) fail('`for` con `else` no tiene bloque');
    if (n.children.some((c) => c.type === 'async')) fail('`async for` no tiene bloque');
    const left = field(n, 'left');
    let targets: string[];
    if (left.type === 'identifier') targets = [left.text];
    else if (left.type === 'pattern_list') {
      const names = this.named(left);
      if (names.length < 2 || names.some((x) => x.type !== 'identifier')) fail('solo tienen bloque las variables del `for` que son nombres');
      targets = names.map((x) => x.text);
    } else fail('solo tienen bloque las variables del `for` que son nombres');
    const right = field(n, 'right');
    if (NON_EXPR.has(right.type)) fail('recorrer una tupla sin paréntesis (`for x in a, b`) no tiene bloque');
    const iter = this.expr(right);
    const { body, header } = this.clauseBody(n, 'body');
    return withHeader({ kind: 'for', targets, iter, body }, header);
  }

  private defStmt(n: Node): StmtBody {
    if (n.children.some((c) => c.type === 'async')) fail('`async def` no tiene bloque');
    if (n.childForFieldName('return_type')) fail('las anotaciones de tipo (`-> int`) no tienen bloque');
    if (n.childForFieldName('type_parameters')) fail('los parámetros de tipo (`def f[T]`) no tienen bloque');
    const params = this.named(field(n, 'parameters'));
    if (params.some((p) => p.type !== 'identifier' && p.type !== 'default_parameter')) {
      fail('solo tienen bloque los parámetros simples y con valor por defecto (sin `*args`, `**kwargs` ni tipos)');
    }
    const names = params.map((p) => (p.type === 'identifier' ? p.text : field(p, 'name').text));
    const defaults = params.map((p) => {
      if (p.type !== 'default_parameter') return null;
      this.named(p);
      return this.expr(field(p, 'value'));
    });
    const { body, header } = this.clauseBody(n, 'body');
    let doc: string | null = null;
    const d = body[0];
    if (
      d &&
      d.kind === 'expr' &&
      d.value.kind === 'string' &&
      d.trailing === undefined &&
      d.inner === undefined
    ) {
      doc = d.value.raw;
      body.shift();
    }
    return withHeader(
      { kind: 'def', name: field(n, 'name').text, params: names, defaults, doc, body },
      header,
    );
  }

  /** M23: `class Nombre:` o `class Nombre(Base):`, con su docstring aparte. */
  private classStmt(n: Node): StmtBody {
    if (n.childForFieldName('type_parameters')) fail('los parámetros de tipo (`class C[T]`) no tienen bloque');
    let base: string | null = null;
    const sup = n.childForFieldName('superclasses');
    if (sup) {
      const bases = this.named(sup);
      if (bases.length > 1 || (bases[0] && bases[0].type !== 'identifier')) {
        fail('solo tienen bloque las clases con a lo sumo una base que es un nombre (`class B(A):`)');
      }
      base = bases[0]?.text ?? null;
      // `class C():` sin bases se reescribiría como `class C:`: queda opaco para no cambiar el texto.
      if (base === null) fail('`class C():` con paréntesis vacíos no tiene bloque (escribí `class C:`)');
    }
    const { body, header } = this.clauseBody(n, 'body');
    let doc: string | null = null;
    const d = body[0];
    if (d && d.kind === 'expr' && d.value.kind === 'string' && d.trailing === undefined && d.inner === undefined) {
      doc = d.value.raw;
      body.shift();
    }
    return withHeader({ kind: 'class', name: field(n, 'name').text, base, doc, body }, header);
  }

  /**
   * Cuerpo de una cláusula (`block` en el campo `fieldName`), más los
   * comentarios hijos directos de la cláusula: el de la línea de cabecera y
   * los que Tree-sitter dejó antes del bloque.
   */
  private clauseBody(n: Node, fieldOrBlock: string | Node): { body: Stmt[]; header?: string } {
    const block = typeof fieldOrBlock === 'string' ? field(n, fieldOrBlock) : fieldOrBlock;
    if (block.type !== 'block') fail();
    const colon = n.children.find((c) => c.type === ':' && c.endIndex <= block.startIndex);
    let header: string | undefined;
    const pre: Node[] = [];
    for (const c of n.children) {
      if (c.type !== 'comment' || c.startIndex > block.startIndex) continue;
      if (colon && c.startIndex >= colon.endIndex) {
        if (header === undefined && c.startPosition.row === colon.endPosition.row) header = c.text.trimEnd();
        else pre.push(c);
      }
      // Comentarios antes de los ':' están dentro de la cabecera: internos.
      else this.inner.push(c.text.trimEnd());
    }
    const body = this.body(block.namedChildren, pre);
    dropLoneEllipsis(body);
    return header === undefined ? { body } : { body, header };
  }

  private opaqueStmt(n: Node, why: string): StmtBody {
    const lineStart = this.text.lastIndexOf('\n', n.startIndex - 1) + 1;
    const lead = this.text.slice(lineStart, n.startIndex);
    const base = /^[ \t]*$/.test(lead) ? lead : (/^[ \t]*/.exec(lead)?.[0] ?? '');
    const raw = this.text.slice(n.startIndex, n.endIndex).split('\n');
    // Filas que caen dentro de strings multilínea: se reemiten tal cual.
    const verbatimRows = new Set<number>();
    for (const s of n.descendantsOfType('string')) {
      for (let r = s.startPosition.row + 1; r <= s.endPosition.row; r++) verbatimRows.add(r);
    }
    const lines: string[] = [];
    const verbatim: boolean[] = [];
    raw.forEach((line, i) => {
      if (i === 0) {
        lines.push(line);
        verbatim.push(false);
      } else if (verbatimRows.has(n.startPosition.row + i) || !line.startsWith(base)) {
        lines.push(line);
        verbatim.push(line.trim() !== '');
      } else {
        lines.push(line.slice(base.length));
        verbatim.push(false);
      }
    });
    return { kind: 'opaque', lines, verbatim, why };
  }

  // ---------- Expresiones ----------

  /** Hijos con nombre; los comentarios se registran como internos. */
  private named(n: Node): Node[] {
    const out: Node[] = [];
    for (const c of n.namedChildren) {
      if (c.type === 'comment') this.inner.push(c.text.trimEnd());
      else out.push(c);
    }
    return out;
  }

  /** Expresión; si no entra en el subconjunto, la envuelve como opaca. */
  expr(n: Node): Expr {
    if (NON_EXPR.has(n.type)) fail(genericReason(n));
    const mark = this.inner.length;
    try {
      return this.exprKnown(n);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      this.inner.length = mark;
      if (n.hasError || n.isMissing) this.errors.push(rangeOf(n));
      return { kind: 'opaque', text: n.text, why: e.why ?? genericReason(n) };
    }
  }

  private tupleOrExpr(n: Node): Expr {
    if (n.type === 'expression_list' || n.type === 'tuple') {
      const items = this.named(n).map((x) => this.expr(x));
      return { kind: 'tuple', items };
    }
    return this.expr(n);
  }

  private exprKnown(n: Node): Expr {
    if (n.hasError || n.isMissing) fail();
    switch (n.type) {
      case 'integer':
      case 'float':
        return { kind: 'number', raw: n.text };
      case 'string': {
        const start = n.children[0];
        if (!start || /[tT]/.test(start.text)) fail('los template strings (`t"…"`) no tienen bloque');
        if (/[fF]/.test(start.text)) return this.fstring(n);
        return { kind: 'string', raw: n.text };
      }
      case 'true':
        return { kind: 'const', value: 'True' };
      case 'false':
        return { kind: 'const', value: 'False' };
      case 'none':
        return { kind: 'const', value: 'None' };
      case 'identifier':
        return n.text === HOLE ? { kind: 'hole' } : { kind: 'name', name: n.text };
      case 'parenthesized_expression': {
        const k = this.named(n);
        if (k.length !== 1) fail(genericReason(n));
        return this.expr(k[0]!);
      }
      case 'binary_operator': {
        const op = field(n, 'operator').type;
        if (!BIN_OPS.has(op)) fail(`el operador \`${op}\` no tiene bloque`);
        this.named(n);
        return { kind: 'binop', op: op as BinOp, left: this.expr(field(n, 'left')), right: this.expr(field(n, 'right')) };
      }
      case 'unary_operator': {
        const op = field(n, 'operator').type;
        if (op !== '-' && op !== '+') fail(`el operador \`${op}\` no tiene bloque`);
        this.named(n);
        return { kind: 'unary', op, operand: this.expr(field(n, 'argument')) };
      }
      case 'not_operator':
        this.named(n);
        return { kind: 'not', operand: this.expr(field(n, 'argument')) };
      case 'boolean_operator': {
        const op = field(n, 'operator').type as 'and' | 'or';
        return { kind: 'boolop', op, values: this.flattenBool(n, op) };
      }
      case 'comparison_operator': {
        const operands = this.named(n);
        const ops = n.childrenForFieldName('operators').map((o) => o.text.replace(/\s+/g, ' '));
        if (operands.length < 2 || ops.length !== operands.length - 1) fail();
        const otro = ops.find((o) => !CMP_OPS.has(o));
        if (otro !== undefined) fail(`el operador \`${otro}\` no tiene bloque`);
        return {
          kind: 'compare',
          left: this.expr(operands[0]!),
          ops: ops as CmpOp[],
          rest: operands.slice(1).map((x) => this.expr(x)),
        };
      }
      case 'conditional_expression': {
        const k = this.named(n);
        if (k.length !== 3) fail();
        return { kind: 'ifexp', body: this.expr(k[0]!), test: this.expr(k[1]!), orelse: this.expr(k[2]!) };
      }
      case 'call':
        return this.call(n);
      case 'attribute': {
        this.named(n);
        const obj = field(n, 'object');
        const attr = field(n, 'attribute').text;
        if (obj.type === 'identifier' && MODULES.has(obj.text)) return { kind: 'attribute', module: obj.text as AllowedModule, attr };
        // M23: el atributo de cualquier objeto (`self.x`, `p.nombre`).
        if (NON_EXPR.has(obj.type)) fail(`el atributo \`.${attr}\` de \`${snippet(obj)}\` no tiene bloque`);
        return { kind: 'getattr', object: this.expr(obj), attr };
      }
      case 'subscript':
        return this.subscript(n);
      case 'list':
        return { kind: 'list', items: this.named(n).map((x) => this.expr(x)) };
      case 'list_comprehension':
        return this.listComp(n);
      case 'dictionary': {
        const entries = this.named(n).map((p) => {
          if (p.type !== 'pair') fail('`**` adentro de un diccionario no tiene bloque');
          this.named(p);
          return { key: this.expr(field(p, 'key')), value: this.expr(field(p, 'value')) };
        });
        return { kind: 'dict', entries };
      }
      default:
        fail(genericReason(n));
    }
  }

  /** f-string con campos simples (§1.1); cualquier otra cosa la deja opaca. */
  private fstring(n: Node): Expr {
    const kids = n.children;
    const start = kids[0]!;
    const end = kids[kids.length - 1]!;
    if (end.type !== 'string_end') fail();
    const m = /^([A-Za-z]*)(.*)$/s.exec(start.text)!;
    const parts: FPart[] = [];
    for (const c of kids.slice(1, -1)) {
      if (c.type === 'string_content') {
        const last = parts[parts.length - 1];
        if (last && 'text' in last) last.text += c.text;
        else parts.push({ text: c.text });
      } else if (c.type === 'interpolation') {
        // Solo `{expresión}`: nada de formato (`:.2f`), conversión (`!r`) ni `=`.
        const inner = c.children.filter((x) => x.type !== '{' && x.type !== '}');
        if (inner.length !== 1) fail('este f-string no tiene bloque: los campos van sin formato (`:.2f`), conversión (`!r`) ni `=`');
        const e = inner[0]!;
        // Un campo de varias líneas no se puede reemitir en un f-string de una.
        if (e.text.includes('\n')) fail('este f-string no tiene bloque: un campo ocupa varias líneas');
        parts.push({ field: this.expr(e) });
      } else fail(genericReason(n));
    }
    return { kind: 'fstring', prefix: m[1]!, quote: m[2]!, parts };
  }

  /** `[elt for x in iter if cond]`: un solo `for` y a lo sumo un `if` (M04). */
  private listComp(n: Node): Expr {
    const kids = this.named(n);
    const fors = kids.filter((c) => c.type === 'for_in_clause');
    const ifs = kids.filter((c) => c.type === 'if_clause');
    if (fors.length !== 1) fail('una lista por comprensión con varios `for` no tiene bloque');
    if (ifs.length > 1) fail('una lista por comprensión con varios `if` no tiene bloque');
    const f = fors[0]!;
    if (f.children.some((c) => c.type === 'async')) fail('`async for` no tiene bloque');
    this.named(f);
    const left = field(f, 'left');
    let targets: string[];
    if (left.type === 'identifier') targets = [left.text];
    else if (left.type === 'pattern_list' && this.named(left).every((x) => x.type === 'identifier')) {
      targets = this.named(left).map((x) => x.text);
    } else fail('solo tienen bloque las variables del `for` que son nombres');
    const right = f.childrenForFieldName('right');
    if (right.length !== 1 || NON_EXPR.has(right[0]!.type)) fail('recorrer una tupla sin paréntesis (`for x in a, b`) no tiene bloque');
    const cond = ifs[0] ? this.named(ifs[0])[0] : undefined;
    return {
      kind: 'listcomp',
      elt: this.expr(field(n, 'body')),
      targets,
      iter: this.expr(right[0]!),
      cond: cond ? this.expr(cond) : null,
    };
  }

  private flattenBool(n: Node, op: string): Expr[] {
    this.named(n);
    const out: Expr[] = [];
    for (const side of [field(n, 'left'), field(n, 'right')]) {
      if (side.type === 'boolean_operator' && field(side, 'operator').type === op) {
        out.push(...this.flattenBool(side, op));
      } else out.push(this.expr(side));
    }
    return out;
  }

  private call(n: Node): Expr {
    this.named(n);
    const fn = field(n, 'function');
    const argList = field(n, 'arguments');
    if (argList.type !== 'argument_list') fail('las expresiones generadoras no tienen bloque');
    const args: Expr[] = [];
    const kwargs: Kwarg[] = [];
    let callee: string | null = null;
    if (fn.type === 'identifier') callee = fn.text;
    else if (fn.type === 'attribute') {
      const obj = field(fn, 'object');
      const attr = field(fn, 'attribute').text;
      if (obj.type === 'identifier' && MODULES.has(obj.text)) callee = `${obj.text}.${attr}`;
      else {
        this.named(fn);
        const object = this.expr(obj);
        for (const a of this.named(argList)) {
          if (a.type === 'keyword_argument') fail(`los argumentos por nombre en un método (\`.${attr}(${field(a, 'name').text}=…)\`) no tienen bloque`);
          args.push(this.expr(a));
        }
        return { kind: 'method', object, method: attr, args };
      }
    } else fail(`llamar a \`${snippet(fn)}\` no tiene bloque: solo funciones por su nombre`);
    for (const a of this.named(argList)) {
      if (a.type === 'keyword_argument') {
        const name = field(a, 'name').text;
        // Uno repetido es un error de CPython, y en el bloque serían dos entradas iguales.
        if (kwargs.some((k) => k.name === name)) fail(`el argumento \`${name}=\` está repetido`);
        if (!CALL_KWARGS.get(callee)?.includes(name)) fail(`el argumento \`${name}=\` no tiene bloque en \`${callee}()\``);
        this.named(a);
        kwargs.push({ name, value: this.expr(field(a, 'value')) });
      } else {
        if (kwargs.length) fail('un argumento sin nombre después de uno con nombre no tiene bloque');
        args.push(this.expr(a));
      }
    }
    return { kind: 'call', callee, args, kwargs };
  }

  private subscript(n: Node): Expr {
    this.named(n);
    const subs = n.childrenForFieldName('subscript').filter((c) => c.type !== 'comment');
    if (subs.length !== 1) fail('el subíndice con varias partes (`a[i, j]`) no tiene bloque');
    const value = this.expr(field(n, 'value'));
    const s = subs[0]!;
    if (s.type !== 'slice') return { kind: 'subscript', value, index: this.expr(s) };
    let lower: Expr | null = null;
    let upper: Expr | null = null;
    let colons = 0;
    for (const c of s.children) {
      if (c.type === ':') colons++;
      else if (c.type === 'comment') this.inner.push(c.text.trimEnd());
      else if (colons === 0) lower = this.expr(c);
      else if (colons === 1) upper = this.expr(c);
      else fail('el slice con paso (`a[::2]`) no tiene bloque');
    }
    if (colons !== 1) fail('el slice con paso (`a[::2]`) no tiene bloque');
    return { kind: 'slice', value, lower, upper };
  }
}

/**
 * `...` como única sentencia (sin contar comentarios) ≡ cuerpo vacío
 * (SPEC §2.5). `G` lo vuelve a emitir para cualquier cuerpo sin sentencias.
 */
function dropLoneEllipsis(body: Stmt[]) {
  const real = body.filter(isCode);
  const e = real[0];
  if (
    real.length === 1 &&
    e!.kind === 'expr' &&
    e!.value.kind === 'opaque' &&
    e!.value.text === '...' &&
    e!.trailing === undefined &&
    e!.inner === undefined
  ) {
    body.splice(body.indexOf(e!), 1);
  }
}

function field(n: Node, name: string): Node {
  return n.childForFieldName(name) ?? fail();
}

function rangeOf(n: Node): Range {
  return { from: n.startIndex, to: n.endIndex };
}

function withHeader(b: StmtBody, header: string | undefined): StmtBody {
  return header === undefined ? b : Object.assign(b, { trailing: header });
}

export function toBlocks(
  tree: Tree,
  text: string,
  newId: IdGen = defaultIdGen(),
  snippet?: SnippetParser,
  cache?: StmtCache,
): ToBlocksResult {
  cache?.begin();
  const conv = new Converter(text, newId, snippet, cache);
  const body = conv.body(tree.rootNode.namedChildren, [], [], true);
  cache?.end();
  const issues = extraSyntaxIssues(tree, text);
  const errors = [...conv.errors, ...issues.map((i) => i.range)].sort((a, b) => a.from - b.from);
  return { module: { body }, errors, divergences: conv.divergences, issues };
}
