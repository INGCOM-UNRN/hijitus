/**
 * Errores de sintaxis que tree-sitter-python acepta pero CPython rechaza
 * (encontrados por la prueba de conformidad, SPEC §2.1, §6.3). Son justo
 * los errores de sangría típicos de primer año, así que se detectan aparte
 * para que el editor los marque mientras se escribe (§2.5), sin esperar a
 * CPython.
 *
 * - Sangría: replica la lógica del tokenizador de CPython (pila de niveles,
 *   tabs a múltiplos de 8 y chequeo de consistencia con tab = 1).
 * - `print "x"` / `exec "x"` de Python 2 (Tree-sitter los acepta como
 *   sentencias propias).
 * - Enteros decimales con ceros a la izquierda (`012`).
 */
import type { Node, Tree } from 'web-tree-sitter';
import { allStmts, type Module, type Range } from './model.js';

export interface SyntaxIssue {
  range: Range;
  message: string;
}

export interface LogicalLine {
  /** Índice del primer carácter de la línea física donde empieza. */
  start: number;
  /** Fin de la primera línea física (para el rango del error). */
  firstLineEnd: number;
  indent: string;
  /** ¿Termina en `:` fuera de paréntesis, strings y comentarios? */
  opensBlock: boolean;
  /** Índice del salto de línea que la termina (o el largo del texto). */
  end: number;
}

/** Líneas lógicas no vacías (ni solo comentario), como las ve el tokenizador. */
export function logicalLines(text: string): LogicalLine[] {
  const out: LogicalLine[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const lineStart = i;
    while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\f')) i++;
    const indent = text.slice(lineStart, i);
    if (i >= n) break;
    if (text[i] === '\n' || text[i] === '\r' || text[i] === '#') {
      // Línea en blanco o solo comentario: no cuenta para la sangría.
      while (i < n && text[i] !== '\n') i++;
      i++;
      continue;
    }
    let depth = 0;
    let last = '';
    let firstLineEnd = -1;
    for (; i < n; i++) {
      const ch = text[i]!;
      if (ch === '#') {
        while (i < n && text[i] !== '\n') i++;
        i--;
        continue;
      }
      if (ch === '\\' && text[i + 1] === '\n') {
        if (firstLineEnd < 0) firstLineEnd = i + 1;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const q = text.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
        i += q.length;
        while (i < n && !text.startsWith(q, i)) {
          if (text[i] === '\\') i++;
          else if (q.length === 1 && text[i] === '\n') break;
          else if (text[i] === '\n' && firstLineEnd < 0) firstLineEnd = i;
          i++;
        }
        i += q.length - 1;
        last = 's';
        continue;
      }
      if (ch === '\n') {
        if (firstLineEnd < 0) firstLineEnd = i;
        if (depth === 0) break;
        continue;
      }
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      if (ch !== ' ' && ch !== '\t' && ch !== '\r') last = ch;
    }
    if (firstLineEnd < 0) firstLineEnd = Math.min(i, n);
    out.push({ start: lineStart, firstLineEnd, indent, opensBlock: last === ':' && depth === 0, end: Math.min(i, n) });
    i++;
  }
  return out;
}

/** Columna con tabs a múltiplos de `size`, como el tokenizador de CPython. */
export function col(indent: string, size: number): number {
  let c = 0;
  for (const ch of indent) c = ch === '\t' ? (Math.floor(c / size) + 1) * size : c + 1;
  return c;
}

export function indentationIssues(text: string): SyntaxIssue[] {
  const issues: SyntaxIssue[] = [];
  const stack: [number, number][] = [[0, 0]];
  const lines = logicalLines(text);
  let prev: LogicalLine | null = null;
  for (const l of lines) {
    const range = { from: l.start, to: l.firstLineEnd };
    const c8 = col(l.indent, 8);
    const c1 = col(l.indent, 1);
    const [t8, t1] = stack[stack.length - 1]!;
    if (c8 > t8) {
      if (!prev?.opensBlock) {
        issues.push({ range, message: 'Sangría inesperada: esta línea no debería estar más adentro que la anterior.' });
        break;
      }
      if (c1 <= t1) {
        issues.push({ range, message: 'Se mezclan tabulaciones y espacios en la sangría.' });
        break;
      }
      stack.push([c8, c1]);
    } else {
      if (prev?.opensBlock) {
        issues.push({ range, message: 'Falta el bloque: después de una línea que termina en «:» la siguiente va más adentro.' });
        break;
      }
      while (stack.length > 1 && stack[stack.length - 1]![0] > c8) stack.pop();
      const [s8, s1] = stack[stack.length - 1]!;
      if (s8 !== c8) {
        issues.push({ range, message: 'La sangría no coincide con ningún nivel anterior.' });
        break;
      }
      if (s1 !== c1) {
        issues.push({ range, message: 'Se mezclan tabulaciones y espacios en la sangría.' });
        break;
      }
    }
    prev = l;
  }
  if (prev?.opensBlock && issues.length === 0) {
    issues.push({
      range: { from: prev.start, to: prev.firstLineEnd },
      message: 'Falta el bloque: después de una línea que termina en «:» tiene que haber al menos una sentencia más adentro.',
    });
  }
  return issues;
}

