import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PyParser } from '../src/sync/parser.js';
import { toBlocks } from '../src/sync/toBlocks.js';
import type { Module } from '../src/sync/model.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let parser: Promise<PyParser> | null = null;
export function getParser(): Promise<PyParser> {
  parser ??= PyParser.create({
    grammar: path.join(root, 'node_modules/tree-sitter-python/tree-sitter-python.wasm'),
  });
  return parser;
}

export interface Judgement {
  ok: boolean;
  ast: string | null;
  comments: string[];
  error: string | null;
}

/** Juez CPython (SPEC §1.2): AST sin posiciones + lista de comentarios. */
export function judge(sources: string[]): Judgement[] {
  const out = execFileSync('python3', ['-I', path.join(root, 'tools/pyequiv.py')], {
    input: JSON.stringify(sources),
    maxBuffer: 256 * 1024 * 1024,
  });
  return JSON.parse(out.toString('utf8')) as Judgement[];
}

export function loadCorpus(): { name: string; src: string }[] {
  const dir = path.join(root, 'test/corpus');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.py'))
    .sort()
    .map((name) => ({ name, src: readFileSync(path.join(dir, name), 'utf8') }));
}

export async function blocksOf(src: string): Promise<Module> {
  const p = await getParser();
  return toBlocks(p.parse(src), src, undefined, (code) => p.parse(code)).module;
}

/** Estructura del modelo sin IDs ni rangos (contrato 2 de SPEC §1.2). */
export function structure(m: Module): unknown {
  return JSON.parse(JSON.stringify(m, (k, v) => (k === 'id' || k === 'range' ? undefined : v)));
}
