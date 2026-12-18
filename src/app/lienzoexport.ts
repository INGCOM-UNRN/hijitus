/**
 * Exportación del panel Lienzo y de `turtle` a PNG y SVG (M163).
 * `drawOpsToSvg` es puro y corre en Node (`test/lienzoexport.test.ts`).
 */
import { LIENZO_ALTO, LIENZO_ANCHO, type DrawOp } from '../runtime/protocol.js';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

const ANCHOR: Record<'left' | 'center' | 'right', string> = {
  left: 'start',
  center: 'middle',
  right: 'end',
};

/** Reconstruye un SVG autónomo a partir de las operaciones `DrawOp` de la corrida. */
export function drawOpsToSvg(ops: readonly DrawOp[], width = LIENZO_ANCHO, height = LIENZO_ALTO, defaultBg = '#ffffff'): string {
  let bg = defaultBg;
  const shapes: string[] = [];
  const turtles = new Map<number, Extract<DrawOp, { op: 'tortuga' }>>();

  for (const o of ops) {
    switch (o.op) {
      case 'limpiar':
        shapes.length = 0;
        break;
      case 'fondo':
        bg = o.color;
        break;
      case 'linea':
        shapes.push(
          `  <line x1="${o.x1}" y1="${o.y1}" x2="${o.x2}" y2="${o.y2}" stroke="${esc(o.color)}" stroke-width="${o.grosor}" stroke-linecap="round" />`,
        );
        break;
      case 'rect':
        shapes.push(
          o.relleno
            ? `  <rect x="${o.x}" y="${o.y}" width="${o.ancho}" height="${o.alto}" fill="${esc(o.color)}" />`
            : `  <rect x="${o.x}" y="${o.y}" width="${o.ancho}" height="${o.alto}" fill="none" stroke="${esc(o.color)}" />`,
        );
        break;
      case 'circulo':
        shapes.push(
          o.relleno
            ? `  <circle cx="${o.x}" cy="${o.y}" r="${o.radio}" fill="${esc(o.color)}" />`
            : `  <circle cx="${o.x}" cy="${o.y}" r="${o.radio}" fill="none" stroke="${esc(o.color)}" />`,
        );
        break;
      case 'texto': {
        const anchor = o.alinear ? ` text-anchor="${ANCHOR[o.alinear]}"` : '';
        shapes.push(
          `  <text x="${o.x}" y="${o.y}" fill="${esc(o.color)}" font-family="system-ui, sans-serif" font-size="${o.tamaño}"${anchor}>${esc(o.texto)}</text>`,
        );
        break;
      }
      case 'poligono': {
        const pts = o.puntos.map(([x, y]) => `${x},${y}`).join(' ');
        shapes.push(
          o.relleno
            ? `  <polygon points="${pts}" fill="${esc(o.color)}" />`
            : `  <polygon points="${pts}" fill="none" stroke="${esc(o.color)}" stroke-width="${o.grosor}" />`,
        );
        break;
      }
      case 'tortuga':
        turtles.set(o.id, o);
        break;
    }
  }

  for (const t of turtles.values()) {
    if (!t.visible) continue;
    shapes.push(
      `  <g transform="translate(${t.x} ${t.y}) rotate(${t.angulo})"><polygon points="9,0 -5,6 -2,0 -5,-6" fill="${esc(t.color)}" stroke="#000000" stroke-width="1" /></g>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <rect width="100%" height="100%" fill="${esc(bg)}" />`,
    ...shapes,
    '</svg>',
    '',
  ].join('\n');
}

/** Compone fondo + dibujo + capa de tortugas en un PNG descargable. */
export async function compositeCanvasPng(canvas: HTMLCanvasElement, turtles: HTMLCanvasElement, bg: string): Promise<Blob> {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el contexto 2D para exportar PNG');
  ctx.fillStyle = bg || '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  ctx.drawImage(turtles, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo codificar PNG'))), 'image/png');
  });
}
