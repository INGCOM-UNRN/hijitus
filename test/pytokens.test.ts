import { describe, expect, it } from 'vitest';
import { tokenizeLine } from '../src/blocks/pytokens.js';

describe('tokenizador para colorear los bloques opacos', () => {
  it('palabras clave, builtins, números, strings y comentarios', () => {
    expect(tokenizeLine('for x in range(10):  # c').tokens).toEqual([
      ['kw', 'for'],
      ['txt', ' x '],
      ['kw', 'in'],
      ['txt', ' '],
      ['fn', 'range'],
      ['txt', '('],
      ['num', '10'],
      ['txt', '):  '],
      ['com', '# c'],
    ]);
  });
  it('un # dentro de un string no es comentario; f-strings y prefijos', () => {
    expect(tokenizeLine('x = f"a # b" + \'c\'').tokens).toEqual([
      ['txt', 'x = '],
      ['str', 'f"a # b"'],
      ['txt', ' + '],
      ['str', "'c'"],
    ]);
  });
  it('strings triples multilínea continúan en la línea siguiente', () => {
    const a = tokenizeLine('s = """hola');
    expect(a.open).toBe('"""');
    const b = tokenizeLine('chau""" + 1', a.open);
    expect(b.tokens[0]).toEqual(['str', 'chau"""']);
    expect(b.open).toBeNull();
  });
  it('identificadores con ñ y tildes', () => {
    expect(tokenizeLine('año = señal').tokens).toEqual([['txt', 'año = señal']]);
  });
});