function nodeIssues(root: Node, text: string): SyntaxIssue[] {
  const out: SyntaxIssue[] = [];
  // Filtro previo sobre el texto: recorrer el árbol entero en cada sincronización
  // es caro (§6.1) y estos casos son raros. Un falso positivo solo hace el recorrido.
  const maybePrint = /\b(?:print|exec)[ \t]+[^ \t(=.,)\]\n#]/.test(text);
  const maybeZero = /(?:^|[^\w.])0[0-9_]*[1-9]/.test(text);
  if (!maybePrint && !maybeZero) return out;
  for (const n of maybePrint ? root.descendantsOfType(['print_statement', 'exec_statement']) : []) {
    out.push({
      range: { from: n.startIndex, to: n.endIndex },
      message: `En Python 3, ${n.type === 'print_statement' ? 'print' : 'exec'} es una función: van paréntesis, por ejemplo print("hola").`,
    });
  }
  for (const n of maybeZero ? root.descendantsOfType('integer') : []) {
    if (/^0[0-9_]*[1-9]/.test(n.text)) {
      out.push({
        range: { from: n.startIndex, to: n.endIndex },
        message: 'Un número entero no puede empezar con 0 (salvo el 0 mismo).',
      });
    }
  }
  return out;
}

/** Errores de sintaxis que Tree-sitter no marca, en orden de aparición. */
export function extraSyntaxIssues(tree: Tree, text: string): SyntaxIssue[] {
  return [...indentationIssues(text), ...nodeIssues(tree.rootNode, text)].sort((a, b) => a.range.from - b.range.from);
}

// ------------------------------------------------------------------ avisos estáticos suaves (M139)

export type SoftWarningKind = 'unused-var' | 'unreachable' | 'shadow-builtin';

export interface SoftWarning {
  kind: SoftWarningKind;
  range: Range;
  message: string;
  name?: string;
  stmtId?: string;
}

/** Builtins frecuentes de Python que no conviene tapar con variables o funciones propias. */
export const SHADOWED_BUILTINS = new Set([
  'abs',
  'all',
  'any',
  'bool',
  'chr',
  'dict',
  'dir',
  'enumerate',
  'filter',
  'float',
  'id',
  'input',
  'int',
  'len',
  'list',
  'map',
  'max',
  'min',
  'next',
  'open',
  'ord',
  'pow',
  'print',
  'range',
  'reversed',
  'round',
  'set',
  'slice',
  'sorted',
  'str',
  'sum',
  'tuple',
  'type',
  'zip',
]);

const TERMINATORS = new Set(['return_statement', 'break_statement', 'continue_statement', 'raise_statement']);
const TERMINATOR_LABEL: Record<string, string> = {
  return_statement: 'return',
  break_statement: 'break',
  continue_statement: 'continue',
  raise_statement: 'raise',
};

/** Extrae los nodos `identifier` que se ligan en un patrón destino (asignación, `for`, `as`). */
function collectTargetIds(node: Node | null, out: Node[]): void {
  if (!node) return;
  switch (node.type) {
    case 'identifier':
      out.push(node);
      return;
    case 'pattern_list':
    case 'tuple_pattern':
    case 'list_pattern':
    case 'parenthesized_expression':
    case 'list_splat_pattern':
    case 'typed_parameter':
    case 'default_parameter':
    case 'typed_default_parameter':
      for (const c of node.namedChildren) {
        if (node.type === 'typed_parameter' && c === node.childForFieldName('type')) continue;
        if ((node.type === 'default_parameter' || node.type === 'typed_default_parameter') && c === node.childForFieldName('value')) continue;
        if (node.type === 'typed_default_parameter' && c === node.childForFieldName('type')) continue;
        collectTargetIds(c, out);
      }
      return;
    case 'as_pattern_target':
      collectTargetIds(node.namedChildren[0] ?? null, out);
      return;
    default:
      return;
  }
}

