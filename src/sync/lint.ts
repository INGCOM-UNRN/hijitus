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
import type { Range } from './model.js';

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
