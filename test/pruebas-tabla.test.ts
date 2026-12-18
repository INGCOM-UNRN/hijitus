import { describe, expect, it } from 'vitest';
import { cargar, filasDesdeYaml, yamlDesdeFilas, type FilaPrueba } from '../src/app/pruebas.js';

describe('editor visual tabular de pruebas propias (M185)', () => {
  it('genera YAML válido y hace round-trip con E/S y funciones', () => {
    const filas: FilaPrueba[] = [
      { nombre: 'doble de 3', tipo: 'es', entrada: '3\n', salida: '6\n', funcion: '', argumentos: '[]', resultado: '' },
      { nombre: 'sumar', tipo: 'funcion', entrada: '', salida: '', funcion: 'sumar', argumentos: '[2, 5]', resultado: '7' },
    ];
    const yaml = yamlDesdeFilas(filas);
    const parsed = cargar(yaml);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.tipo).toBe('es');
    expect(parsed[1]!.tipo).toBe('funcion');
    expect(parsed[1]!.resultado).toBe(7);

    const back = filasDesdeYaml(yaml);
    expect(back).toEqual(filas);
  });

  it('devuelve null para pruebas opacas o YAML inválido', () => {
    expect(filasDesdeYaml('formato: 1\npruebas:\n  - salida: "1"\n    opaca: true\n')).toBeNull();
    expect(filasDesdeYaml('no es valido: [')).toBeNull();
    expect(filasDesdeYaml('')).toEqual([]);
    expect(yamlDesdeFilas([])).toBe('');
  });
});
