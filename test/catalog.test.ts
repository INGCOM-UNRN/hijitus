import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  catalogUrl,
  estado,
  familias,
  filterExercises,
  findGuide,
  guideExercises,
  guideWorkspaceId,
  nextExercise,
  normalizeRoot,
  parseCatalog,
  siteUrl,
  starterFromFicha,
} from '../src/app/catalog.js';

/** El catálogo que publica deckard para el banco piloto (enunciados-python). */
const REAL = JSON.parse(readFileSync(new URL('./fixtures/catalogo-enunciados-python.json', import.meta.url), 'utf8')) as unknown;
const RAIZ = 'https://ingcom-unrn.github.io/enunciados-python';

describe('catálogo de un banco de deckard', () => {
  it('lee el catálogo real', () => {
    const cat = parseCatalog(REAL, RAIZ);
    expect(cat.banco).toBe('enunciados-python');
    expect(cat.raiz).toBe('https://ingcom-unrn.github.io/enunciados-python/');
    expect(cat.ejercicios).toHaveLength(15);
    expect(cat.unidades.map((u) => u.id)).toEqual(['unidad_1', 'unidad_2']);
    const g = findGuide(cat, 'primeros-programas')!;
    expect(g.nombre).toBe('Primeros programas');
    const lista = guideExercises(cat, g);
    expect(lista.map((e) => e.id).slice(0, 3)).toEqual(['suma-dos-numeros', 'precio-con-iva', 'par-o-impar']);
    expect(lista[2]).toMatchObject({
      titulo: 'Par o impar',
      hijitus: true,
      hijitusMd: 'consignas/condicionales/par-o-impar.hijitus.md',
      ficha: 'consignas/condicionales/par-o-impar.json',
    });
    expect(nextExercise(lista, 'par-o-impar')?.id).toBe('multiplicar-dos-numeros');
    expect(nextExercise(lista, 'positivo-negativo-cero')).toBeUndefined();
    expect(filterExercises(cat, { unidad: 'unidad_1' }).map((e) => e.tema).every((t) => ['entrada_salida', 'operadores'].includes(t))).toBe(true);
    expect(filterExercises(cat, { tema: 'condicionales' })).toHaveLength(3);
    expect(familias(cat)).toEqual(['programacion']);
    expect(siteUrl(cat.raiz, lista[2]!.hijitusMd!)).toBe(`${RAIZ}/consignas/condicionales/par-o-impar.hijitus.md`);
    expect(catalogUrl(cat.raiz)).toBe(`${RAIZ}/paquetes/catalogo.json`);
    expect(guideWorkspaceId(cat.banco, g.id)).toBe('guia:enunciados-python:primeros-programas');
  });

  it('descarta lo que no encaja y no sale del sitio', () => {
    const cat = parseCatalog(
      {
        ejercicios: [
          { id: 'a', hijitus: true, hijitus_md: '../../otro/a.hijitus.md' },
          { id: 'b', hijitus: true, hijitus_md: 'https://malo.example/b.md' },
          { id: 'c', hijitus: true, hijitus_md: 'c.hijitus.md', minutos_estimados: -3 },
          { titulo: 'sin id' },
          7,
        ],
        guias: [{ id: 'g', ejercicios: ['c', 3, 'no-existe'] }],
      },
      'https://banco.example/x/index.html?q=1#y',
    );
    expect(cat.ejercicios.map((e) => [e.id, e.hijitus])).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
    ]);
    expect(cat.ejercicios[2]!.minutos).toBe(0);
    expect(cat.raiz).toBe('https://banco.example/x/index.html/');
    expect(guideExercises(cat, findGuide(cat, 'g')!).map((e) => e.id)).toEqual(['c']);
    expect(cat.banco).toBe('index.html');
    expect(() => parseCatalog({ hola: 1 }, 'https://b.example/')).toThrow(/catálogo/);
    expect(normalizeRoot('https://b.example/banco')).toBe('https://b.example/banco/');
  });

  it('estado y código inicial', () => {
    expect(estado(null, 'x')).toBe('nuevo');
    expect(estado('x', 'x')).toBe('nuevo');
    expect(estado('y', 'x')).toBe('empezado');
    expect(estado('y', 'x', true)).toBe('bien');
    expect(estado('y', 'x', true, true)).toBe('entregado');
    expect(estado('x', 'x', true, true)).toBe('nuevo');
    expect(starterFromFicha({ archivos_starter: { 'starter.py': 'n = ___\n' } })).toBe('n = ___\n');
    expect(starterFromFicha({ archivos_starter: null })).toBe('');
  });
});
