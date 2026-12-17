/** Historial de la barra de estado (M100). */
import { describe, expect, it } from 'vitest';
import { MAX_AVISOS, StatusLog } from '../src/app/statuslog.js';

const textos = (l: StatusLog) => l.avisos.map((a) => a.texto);

describe('historial de avisos (M100)', () => {
  it('guarda cada aviso con su hora y su nivel; uno repetido suma una vez más', () => {
    const l = new StatusLog();
    l.push([{ text: 'Guardado' }], 1000);
    l.push([{ text: 'Sin espacio', cls: 'warn' }, { text: 'No se pudo', cls: 'error' }], 2000);
    l.push([{ text: 'Sin espacio', cls: 'warn' }, { text: 'No se pudo', cls: 'error' }], 3000);
    expect(l.avisos.map((a) => [a.texto, a.nivel, a.hora, a.veces])).toEqual([
      ['Guardado', 'info', 1000, 1],
      ['Sin espacio · No se pudo', 'error', 3000, 2],
    ]);
    expect(l.push([{ text: '  ' }], 4000)).toBe(false);
  });

  it('de la sincronización quedan solo las advertencias y los errores, y el último reemplaza al anterior', () => {
    const l = new StatusLog();
    expect(l.push([{ text: 'Sincronizado · 3 sentencias' }, { text: 'Guardado en este navegador' }], 1, true)).toBe(false);
    l.push([{ text: 'Error de sintaxis en la línea 2', cls: 'error' }], 2, true);
    l.push([{ text: 'Error de sintaxis en la línea 3', cls: 'error' }], 3, true);
    expect(textos(l)).toEqual(['Error de sintaxis en la línea 3']);
    // Otro aviso lo tapa en la barra, pero en la lista queda.
    l.push([{ text: 'Formateando…' }], 4);
    l.push([{ text: 'Sincronizado · 3 sentencias' }, { text: '1 sentencia quedó como texto', cls: 'warn' }], 5, true);
    expect(textos(l)).toEqual(['Error de sintaxis en la línea 3', 'Formateando…', '1 sentencia quedó como texto']);
  });

  it('se queda con los últimos, pero los errores no se van antes que los demás', () => {
    const l = new StatusLog();
    l.push([{ text: 'falló', cls: 'error' }], 0);
    for (let i = 1; i <= MAX_AVISOS + 5; i++) l.push([{ text: `aviso ${i}` }], i);
    expect(l.avisos).toHaveLength(MAX_AVISOS);
    expect(textos(l)[0]).toBe('falló');
    expect(textos(l).at(-1)).toBe(`aviso ${MAX_AVISOS + 5}`);
    expect(textos(l)[1]).toBe('aviso 7');
  });
});
