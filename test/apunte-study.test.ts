import { describe, expect, it } from 'vitest';
import {
  addNota,
  exportApunteNotasMarkdown,
  isApunteMarcador,
  isApunteNota,
  removeMarcador,
  removeNota,
  toggleMarcador,
  type ApunteNota,
} from '../src/app/apunte_study.js';

describe('estudio en el Apunte: notas, marcadores y exportación (M193, M194, M198)', () => {
  it('agrega, valida y borra notas personales', () => {
    const n1: ApunteNota = {
      id: 'n1',
      slug: '02-variables',
      titulo: 'Variables',
      seccion: 'Asignación',
      pasaje: 'una variable guarda una referencia',
      nota: 'Repasar aliasing',
      fecha: 1000,
    };
    expect(isApunteNota(n1)).toBe(true);
    expect(isApunteNota({ id: 1 })).toBe(false);
    const list = addNota([], n1);
    expect(list).toHaveLength(1);
    expect(removeNota(list, 'n1')).toEqual([]);
  });

  it('alterna y borra marcadores sin duplicar', () => {
    const r1 = toggleMarcador([], { slug: '01-intro', titulo: 'Introducción', ancla: 'que-es', seccion: '¿Qué es?' }, 500);
    expect(r1.added).toBe(true);
    expect(r1.list).toHaveLength(1);
    expect(isApunteMarcador(r1.list[0])).toBe(true);

    const r2 = toggleMarcador(r1.list, { slug: '01-intro', titulo: 'Introducción', ancla: 'que-es', seccion: '¿Qué es?' }, 600);
    expect(r2.added).toBe(false);
    expect(r2.list).toEqual([]);

    expect(removeMarcador(r1.list, r1.list[0]!.id)).toEqual([]);
  });

  it('exporta notas y pasajes resaltados a Markdown ordenado por capítulo', () => {
    const notas: ApunteNota[] = [
      { id: '2', slug: '03-lazos', titulo: 'Lazos', seccion: 'while', pasaje: 'condición de corte', nota: 'Evitar lazos infinitos', fecha: 200 },
      { id: '1', slug: '01-intro', titulo: 'Introducción', seccion: '', pasaje: 'algoritmo paso a paso', nota: 'Definición clave', fecha: 100 },
    ];
    const md = exportApunteNotasMarkdown(notas, ['01-intro', '03-lazos']);
    expect(md.indexOf('## Introducción')).toBeLessThan(md.indexOf('## Lazos'));
    expect(md).toContain('> algoritmo paso a paso');
    expect(md).toContain('Definición clave');
    expect(md).toContain('### while');
    expect(md).toContain('> condición de corte');
    expect(md).toContain('Evitar lazos infinitos');
  });
});