interface ScopeRecord {
  node: Node;
  isModule: boolean;
  /** Primera asignación de cada variable local (para `unused-var`). */
  assigned: Map<string, Node>;
  /** Nombres declarados `global` o `nonlocal` en este ámbito. */
  nonLocal: Set<string>;
  /** Nombres leídos en este ámbito o en ámbitos hijos. */
  reads: Set<string>;
  children: ScopeRecord[];
}

function isReadIdentifier(id: Node): boolean {
  const p = id.parent;
  if (!p) return true;
  if (p.type === 'attribute' && p.childForFieldName('attribute')?.id === id.id) return false;
  if (p.type === 'keyword_argument' && p.childForFieldName('name')?.id === id.id) return false;
  if ((p.type === 'function_definition' || p.type === 'class_definition') && p.childForFieldName('name')?.id === id.id) return false;
  if (p.type === 'dotted_name' || p.type === 'aliased_import') return false;
  if (p.type === 'global_statement' || p.type === 'nonlocal_statement') return false;
  if (p.type === 'except_clause' && p.namedChildren.some((c) => c.id === id.id && c.previousSibling?.text === 'as')) return false;
  if (p.type === 'parameters' || p.type === 'default_parameter' || p.type === 'typed_parameter' || p.type === 'typed_default_parameter' || p.type === 'list_splat_pattern' || p.type === 'dictionary_splat_pattern') {
    if (p.childForFieldName('value')?.id === id.id || p.childForFieldName('type')?.id === id.id) return true;
    return false;
  }
  return true;
}

/**
 * Avisos estáticos suaves (M139): no impiden ejecutar.
 * Detecta código inalcanzable, sombreado de builtins y variables asignadas sin usar.
 */
