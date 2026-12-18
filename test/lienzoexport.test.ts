import { describe, expect, it } from 'vitest';
import { drawOpsToSvg } from '../src/app/lienzoexport.js';
import type { DrawOp } from '../src/runtime/protocol.js';

describe('exportación de Lienzo y Turtle a SVG (M163)', () => {
  it('reconstruye fondo, primitivas, escape XML y cursor de tortuga', () => {
    const ops: DrawOp[] = [
      { op: 'rect', x: 0, y: 0, ancho: 10, alto: 10, color: 'red', relleno: true },
      { op: 'limpiar' },
      { op: 'fondo', color: '#eef2ff' },
      { op: 'rect', x: 0, y: 0, ancho: 400, alto: 100, color: '#75AADB', relleno: true },
      { op: 'circulo', x: 200, y: 150, radio: 28, color: '#FCBF49', relleno: true },
      { op: 'linea', x1: 10, y1: 20, x2: 30, y2: 40, color: 'black', grosor: 2 },
      { op: 'texto', x: 50, y: 60, texto: '<a & "b">', color: '#111', tamaño: 14, alinear: 'center' },
      { op: 'poligono', puntos: [[0, 0], [10, 0], [5, 10]], color: 'green', relleno: false, grosor: 3 },
      { op: 'tortuga', id: 0, x: 200, y: 150, angulo: 45, visible: true, color: '#2b6cb0' },
    ];
    const svg = drawOpsToSvg(ops);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">');
    expect(svg).toContain('<rect width="100%" height="100%" fill="#eef2ff" />');
    // El primer rect rojo se borró con limpiar
    expect(svg).not.toContain('fill="red"');
    expect(svg).toContain('fill="#75AADB"');
    expect(svg).toContain('<circle cx="200" cy="150" r="28" fill="#FCBF49" />');
    expect(svg).toContain('&lt;a &amp; &quot;b&quot;&gt;');
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain('<polygon points="0,0 10,0 5,10" fill="none" stroke="green" stroke-width="3" />');
    expect(svg).toContain('translate(200 150) rotate(45)');
  });
});
