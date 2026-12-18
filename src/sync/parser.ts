/**
 * Único parser de sincronización: Tree-sitter-python en WASM (SPEC §2.1).
 * No depende de Pyodide.
 */
import { Edit, Language, Parser, type Tree } from 'web-tree-sitter';

export interface ParserSources {
  /** Gramática: URL, ruta (Node) o bytes de `tree-sitter-python.wasm`. */
  grammar: string | URL | Uint8Array;
  /** Resuelve la ubicación de `tree-sitter.wasm` (runtime). Opcional en Node. */
  locateRuntime?: (file: string) => string;
}

export class PyParser {
  private constructor(private readonly parser: Parser) {}

  static async create(src: ParserSources): Promise<PyParser> {
    await Parser.init(src.locateRuntime ? { locateFile: src.locateRuntime } : undefined);
    const lang = await Language.load(src.grammar);
    const parser = new Parser();
    parser.setLanguage(lang);
    return new PyParser(parser);
  }

  /**
   * Parsea `text`; con `previous` (ya editado con `tree.edit`) el parseo es
   * incremental. El árbol vive en la memoria del WASM: quien lo pide tiene
   * que liberarlo con `tree.delete()`.
   */
  parse(text: string, previous?: Tree): Tree {
    const tree = this.parser.parse(text, previous ?? null);
    if (!tree) throw new Error('Tree-sitter no devolvió un árbol');
    return tree;
  }

  private last: { text: string; tree: Tree } | null = null;

  /**
   * Parseo incremental del documento (SPEC §2.1): conserva el último árbol, le
   * aplica la edición (diff de prefijo y sufijo común contra el texto
   * anterior) y reparsea reutilizando lo que no cambió. El árbol devuelto
   * pertenece al parser: es válido hasta la próxima llamada (no lo liberes).
   */
  parseIncremental(text: string): Tree {
    const prev = this.last;
    if (prev && prev.text === text) return prev.tree;
    let tree: Tree;
    if (prev) {
      const e = textEdit(prev.text, text);
      prev.tree.edit(new Edit(e));
      tree = this.parse(text, prev.tree);
      prev.tree.delete();
    } else {
      tree = this.parse(text);
    }
    this.last = { text, tree };
    return tree;
  }

  /** Último árbol de `parseIncremental`, si existe (pertenece al parser, no liberar). */
  currentTree(): { text: string; tree: Tree } | null {
    return this.last;
  }
}

interface Point {
  row: number;
  column: number;
}

/** Fila y columna (unidades UTF-16, como web-tree-sitter) de `index` en `text`. */
function pointAt(text: string, index: number): Point {
  let row = 0;
  let lineStart = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) {
    row++;
    lineStart = i + 1;
  }
  return { row, column: index - lineStart };
}

/** Edición de Tree-sitter que lleva de `a` a `b` (un solo tramo: prefijo y sufijo comunes). */
export function textEdit(a: string, b: string) {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return {
    startIndex: start,
    oldEndIndex: endA,
    newEndIndex: endB,
    startPosition: pointAt(a, start),
    oldEndPosition: pointAt(a, endA),
    newEndPosition: pointAt(b, endB),
  };
}