export function softLint(tree: Tree, _text: string, model?: Module): SoftWarning[] {
  const out: SoftWarning[] = [];
  const root = tree.rootNode;
  if (root.hasError) return out;

  const targetIdSet = new Set<number>();
  const shadowSeen = new Set<number>();

  const noteShadow = (id: Node) => {
    if (shadowSeen.has(id.id)) return;
    if (!SHADOWED_BUILTINS.has(id.text)) return;
    shadowSeen.add(id.id);
    out.push({
      kind: 'shadow-builtin',
      range: { from: id.startIndex, to: id.endIndex },
      name: id.text,
      message: `«${id.text}» oculta una función incorporada de Python. Conviene usar otro nombre.`,
    });
  };

  // 1) Código inalcanzable en bloques y módulo.
  const checkBlock = (container: Node) => {
    let term: string | null = null;
    for (const child of container.namedChildren) {
      if (child.type === 'comment') continue;
      if (term) {
        out.push({
          kind: 'unreachable',
          range: { from: child.startIndex, to: child.endIndex },
          message: `Código inalcanzable: esta sentencia está después de «${term}» y nunca se va a ejecutar.`,
        });
        continue;
      }
      if (TERMINATORS.has(child.type)) term = TERMINATOR_LABEL[child.type] ?? child.type;
    }
  };

  // 2) Recorrido de ámbitos para sombreado de builtins y variables asignadas sin leer.
  const makeScope = (node: Node, isModule: boolean): ScopeRecord => ({
    node,
    isModule,
    assigned: new Map(),
    nonLocal: new Set(),
    reads: new Set(),
    children: [],
  });

  const rootScope = makeScope(root, true);

  const walk = (node: Node, scope: ScopeRecord) => {
    if (node.type === 'module' || node.type === 'block') checkBlock(node);

    if (node.type === 'function_definition') {
      const nameNode = node.childForFieldName('name');
      if (nameNode) noteShadow(nameNode);
      const childScope = makeScope(node, false);
      scope.children.push(childScope);
      const params = node.childForFieldName('parameters');
      if (params) {
        const paramIds: Node[] = [];
        for (const p of params.namedChildren) collectTargetIds(p, paramIds);
        for (const pid of paramIds) {
          targetIdSet.add(pid.id);
          noteShadow(pid);
        }
        // Valores por defecto y anotaciones de parámetros se evalúan en el ámbito externo.
        for (const p of params.namedChildren) {
          const val = p.childForFieldName('value');
          if (val) walk(val, scope);
          const tp = p.childForFieldName('type');
          if (tp) walk(tp, scope);
        }
      }
      const ret = node.childForFieldName('return_type');
      if (ret) walk(ret, scope);
      const body = node.childForFieldName('body');
      if (body) walk(body, childScope);
      return;
    }

    if (node.type === 'class_definition') {
      const nameNode = node.childForFieldName('name');
      if (nameNode) noteShadow(nameNode);
      const supers = node.childForFieldName('superclasses');
      if (supers) walk(supers, scope);
      const body = node.childForFieldName('body');
      if (body) {
        // En el cuerpo de una clase las definiciones son atributos de clase, no variables sueltas.
        const classScope = makeScope(node, false);
        scope.children.push(classScope);
        walk(body, classScope);
      }
      return;
    }

    if (node.type === 'global_statement' || node.type === 'nonlocal_statement') {
      for (const c of node.namedChildren) {
        if (c.type === 'identifier') scope.nonLocal.add(c.text);
      }
      return;
    }

    if (node.type === 'assignment') {
      const left = node.childForFieldName('left');
      const right = node.childForFieldName('right');
      const tp = node.childForFieldName('type');
      const ids: Node[] = [];
      collectTargetIds(left, ids);
      for (const id of ids) {
        targetIdSet.add(id.id);
        noteShadow(id);
        if (!scope.assigned.has(id.text)) scope.assigned.set(id.text, id);
      }
      if (tp) walk(tp, scope);
      if (right) walk(right, scope);
      // Si el lado izquierdo tiene subscripciones o atributos (ej. a[i] = 1), recorrerlos para lecturas.
      if (left && left.type !== 'identifier') walk(left, scope);
      return;
    }

    if (node.type === 'for_statement') {
      const left = node.childForFieldName('left');
      const right = node.childForFieldName('right');
      const ids: Node[] = [];
      collectTargetIds(left, ids);
      for (const id of ids) {
        targetIdSet.add(id.id);
        noteShadow(id);
        if (!scope.assigned.has(id.text)) scope.assigned.set(id.text, id);
      }
      if (right) walk(right, scope);
      const body = node.childForFieldName('body');
      if (body) walk(body, scope);
      const alt = node.childForFieldName('alternative');
      if (alt) walk(alt, scope);
      return;
    }

    if (node.type === 'as_pattern') {
      const target = node.childForFieldName('alias');
      const ids: Node[] = [];
      collectTargetIds(target, ids);
      for (const id of ids) {
        targetIdSet.add(id.id);
        noteShadow(id);
        if (!scope.assigned.has(id.text)) scope.assigned.set(id.text, id);
      }
      for (const c of node.namedChildren) {
        if (c.id !== target?.id) walk(c, scope);
      }
      return;
    }

    if (node.type === 'identifier' && !targetIdSet.has(node.id) && isReadIdentifier(node)) {
      scope.reads.add(node.text);
      return;
    }

    for (const c of node.namedChildren) walk(c, scope);
  };

  walk(root, rootScope);

  // Propagar lecturas desde ámbitos hijos hacia padres (para cierres y variables de módulo usadas en funciones).
  const collectAllReads = (s: ScopeRecord): Set<string> => {
    const all = new Set(s.reads);
    for (const ch of s.children) {
      for (const r of collectAllReads(ch)) all.add(r);
    }
    return all;
  };

  const emitUnused = (s: ScopeRecord) => {
    // No reportar atributos de clase como variables no usadas.
    if (s.node.type !== 'class_definition') {
      const used = collectAllReads(s);
      for (const [name, idNode] of s.assigned) {
        if (name.startsWith('_')) continue;
        if (s.nonLocal.has(name)) continue;
        // En el módulo, ignorar constantes en MAYÚSCULAS (suelen exportarse o configurarse arriba).
        if (s.isModule && /^[A-Z][A-Z0-9_]*$/.test(name)) continue;
        if (!used.has(name)) {
          out.push({
            kind: 'unused-var',
            range: { from: idNode.startIndex, to: idNode.endIndex },
            name,
            message: `La variable «${name}» se asigna pero nunca se usa.`,
          });
        }
      }
    }
    for (const ch of s.children) emitUnused(ch);
  };

  emitUnused(rootScope);

  // Asociar stmtId si se pasó el modelo.
  if (model) {
    const stmts = allStmts(model.body);
    for (const w of out) {
      let bestId: string | undefined;
      let bestLen = Infinity;
      for (const s of stmts) {
        if (!s.range) continue;
        if (s.range.from <= w.range.from && w.range.to <= s.range.to) {
          const len = s.range.to - s.range.from;
          if (len < bestLen) {
            bestLen = len;
            bestId = s.id;
          }
        }
      }
      if (bestId) w.stmtId = bestId;
    }
  }

  return out.sort((a, b) => a.range.from - b.range.from);
}

// ------------------------------------------------------------------ correcciones rápidas (M140)

