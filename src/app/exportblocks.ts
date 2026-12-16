/**
 * Exportar los bloques del lienzo como SVG o PNG (M36), incluyendo todas las
 * pilas con el tema actual.
 */
import { status, ws } from './ctx.js';
import { downloadBlob, workspace } from './files.js';
import { activeFile } from './project.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 16;

function fileStem(): string {
  const name = activeFile(workspace).nombre || 'programa.py';
  return name.replace(/\.py$/i, '') || 'bloques';
}

function collectBlocklyCss(): string {
  const parts: string[] = [];
  for (const el of document.querySelectorAll('style')) {
    const txt = el.textContent ?? '';
    if (el.id.startsWith('blockly') || txt.includes('.blocklyText') || txt.includes('.blocklyPath')) {
      parts.push(txt);
    }
  }
  return parts.join('\n');
}

export function buildBlocksSvg(): { svg: string; width: number; height: number } | null {
  const canvas = ws.getCanvas();
  if (!canvas || ws.getTopBlocks(false).length === 0) return null;

  const box = ws.getBlocksBoundingBox();
  const width = Math.max(1, Math.ceil(box.right - box.left + PAD * 2));
  const height = Math.max(1, Math.ceil(box.bottom - box.top + PAD * 2));

  const parentSvg = ws.getParentSvg();
  const bg =
    getComputedStyle(parentSvg.querySelector('.blocklyMainBackground') ?? parentSvg).fill ||
    getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() ||
    '#ffffff';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const svgClass = parentSvg.getAttribute('class');
  if (svgClass) svg.setAttribute('class', svgClass);

  const style = document.createElementNS(SVG_NS, 'style');
  style.textContent = collectBlocklyCss();
  svg.append(style);

  const bgRect = document.createElementNS(SVG_NS, 'rect');
  bgRect.setAttribute('width', String(width));
  bgRect.setAttribute('height', String(height));
  bgRect.setAttribute('fill', bg === 'none' ? '#ffffff' : bg);
  svg.append(bgRect);

  const clone = canvas.cloneNode(true) as SVGGElement;
  clone.setAttribute('transform', `translate(${-box.left + PAD}, ${-box.top + PAD})`);
  svg.append(clone);

  const xml = new XMLSerializer().serializeToString(svg);
  return { svg: xml, width, height };
}

export function exportBlocksSvg(): void {
  const built = buildBlocksSvg();
  if (!built) {
    status([{ text: 'No hay bloques para exportar.', cls: 'warn' }]);
    return;
  }
  downloadBlob(new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' }), `${fileStem()}.svg`);
}

export async function exportBlocksPng(): Promise<void> {
  const built = buildBlocksSvg();
  if (!built) {
    status([{ text: 'No hay bloques para exportar.', cls: 'warn' }]);
    return;
  }
  const scale = 2;
  const img = new Image();
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(built.svg)}`;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('No se pudo rasterizar el SVG de los bloques'));
    img.src = url;
  });
  const c = document.createElement('canvas');
  c.width = built.width * scale;
  c.height = built.height * scale;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
  if (blob) downloadBlob(blob, `${fileStem()}.png`);
}
