/**
 * Panel de memoria estilo Python Tutor (SPEC §4.7, F3): variables a la
 * izquierda, objetos (listas, tuplas, diccionarios, conjuntos) a la derecha y
 * flechas de referencia. Dos variables que apuntan al mismo objeto muestran
 * dos flechas a la misma caja: el aliasing se ve.
 */
import type { Frame, Value } from '../runtime/protocol.js';

type Container = Extract<Value, { id: number; items: unknown }>;

/** Objetos por id, en orden de primera aparición. */
function collect(stack: Frame[], ret: Value | undefined): Map<number, Container> {
  const out = new Map<number, Container>();
  const visit = (v: Value) => {
    if (v.t === 'list' || v.t === 'tuple' || v.t === 'dict' || v.t === 'set') {
      if (!out.has(v.id)) out.set(v.id, v);
      for (const it of v.items) {
        if (Array.isArray(it)) {
          visit(it[0]);
          visit(it[1]);
        } else visit(it as Value);
      }
    }
  };
  if (ret) visit(ret);
  for (const f of stack) for (const [, v] of f.vars) visit(v);
  return out;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Celda con un valor: primitivo en línea, o un punto del que sale una flecha. */
function cell(v: Value): HTMLElement {
  if (v.t === 'list' || v.t === 'tuple' || v.t === 'dict' || v.t === 'set' || v.t === 'ref') {
    const dot = el('span', 'mem-ptr');
    dot.dataset.target = String(v.id);
    dot.setAttribute('aria-label', 'referencia');
    return dot;
  }
  const p = v as Extract<Value, { v: string }>;
  const text = p.t === 'str' ? JSON.stringify(p.v) + ('cut' in p && p.cut ? '…' : '') : p.v;
  return el('span', `mem-prim mem-${p.t}`, text);
}

const KIND: Record<Container['t'], string> = { list: 'lista', tuple: 'tupla', dict: 'diccionario', set: 'conjunto' };

/** Dibuja la vista de memoria en `root` (reemplaza su contenido). */
export function renderMemory(root: HTMLElement, stack: Frame[], ret: Value | undefined): void {
  const objects = collect(stack, ret);
  const wrap = el('div', 'memory');
  const left = el('div', 'mem-frames');
  const right = el('div', 'mem-objects');
  if (ret) {
    const r = el('div', 'mem-frame');
    r.append(el('div', 'mem-frame-title', 'Valor devuelto'));
    const row = el('div', 'mem-var');
    row.append(el('span', 'mem-name', 'devuelve'), cell(ret));
    r.append(row);
    left.append(r);
  }
  for (const f of stack) {
    const box = el('div', 'mem-frame');
    box.append(el('div', 'mem-frame-title', f.name === '<módulo>' ? 'Globales' : `${f.name}()`));
    for (const [name, v] of f.vars) {
      const row = el('div', 'mem-var');
      row.append(el('span', 'mem-name', name), cell(v));
      box.append(row);
    }
    left.append(box);
  }
  for (const [id, o] of objects) {
    const box = el('div', `mem-object mem-${o.t}`);
    box.dataset.id = String(id);
    box.append(el('div', 'mem-object-title', KIND[o.t]));
    const items = el('div', 'mem-items');
    o.items.forEach((it, i) => {
      const item = el('div', 'mem-item');
      if (Array.isArray(it)) item.append(cell(it[0]), el('span', 'mem-colon', ':'), cell(it[1]));
      else {
        if (o.t !== 'set') item.append(el('span', 'mem-index', String(i)));
        item.append(cell(it as Value));
      }
      items.append(item);
    });
    if (o.cut) items.append(el('div', 'mem-item mem-cut', `… +${o.cut}`));
    if (!o.items.length && !o.cut) items.append(el('div', 'mem-item mem-empty', 'vacía'));
    box.append(items);
    right.append(box);
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mem-arrows');
  svg.setAttribute('aria-hidden', 'true');
  wrap.append(left, right, svg);
  root.replaceChildren(wrap);
  drawArrows(wrap);
  // Las flechas dependen del layout: se redibujan si el panel cambia de tamaño.
  const ro = new ResizeObserver(() => drawArrows(wrap));
  ro.observe(wrap);
  (wrap as HTMLElement & { _ro?: ResizeObserver })._ro = ro;
}

const ARROW_ID = 'mem-arrowhead';

function drawArrows(wrap: HTMLElement) {
  const svg = wrap.querySelector('svg.mem-arrows') as SVGSVGElement | null;
  if (!svg || !wrap.isConnected) return;
  const base = wrap.getBoundingClientRect();
  svg.setAttribute('width', String(wrap.scrollWidth));
  svg.setAttribute('height', String(wrap.scrollHeight));
  const ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();
  const defs = document.createElementNS(ns, 'defs');
  const marker = document.createElementNS(ns, 'marker');
  marker.setAttribute('id', ARROW_ID);
  marker.setAttribute('viewBox', '0 0 10 10');
  marker.setAttribute('refX', '9');
  marker.setAttribute('refY', '5');
  marker.setAttribute('markerWidth', '7');
  marker.setAttribute('markerHeight', '7');
  marker.setAttribute('orient', 'auto-start-reverse');
  const head = document.createElementNS(ns, 'path');
  head.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
  head.setAttribute('class', 'mem-arrowhead');
  marker.append(head);
  defs.append(marker);
  svg.append(defs);
  for (const dot of wrap.querySelectorAll<HTMLElement>('.mem-ptr')) {
    const box = wrap.querySelector<HTMLElement>(`.mem-object[data-id="${dot.dataset.target}"]`);
    if (!box) continue;
    const a = dot.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const x1 = a.left + a.width / 2 - base.left;
    const y1 = a.top + a.height / 2 - base.top;
    const x2 = b.left - base.left;
    const y2 = b.top + 12 - base.top;
    const path = document.createElementNS(ns, 'path');
    const dx = Math.max(30, (x2 - x1) / 2);
    path.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
    path.setAttribute('class', 'mem-arrow');
    path.setAttribute('marker-end', `url(#${ARROW_ID})`);
    path.dataset.target = dot.dataset.target!;
    svg.append(path);
  }
}
