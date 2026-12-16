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
  /** Cualquier método sin argumentos por nombre: `xs.append(1)`, `s.lower()`, `t.forward(10)` (M04). */
  | { kind: 'method'; object: Expr; method: string; args: Expr[] }
  /** Atributo de módulo permitido, p. ej. `math.pi`. */
  | { kind: 'attribute'; module: AllowedModule; attr: string }
  /** Atributo de un objeto: `self.x`, `p.nombre` (M23). */
  | { kind: 'getattr'; object: Expr; attr: string }
  | { kind: 'subscript'; value: Expr; index: Expr }
  | { kind: 'slice'; value: Expr; lower: Expr | null; upper: Expr | null }
  | { kind: 'list'; items: Expr[] }
  | { kind: 'dict'; entries: { key: Expr; value: Expr }[] }
  /** Operador ternario `body if test else orelse` (v2, §1.1). */
  | { kind: 'ifexp'; body: Expr; test: Expr; orelse: Expr }
  /** Solo como valor de `return a, b` o del lado derecho de un unpacking. */
  | { kind: 'tuple'; items: Expr[] }
  /**
   * f-string cuyos campos son expresiones sin formato, conversión ni `=`
   * (§1.1, ampliado en M04). Las partes de texto guardan el contenido crudo
   * del literal (con sus escapes y `{{`/`}}`).
   */
  | { kind: 'fstring'; prefix: string; quote: string; parts: FPart[] }
  /**
   * Lista por comprensión con un solo `for` y a lo sumo un `if` (M04):
   * `[elt for targets in iter if cond]`. Sus variables son de su propio ámbito.
   */
  | { kind: 'listcomp'; elt: Expr; targets: string[]; iter: Expr; cond: Expr | null }
  /** Expresión fuera del subconjunto: texto fuente literal (SPEC §1.3). */
  /** `why`: por qué no tiene bloque (M05), para el tooltip. */
  | { kind: 'opaque'; text: string; why?: string };

export type FPart = { text: string } | { field: Expr };

export type BinOp = '+' | '-' | '*' | '/' | '//' | '%' | '**';
export type CmpOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'not in' | 'is' | 'is not';
export type AugOp = '+=' | '-=' | '*=' | '/=' | '//=' | '%=' | '**=';
export type AllowedModule = 'math' | 'random' | 'lienzo' | 'turtle';
/** Métodos que ofrece el menú del bloque (el bloque acepta cualquier otro). */
export const COMMON_METHODS = [
  'append', 'pop', 'insert', 'remove', 'index', 'count', 'sort', 'reverse', 'extend',
  'keys', 'values', 'items', 'get',
  'lower', 'upper', 'strip', 'split', 'join', 'replace', 'startswith', 'endswith', 'find', 'isdigit',
] as const;
export interface Kwarg {
  /** Uno de los de `CALL_KWARGS` para la función llamada. */
  name: string;
  value: Expr;
}

/**
 * Argumentos por nombre con bloque propio, por función (§1.1). Una llamada
 * con otro argumento por nombre va a bloque opaco. El orden es el del menú
 * del bloque; el del texto se conserva tal cual.
 */
export const CALL_KWARGS: ReadonlyMap<string, readonly string[]> = new Map([
  ['print', ['sep', 'end']],
  ['lienzo.linea', ['color', 'grosor']],
  ['lienzo.rect', ['color', 'relleno']],
  ['lienzo.circulo', ['color', 'relleno']],
  ['lienzo.texto', ['color', 'tamaño']],
  ['turtle.circle', ['extent', 'steps']],
  ['turtle.write', ['move', 'align', 'font']],
]);

/** Destino de asignación: nombre, `a[i]` o `d[k]`, o (M23) un atributo, `self.x`. */
export type Target =
  | { kind: 'name'; name: string }
  | { kind: 'subscript'; value: Expr; index: Expr }
  | { kind: 'getattr'; object: Expr; attr: string };

