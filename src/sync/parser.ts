/**
 * Único parser de sincronización: Tree-sitter-python en WASM (SPEC §2.1).
 * No depende de Pyodide.
 */
import { Language, Parser, type Tree } from 'web-tree-sitter';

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

  /** Parsea `text`; con `previous` (ya editado con `tree.edit`) el parseo es incremental. */
  parse(text: string, previous?: Tree): Tree {
    const tree = this.parser.parse(text, previous ?? null);
    if (!tree) throw new Error('Tree-sitter no devolvió un árbol');
    return tree;
  }
}
