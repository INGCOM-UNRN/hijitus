/**
 * pruebas.yaml (deckard-python §3.5): la lectura de YAML 1.1 como PyYAML y la
 * validación, contra la conformidad compartida (copia de la de deckard-python).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aCasos, cargar, ErrorPruebas, llamadaTexto, pyFloatRepr, type PruebaN } from '../src/app/pruebas.js';
import type { Modo } from '../src/app/casos.js';

interface Validacion {
  nombre: string;
  yaml: string;
  comparar: Modo;
  pruebas?: unknown[];
  error?: boolean;
}
const CONF = JSON.parse(readFileSync(new URL('./fixtures/conformidad-pruebas.json', import.meta.url), 'utf8')) as { validacion: Validacion[] };

describe('conformidad de la validación', () => {
  for (const c of CONF.validacion) {
    it(c.nombre, () => {
      if (c.error) expect(() => cargar(c.yaml, c.comparar)).toThrow(ErrorPruebas);
      else expect(JSON.parse(JSON.stringify(cargar(c.yaml, c.comparar)))).toEqual(c.pruebas);
    });
  }
});

describe('valores de Python', () => {
  it('repr de float como Python', () => {
    const casos: [number, string][] = [[2, '2.0'], [0.1, '0.1'], [1e16, '1e+16'], [1e15, '1000000000000000.0'], [1e-5, '1e-05'], [0.0001, '0.0001'], [-2.5, '-2.5'], [1.5e300, '1.5e+300'], [123.456, '123.456'], [Infinity, 'inf']];
    for (const [x, r] of casos) expect(pyFloatRepr(x)).toBe(r);
  });

  it('distingue 2 de 2.0 y conserva los enteros grandes', () => {
    const [p] = cargar('formato: 1\npruebas:\n  - {funcion: f, argumentos: [2, 2.0, 123456789012345678901234567890], resultado: 2.0}\n') as [PruebaN];
    expect(llamadaTexto(p)).toBe('f(2, 2.0, 123456789012345678901234567890)');
    const [c] = aCasos([p]);
    expect(c!.funcion!.argumentos).toEqual({ t: 'list', v: [{ t: 'int', v: '2' }, { t: 'float', v: '2' }, { t: 'int', v: '123456789012345678901234567890' }] });
    expect(c!.funcion!.resultado).toEqual({ t: 'float', v: '2' });
  });
});

describe('a casos', () => {
  const ps = cargar(`formato: 1
mensajes: {bien: Bien, mal: Mal}
pruebas:
  - {nombre: eco, entrada: "a\\n", salida: "a\\n"}
  - {nombre: opaca, entrada: "b\\n", salida: "b\\n", opaca: true, mensajes: {mal: Pensá en b}}
  - {nombre: oculta, salida: x, oculta: true}
  - {funcion: dividir, argumentos_py: "(7, 2)", nombrados: {redondear: true}, resultado_py: "(3, 1)"}
  - {funcion: saludar, argumentos: [Ana], salida: "hola Ana\\n"}
`);
  const cs = aCasos(ps);

  it('las ocultas no se prueban en hijitus', () => {
    expect(cs.map((c) => c.nombre)).toEqual(['eco', 'opaca', 'prueba 4', 'prueba 5']);
  });

  it('mensajes del archivo y de la prueba', () => {
    expect(cs[0]!.mensajes).toEqual({ bien: 'Bien', mal: 'Mal' });
    expect(cs[1]!.mensajes).toEqual({ bien: 'Bien', mal: 'Pensá en b' });
    expect(cs[1]!.opaca).toBe(true);
  });

  it('las de función llevan la llamada', () => {
    expect(cs[2]!.funcion).toMatchObject({ funcion: 'dividir', texto: 'dividir(7, 2, redondear=True)', argumentos_py: '(7, 2)', resultado_py: '(3, 1)' });
    expect(cs[2]!.imprime).toBe(false);
    expect(cs[3]!.imprime).toBe(true);
    expect(cs[3]!.salida).toBe('hola Ana\n');
  });

  it('errores con el número de prueba', () => {
    expect(() => cargar('formato: 1\npruebas:\n  - salida: a\n  - funcion: f\n')).toThrow('prueba 2: falta lo esperado');
    expect(() => cargar('formato: 1\npruebas:\n  - salida: 5\n')).toThrow('entre comillas');
  });
});
