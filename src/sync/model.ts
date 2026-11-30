/**
 * Modelo de bloques independiente de Blockly (SPEC §1.4).
 *
 * Es la representación intermedia entre el árbol de Tree-sitter (`B`) y el
 * texto canónico (`G`). La vista de Blockly se construye a partir de este
 * modelo; nunca al revés como fuente de verdad (SPEC §2).
 */

/** Rango en el texto, en unidades UTF-16 (alineado con CodeMirror 6). */
export interface Range {
  from: number;
  to: number;
}

export type Expr =
  | { kind: 'number'; raw: string }
  | { kind: 'string'; raw: string }
  | { kind: 'const'; value: 'True' | 'False' | 'None' }
  | { kind: 'name'; name: string }
  /** Hueco de valor vacío; se emite como el centinela `___` (SPEC §2.5). */
  | { kind: 'hole' }
  | { kind: 'binop'; op: BinOp; left: Expr; right: Expr }
  | { kind: 'unary'; op: '-' | '+'; operand: Expr }
  | { kind: 'not'; operand: Expr }
  /** n-ario: `a and b and c`. Un hijo `boolop` anidado proviene de paréntesis explícitos. */
  | { kind: 'boolop'; op: 'and' | 'or'; values: Expr[] }
  /** Comparación encadenada: `ops.length === rest.length`. */
  | { kind: 'compare'; left: Expr; ops: CmpOp[]; rest: Expr[] }
  | { kind: 'call'; callee: string; args: Expr[]; kwargs: Kwarg[] }
  | { kind: 'method'; object: Expr; method: ListDictMethod; args: Expr[] }
  /** Atributo de módulo permitido, p. ej. `math.pi`. */
  | { kind: 'attribute'; module: AllowedModule; attr: string }
  | { kind: 'subscript'; value: Expr; index: Expr }
  | { kind: 'slice'; value: Expr; lower: Expr | null; upper: Expr | null }
  | { kind: 'list'; items: Expr[] }
  | { kind: 'dict'; entries: { key: Expr; value: Expr }[] }
  /** Solo como valor de `return a, b` o del lado derecho de un unpacking. */
  | { kind: 'tuple'; items: Expr[] }
  /** Expresión fuera del subconjunto: texto fuente literal (SPEC §1.3). */
  | { kind: 'opaque'; text: string };

export type BinOp = '+' | '-' | '*' | '/' | '//' | '%' | '**';
export type CmpOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'not in' | 'is' | 'is not';
export type AugOp = '+=' | '-=' | '*=' | '/=' | '//=' | '%=' | '**=';
export type AllowedModule = 'math' | 'random';
export type ListDictMethod = 'append' | 'pop' | 'insert' | 'keys' | 'values' | 'items';
export interface Kwarg {
  name: 'sep' | 'end';
  value: Expr;
}

/** Destino de asignación: nombre, `a[i]` o `d[k]`. */
export type Target = { kind: 'name'; name: string } | { kind: 'subscript'; value: Expr; index: Expr };

export type StmtBody =
  | { kind: 'expr'; value: Expr }
  /** `targets.length > 1` es unpacking de nombres simples: `a, b = b, a`. */
  | { kind: 'assign'; targets: Target[]; value: Expr }
  | { kind: 'aug_assign'; target: Target; op: AugOp; value: Expr }
  | { kind: 'if'; clauses: { test: Expr; body: Stmt[]; headerComment?: string }[]; orelse: Stmt[] | null; elseComment?: string }
  | { kind: 'while'; test: Expr; body: Stmt[] }
  | { kind: 'for'; targets: string[]; iter: Expr; body: Stmt[] }
  | { kind: 'def'; name: string; params: string[]; doc: string | null; body: Stmt[] }
  | { kind: 'return'; value: Expr | null }
  | { kind: 'break' }
  | { kind: 'continue' }
  | { kind: 'pass' }
  | { kind: 'import'; module: AllowedModule }
  /** Comentario en línea propia; `text` incluye el `#`. */
  | { kind: 'comment'; text: string }
  /**
   * Sentencia fuera del subconjunto. `lines[0]` empieza en la columna de la
   * sentencia; las demás líneas están des-sangradas respecto de esa columna,
   * salvo las marcadas en `verbatim` (contenido de strings multilínea), que se
   * reemiten tal cual.
   */
  | { kind: 'opaque'; lines: string[]; verbatim: boolean[] };

export type Stmt = StmtBody & {
  /** ID estable de bloque (SPEC §2.4). */
  id: string;
  /** Comentario al final de la sentencia (o de su cabecera, si es compuesta). */
  trailing?: string;
  /**
   * Comentarios que estaban dentro de una expresión multilínea. `G` los
   * reemite en líneas propias antes de la sentencia, para que la lista de
   * comentarios conserve su orden (SPEC §1.2, §2.3).
   */
  inner?: string[];
  /** Líneas en blanco antes de la sentencia (solo estético, máximo 2). */
  blankBefore?: number;
  /** Rango de la sentencia en el texto del que salió, si salió de un texto. */
  range?: Range;
};

export interface Module {
  body: Stmt[];
}

/** Cuerpos anidados de una sentencia compuesta, en orden de texto. */
export function childBodies(s: Stmt): Stmt[][] {
  switch (s.kind) {
    case 'if':
      return [...s.clauses.map((c) => c.body), ...(s.orelse ? [s.orelse] : [])];
    case 'while':
    case 'for':
    case 'def':
      return [s.body];
    default:
      return [];
  }
}

/** Recorre todas las sentencias en preorden. */
export function* walkStmts(body: Stmt[], depth = 0): Generator<{ stmt: Stmt; depth: number }> {
  for (const s of body) {
    yield { stmt: s, depth };
    for (const b of childBodies(s)) yield* walkStmts(b, depth + 1);
  }
}
