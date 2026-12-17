import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { casosDeFicha, comparar, diffSalida, esOpaca, huella, lineas, lineasEntrada, normalizar, veredicto, veredictoDe, visibles, type Modo } from '../src/app/casos.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/conformidad-casos.json', import.meta.url), 'utf8')) as {
  huellas: { salida: string; comparar: Modo; normalizada: string; huella: string }[];
};

interface CasoConformidad {
  huella: string;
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

  it.each(CONFORMIDAD.map((c) => [c.nombre, c] as const))('huella de la esperada: %s', async (_n, c) => {
    expect(await huella(c.esperada, c.comparar)).toBe(c.huella);
  });

  it.each(FIXTURE.huellas.map((h) => [JSON.stringify(h.salida), h] as const))('huella: %s', async (_n, h) => {
    expect(normalizar(h.salida, h.comparar)).toBe(h.normalizada);
    expect(await huella(h.salida, h.comparar)).toBe(h.huella);
  });

  it('un caso de verificación se decide por la huella, sin la salida', async () => {
    const caso = { nombre: 'borde', entrada: '', salida: '', huella: await huella('Promedio: 7\n', 'numeros') };
    const corrida = (salida: string) => ({ veredicto: 'ok' as const, salida, mensajes: [], cortada: false });
    expect(await veredictoDe(caso, corrida('Promedio: 7.0\n'), 'numeros')).toBe('ok');
    expect(await veredictoDe(caso, corrida('Promedio: 8\n'), 'numeros')).toBe('distinto');
    expect(await veredictoDe(caso, { ...corrida(''), veredicto: 'error' }, 'numeros')).toBe('error');
  });

  it('la ficha', () => {
    const h = 'a'.repeat(64);
    expect(
      casosDeFicha({
        verificacion: [
          { nombre: 'borde', entrada_b64: btoa('ñ\n'.replace('ñ', '\xc3\xb1')), huella: h },
          { nombre: 'mala', entrada_b64: '%%%', huella: h },
          { nombre: 'corta', entrada_b64: '', huella: 'abc' },
        ],
      }),
    ).toEqual({ comparar: 'lineas', casos: [{ nombre: 'borde', entrada: 'ñ\n', salida: '', huella: h }] });
    expect(casosDeFicha({ comparar: 'numeros', casos: [{ nombre: '01', entrada: '4\n', salida: 'par\n' }, { nombre: 3 }] })).toEqual({
      comparar: 'numeros',
      casos: [{ nombre: '01', entrada: '4\n', salida: 'par\n' }],
    });
    expect(casosDeFicha({ comparar: 'raro', casos: [] })).toEqual({ comparar: 'lineas', casos: [] });
    expect(casosDeFicha({})).toBeNull();
  });

  it('diffSalida encuentra el primer carácter distinto y casos con huella son opacos (M37)', () => {
    expect(diffSalida('hola mundo', 'hola marte')).toEqual({
      desde: 6,
      desdeObtenido: 6,
      esperadoComun: 'hola m',
      esperadoResto: 'undo',
      obtenidoComun: 'hola m',
      obtenidoResto: 'arte',
    });
    expect(diffSalida('abc', 'abc')).toEqual({
      desde: -1,
      desdeObtenido: -1,
      esperadoComun: 'abc',
      esperadoResto: '',
      obtenidoComun: 'abc',
      obtenidoResto: '',
    });
    expect(diffSalida('abc', 'abcd').desde).toBe(3);
    expect(esOpaca({ nombre: 'v', entrada: '', salida: '', huella: 'a'.repeat(64) })).toBe(true);
  });

  it('diffSalida marca la diferencia que cuenta en cada modo (M92)', () => {
    // Exacto: un espacio de más al final de una línea es la diferencia.
    const ex = diffSalida('par\nfin\n', 'par \nfin\n', 'exacto');
    expect([ex.desde, ex.desdeObtenido, ex.obtenidoResto[0]]).toEqual([3, 3, ' ']);
    // Por líneas no cuenta: la diferencia es la de la segunda línea, y en cada lado está en otro índice.
    const li = diffSalida('par\nfin\n', 'par   \nfín\n', 'lineas');
    expect([li.desde, li.desdeObtenido]).toEqual([5, 8]);
    expect([li.esperadoResto[0], li.obtenidoResto[0]]).toEqual(['i', 'í']);
    // Iguales por líneas aunque cambien los espacios del final: sin diferencia.
    expect(diffSalida('a\nb', 'a  \nb\n\n', 'lineas').desde).toBe(-1);
    // Una línea de menos: la marca va donde termina la más corta.
    const menos = diffSalida('a\nb\n', 'a\n', 'lineas');
    expect([menos.desde, menos.desdeObtenido, menos.esperadoResto]).toEqual([2, 2, 'b\n']);
    const mas = diffSalida('a\n', 'a\nextra\n', 'lineas');
    expect([mas.desde, mas.desdeObtenido, mas.obtenidoResto]).toEqual([2, 2, 'extra\n']);
    // Números: 3.0 y 3 son iguales; la diferencia es la palabra siguiente.
    const nu = diffSalida('total 3.0 7\n', 'total  3 8\n', 'numeros');
    expect([nu.esperadoResto[0], nu.obtenidoResto[0]]).toEqual(['7', '8']);
    expect([nu.desde, nu.desdeObtenido]).toEqual([10, 9]);
    expect(diffSalida('3.0\n', '3\n', 'numeros').desde).toBe(-1);
  });

  it('visibles muestra los espacios, las tabulaciones y los fines de línea (M92)', () => {
    expect(visibles('a  b\tc\n')).toEqual([
      { texto: 'a', tipo: 'texto' },
      { texto: '··', tipo: 'espacio' },
      { texto: 'b', tipo: 'texto' },
      { texto: '→', tipo: 'tab' },
      { texto: 'c', tipo: 'texto' },
      { texto: '↵\n', tipo: 'fin' },
    ]);
    expect(visibles('')).toEqual([]);
    expect(visibles('ñandú 🐍').map((t) => t.texto).join('')).toBe('ñandú·🐍');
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