export interface QuickFix {
  id: string;
  title: string;
  changes: { from: number; to: number; insert: string }[];
}

const CLOSER: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const OPENER_OF: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Parte de código de una línea física (antes de un `#` fuera de strings) y sus delimitadores abiertos. */
function scanLineCode(line: string): {
  codeEnd: number;
  unclosed: string[];
  bareAssignAt: number | null;
} {
  const stack: string[] = [];
  let codeEnd = line.length;
  let bareAssignAt: number | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '#') {
      codeEnd = i;
      break;
    }
    if (ch === '"' || ch === "'") {
      const q = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      i += q.length;
      while (i < line.length && !line.startsWith(q, i)) {
        if (line[i] === '\\') i++;
        i++;
      }
      i += q.length - 1;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push(ch);
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.length && stack[stack.length - 1] === OPENER_OF[ch]) stack.pop();
      continue;
    }
    if (ch === '=' && stack.length === 0 && bareAssignAt === null) {
      const prev = line[i - 1] ?? '';
      const next = line[i + 1] ?? '';
      if (next !== '=' && !'=!<>:+-*/%&|^~'.includes(prev)) bareAssignAt = i;
    }
  }
  while (codeEnd > 0 && (line[codeEnd - 1] === ' ' || line[codeEnd - 1] === '\t' || line[codeEnd - 1] === '\r')) codeEnd--;
  return { codeEnd, unclosed: stack, bareAssignAt };
}

/**
 * Propone correcciones rápidas mecánicas (M140) para la línea donde está `pos`:
 * - falta `:` al final de cabecera (`if`, `for`, `while`, `def`, etc.);
 * - `=` en vez de `==` en condición (`if`/`elif`/`while`);
 * - paréntesis/corchete/llave sin cerrar al final de la línea;
 * - renombrar un builtin sombreado (`shadow-builtin`).
 */
export function quickFixesAt(text: string, pos: number, warnings: readonly SoftWarning[] = []): QuickFix[] {
  const out: QuickFix[] = [];
  const safePos = Math.max(0, Math.min(pos, text.length));
  const lineStart = text.lastIndexOf('\n', safePos - 1) + 1;
  const nextNl = text.indexOf('\n', safePos);
  const lineEnd = nextNl < 0 ? text.length : nextNl;
  const line = text.slice(lineStart, lineEnd);
  const { codeEnd, unclosed, bareAssignAt } = scanLineCode(line);
  const code = line.slice(0, codeEnd);

  // 1) Paréntesis / corchete / llave sin cerrar en la línea.
  if (unclosed.length > 0) {
    const closing = [...unclosed]
      .reverse()
      .map((o) => CLOSER[o]!)
      .join('');
    out.push({
      id: 'close-delim',
      title: `Cerrar «${closing}» al final de la línea`,
      changes: [{ from: lineStart + codeEnd, to: lineStart + codeEnd, insert: closing }],
    });
  }

  // 2) `=` en vez de `==` en condición `if` / `elif` / `while`.
  if (/^[ \t]*(?:if|elif|while)\b/.test(code) && bareAssignAt !== null) {
    out.push({
      id: 'assign-to-eq',
      title: 'Cambiar «=» por «==» en la condición',
      changes: [{ from: lineStart + bareAssignAt, to: lineStart + bareAssignAt + 1, insert: '==' }],
    });
  }

  // 3) Falta `:` al final de cabecera de bloque.
  if (
    unclosed.length === 0 &&
    /^[ \t]*(?:if|elif|else|for|while|def|class|try|except|finally|with)\b/.test(code) &&
    !code.endsWith(':') &&
    !code.endsWith('\\')
  ) {
    out.push({
      id: 'add-colon',
      title: 'Agregar «:» al final de la línea',
      changes: [{ from: lineStart + codeEnd, to: lineStart + codeEnd, insert: ':' }],
    });
  }

  // 4) Renombrar builtin sombreado en la línea.
  const shadow = warnings.find((w) => w.kind === 'shadow-builtin' && w.name && w.range.from >= lineStart && w.range.to <= lineEnd);
  if (shadow?.name) {
    const oldName = shadow.name;
    let fresh = `mi_${oldName}`;
    let n = 2;
    while (new RegExp(`\\b${fresh}\\b`).test(text)) fresh = `mi_${oldName}_${n++}`;
    out.push({
      id: `rename-builtin:${oldName}:${fresh}`,
      title: `Renombrar «${oldName}» a «${fresh}»`,
      changes: [{ from: shadow.range.from, to: shadow.range.to, insert: fresh }],
    });
  }

  return out;
}