export type StmtBody =
  | { kind: 'expr'; value: Expr }
  /** `targets.length > 1` es unpacking de nombres simples: `a, b = b, a`. */
  | { kind: 'assign'; targets: Target[]; value: Expr }
  | { kind: 'aug_assign'; target: Target; op: AugOp; value: Expr }
  | { kind: 'if'; clauses: { test: Expr; body: Stmt[]; headerComment?: string }[]; orelse: Stmt[] | null; elseComment?: string }
  | { kind: 'while'; test: Expr; body: Stmt[] }
  /**
   * try/except/else/finally (v2, §1.1). Un manejador sin tipo es `except:`;
   * `name` es el de `except T as name`. Python exige al menos un except o un
   * finally.
   */
  | {
      kind: 'try';
      body: Stmt[];
      handlers: Handler[];
      orelse: Stmt[] | null;
      finalbody: Stmt[] | null;
      elseComment?: string;
      finallyComment?: string;
    }
  | { kind: 'for'; targets: string[]; iter: Expr; body: Stmt[] }
  /**
   * `defaults[i]` es el valor por defecto del parámetro `params[i]`, o null
   * (v2, §1.1). Como en Python, los que tienen valor van al final.
   */
  | { kind: 'def'; name: string; params: string[]; defaults: (Expr | null)[]; doc: string | null; body: Stmt[] }
  /**
   * Clase simple (M23): a lo sumo una base que es un nombre, y su docstring
   * aparte, como en `def`. Los métodos son los `def` de su cuerpo.
   */
  | { kind: 'class'; name: string; base: string | null; doc: string | null; body: Stmt[] }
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
  | { kind: 'opaque'; lines: string[]; verbatim: boolean[]; why?: string }
  /**
   * Borrador (SPEC §2.5): código que existe en el lienzo pero no se ejecuta.
   * En el texto es un tramo de líneas `# [borrador] <código>`; `lines` es el
   * código sin el prefijo, con su sangría relativa. `body` es ese código
   * interpretado como sentencias (bloques deshabilitados) y `value`, si no es
   * nulo, es un bloque de valor suelto en el lienzo (solo a nivel de módulo).
   */
  | { kind: 'draft'; lines: string[]; body: Stmt[]; value: Expr | null };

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

/** ¿Es código para Python? (comentarios y borradores no lo son). */
export function isCode(s: Stmt): boolean {
  return s.kind !== 'comment' && s.kind !== 'draft';
}

export interface Handler {
  type: Expr | null;
  name: string | null;
  body: Stmt[];
  headerComment?: string;
}

/** Cuerpos anidados de una sentencia compuesta, en orden de texto. */
export function childBodies(s: Stmt): Stmt[][] {
  switch (s.kind) {
    case 'if':
      return [...s.clauses.map((c) => c.body), ...(s.orelse ? [s.orelse] : [])];
    case 'try':
      return [s.body, ...s.handlers.map((h) => h.body), ...(s.orelse ? [s.orelse] : []), ...(s.finalbody ? [s.finalbody] : [])];
    case 'while':
    case 'for':
    case 'def':
    case 'class':
      return [s.body];
    default:
      return [];
  }
}

/**
 * Todas las sentencias en preorden, en un arreglo. Es el camino rápido de
 * `walkStmts` cuando no hace falta la profundidad (se usa en cada
 * sincronización, SPEC §6.1).
 */
export function allStmts(body: Stmt[], out: Stmt[] = []): Stmt[] {
  for (const s of body) {
    out.push(s);
    if (s.kind === 'if' || s.kind === 'try' || s.kind === 'while' || s.kind === 'for' || s.kind === 'def' || s.kind === 'class')
      for (const b of childBodies(s)) allStmts(b, out);
  }
  return out;
}

/** Recorre todas las sentencias en preorden. */
export function* walkStmts(body: Stmt[], depth = 0): Generator<{ stmt: Stmt; depth: number }> {
  for (const s of body) {
    yield { stmt: s, depth };
    for (const b of childBodies(s)) yield* walkStmts(b, depth + 1);
  }
}

/**
 * IDs de las sentencias de un borrador, derivados del suyo: la primera lleva
 * el ID del borrador y las demás `<id>^<n>` en preorden. Así los bloques
 * deshabilitados conservan su ID entre parseos.
 */
export function deriveDraftIds(d: Stmt & { kind: 'draft' }, body: Stmt[] = d.body) {
  let k = 0;
  const visit = (b: Stmt[]) =>
    b.forEach((s) => {
      s.id = k++ === 0 ? d.id : `${d.id}^${k}`;
      childBodies(s).forEach(visit);
      // Un borrador anidado (p. ej. en un `def` deshabilitado) deriva los
      // suyos de su propio ID, como hace `expandDraft` al dibujarlo.
      if (s.kind === 'draft') deriveDraftIds(s);
    });
  visit(body);
}

/** ¿Hace falta una línea en blanco entre `prev` y `s` para que no se fundan en un borrador? */
export function draftSeparator(prev: Stmt | null | undefined, s: Stmt): boolean {
  return prev?.kind === 'draft' && s.kind === 'draft' && !s.blankBefore;
}
