import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { casosDeFicha, comparar, lineas, lineasEntrada, veredicto, type Modo } from '../src/app/casos.js';

interface CasoConformidad {
  nombre: string;
  programa: string;
  entrada: string;
  esperada: string;
  comparar: Modo;
  veredicto: string;
}
const CONFORMIDAD = (JSON.parse(readFileSync(new URL('./fixtures/conformidad-casos.json', import.meta.url), 'utf8')) as { casos: CasoConformidad[] }).casos;

describe('comparación (deckard-python §3.2)', () => {
  it('lineas', () => {
    expect(lineas('a  \nb\n\n\n')).toEqual(['a', 'b']);
    expect(lineas('a\r\nb')).toEqual(['a', 'b']);
    expect(lineas('')).toEqual([]);
    expect(comparar('hola\n', 'hola   \n\n')).toBe(true);
    expect(comparar('a\nb\n', 'a\n\nb\n')).toBe(false);
  });

  it('numeros, como float() de Python', () => {
    expect(comparar('0.3\n', String(0.1 + 0.2) + '\n', 'numeros')).toBe(true);
    expect(comparar('Promedio: 7\n', 'Promedio: 7.0\n', 'numeros')).toBe(true);
    expect(comparar('1 2\n', '1.0 2.000000001\n', 'numeros')).toBe(true);
    expect(comparar('1_000\n', '1000\n', 'numeros')).toBe(true);
    expect(comparar('5.\n', '.5e1\n', 'numeros')).toBe(true);
    expect(comparar('3.1\n', '3.2\n', 'numeros')).toBe(false);
    expect(comparar('inf\n', 'Infinity\n', 'numeros')).toBe(false); // no son números finitos
    expect(comparar('0x10\n', '16\n', 'numeros')).toBe(false); // float('0x10') falla
    expect(comparar('\n', '\n', 'numeros')).toBe(true);
    expect(comparar('1 2\n', '1 2 3\n', 'numeros')).toBe(false);
  });

  it('exacto', () => {
    expect(comparar('hola\n', 'hola \n', 'exacto')).toBe(false);
    expect(comparar('hola\n', 'hola\n', 'exacto')).toBe(true);
  });

  it('la entrada se parte en líneas como la lee input()', () => {
    expect(lineasEntrada('4\n0\n')).toEqual(['4', '0']);
    expect(lineasEntrada('fin')).toEqual(['fin']);
    expect(lineasEntrada('')).toEqual([]);
    expect(lineasEntrada('a\n\n')).toEqual(['a', '']);
  });

  // La parte de la comparación de cada caso de conformidad: los que terminan bien
  // en CPython dan el mismo veredicto con la salida que da CPython.
  it.each(CONFORMIDAD.filter((c) => c.veredicto === 'ok' || c.veredicto === 'distinto').map((c) => [c.nombre, c] as const))(
    'conformidad: %s',
    (_n, c) => {
      const salida = SALIDAS_CPYTHON[c.nombre];
      expect(salida, `falta la salida de ${c.nombre}`).toBeDefined();
      const v = veredicto({ nombre: c.nombre, entrada: c.entrada, salida: c.esperada }, { veredicto: 'ok', salida: salida!, mensajes: [], cortada: false }, c.comparar);
      expect(v).toBe(c.veredicto);
    },
  );

  it('la ficha', () => {
    expect(casosDeFicha({ comparar: 'numeros', casos: [{ nombre: '01', entrada: '4\n', salida: 'par\n' }, { nombre: 3 }] })).toEqual({
      comparar: 'numeros',
      casos: [{ nombre: '01', entrada: '4\n', salida: 'par\n' }],
    });
    expect(casosDeFicha({ comparar: 'raro', casos: [] })).toEqual({ comparar: 'lineas', casos: [] });
    expect(casosDeFicha({})).toBeNull();
  });
});

/** Lo que imprime CPython en cada caso de conformidad, con input() reemplazado como en deckard-python. */
const SALIDAS_CPYTHON: Record<string, string> = (() => {
  const runner =
    'import builtins, json, sys, io\n' +
    'out = {}\n' +
    'for c in json.load(sys.stdin):\n' +
    '    lineas = iter(c["entrada"].splitlines())\n' +
    '    builtins.input = lambda m="", l=lineas: next(l)\n' +
    '    buf = io.StringIO(); viejo = sys.stdout; sys.stdout = buf\n' +
    '    try:\n' +
    '        exec(compile(c["programa"], "<alumno>", "exec"), {"__name__": "__main__"})\n' +
    '    except SystemExit:\n' +
    '        pass\n' +
    '    finally:\n' +
    '        sys.stdout = viejo\n' +
    '    out[c["nombre"]] = buf.getvalue()\n' +
    'print(json.dumps(out))\n';
  const terminan = CONFORMIDAD.filter((c) => c.veredicto === 'ok' || c.veredicto === 'distinto');
  return JSON.parse(execFileSync('python3', ['-I', '-c', runner], { input: JSON.stringify(terminan), encoding: 'utf8' })) as Record<string, string>;
})();
