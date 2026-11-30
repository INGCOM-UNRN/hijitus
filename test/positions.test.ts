import { describe, expect, it } from 'vitest';
import { byteColToUtf16 } from '../src/runtime/protocol.js';
import { highlightRange, lineStarts, pyPosToRange, stmtAt } from '../src/runtime/positions.js';
import { blocksOf } from './helpers.js';

const utf8 = (s: string) => new TextEncoder().encode(s).length;

describe('mapa de posiciones (SPEC §4.3)', () => {
  it('bytes UTF-8 → UTF-16 con tildes, ñ y emojis', () => {
    const line = 'señal = "🐍" + lista[ñ]';
    const at = (sub: string) => byteColToUtf16(line, utf8(line.slice(0, line.indexOf(sub))));
    expect(at('"🐍"')).toBe(line.indexOf('"🐍"'));
    expect(at('lista')).toBe(line.indexOf('lista'));
    expect(byteColToUtf16(line, utf8(line))).toBe(line.length);
  });

  it('varias sentencias en una línea: gana la que contiene la columna', async () => {
    const src = 'a = 1; b = 2\nif a:\n    c = a + b\n';
    const m = await blocksOf(src);
    const starts = lineStarts(src);
    const r = pyPosToRange(src, starts, { line: 1, endLine: 1, col: 11, endCol: 12 });
    expect(src.slice(r.from, r.to)).toBe('2');
    const s = stmtAt(m, r.from)!;
    expect(s.kind === 'assign' && s.targets[0]!.kind === 'name' && s.targets[0]!.name).toBe('b');
    // Dentro del cuerpo, la más interna.
    const inner = stmtAt(m, pyPosToRange(src, starts, { line: 3, endLine: 3, col: 8, endCol: 9 }).from)!;
    expect(inner.kind).toBe('assign');
  });

  it('una sentencia compuesta se resalta solo en su cabecera', async () => {
    const src = 'while x < 3:\n    x += 1\n';
    const m = await blocksOf(src);
    const r = highlightRange(src, m.body[0]!);
    expect(src.slice(r.from, r.to)).toBe('while x < 3:');
  });
});
