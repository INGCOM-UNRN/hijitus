/**
 * Valores sobre los bloques al pausar (M26): en una pausa, cada variable de la
 * sentencia que está por ejecutarse muestra su valor en un globo sobre su
 * bloque. Los globos son una capa HTML encima del lienzo que no recibe el
 * mouse, y se ocultan si quedarían sobre los controles de Blockly (zoom,
 * papelera, barras de desplazamiento, la caja de bloques). Son un apoyo
 * visual: los mismos valores están en el inspector, así que la capa queda
 * fuera del árbol de accesibilidad.
 */
import * as Blockly from 'blockly/core';

/** Largo máximo del texto de un globo. */
const MAX_CHARS = 40;

/** Los controles que un globo no puede tapar. */
const CONTROLS = ['.blocklyZoom', '.blocklyTrash', '.blocklyScrollbarVertical', '.blocklyScrollbarHorizontal', '.blocklyToolbox', '.blocklyFlyout'];

/** Un nombre de la sentencia y el elemento sobre el que va su globo. */
export interface NameAnchor {
  name: string;
  el: Element | null;
}

/**
 * Los nombres de la sentencia `b`, en orden: las variables de un `for` (que
 * son campos de texto) y los bloques `py_name` de su cabecera y sus
 * expresiones; no los de los cuerpos (en un `for`, solo `for i in ...`).
 */
export function nameAnchors(b: Blockly.Block): NameAnchor[] {
  const out: NameAnchor[] = [];
  if (b.type === 'py_for') {
    for (let i = 0; b.getField(`T${i}`); i++) {
      const f = b.getField(`T${i}`)!;
      out.push({ name: String(f.getValue()), el: f.getSvgRoot() });
    }
  }
  const walk = (x: Blockly.Block) => {
    for (const input of x.inputList) {
      if (input.type === Blockly.inputs.inputTypes.STATEMENT) continue;
      const t = input.connection?.targetBlock();
      if (!t) continue;
      if (t.type === 'py_name') out.push({ name: String(t.getFieldValue('NAME')), el: (t as Blockly.BlockSvg).getSvgRoot?.() ?? null });
      walk(t);
    }
  };
  walk(b);
  return out;
}

const clip = (s: string) => (s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS - 1)}…` : s);

const overlaps = (a: DOMRect, b: { left: number; right: number; top: number; bottom: number }) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export class BlockValues {
  private readonly layer: HTMLDivElement;
  private block: Blockly.BlockSvg | null = null;
  private lookup: ((name: string) => string | null) | null = null;
  private frame = 0;

  constructor(
    ws: Blockly.WorkspaceSvg,
    private readonly host: HTMLElement,
  ) {
    this.layer = document.createElement('div');
    this.layer.className = 'block-values';
    this.layer.setAttribute('aria-hidden', 'true');
    host.append(this.layer);
    // Al desplazar, hacer zoom o mover bloques, los globos siguen a los suyos.
    ws.addChangeListener((e) => {
      if (this.block && (e.type === Blockly.Events.VIEWPORT_CHANGE || e.type === Blockly.Events.BLOCK_MOVE)) this.schedule();
    });
    new ResizeObserver(() => this.block && this.schedule()).observe(host);
  }

  /** Muestra los valores de las variables de la sentencia `block`; `lookup` da el valor ya formateado. */
  show(block: Blockly.BlockSvg | null, lookup: (name: string) => string | null) {
    this.block = block;
    this.lookup = lookup;
    this.render();
  }

  clear() {
    this.block = null;
    this.lookup = null;
    cancelAnimationFrame(this.frame);
    this.layer.replaceChildren();
  }

  private schedule() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.render());
  }

  private render() {
    const b = this.block;
    const lookup = this.lookup;
    if (!b || !lookup || b.isDisposed() || this.host.offsetWidth === 0) {
      this.layer.replaceChildren();
      return;
    }
    const box = this.host.getBoundingClientRect();
    const blocked = CONTROLS.flatMap((sel) => [...this.host.querySelectorAll(sel)])
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const placed: DOMRect[] = [];
    const seen = new Set<string>();
    const out: HTMLElement[] = [];
    for (const { name, el: anchor } of nameAnchors(b)) {
      if (seen.has(name) || !anchor) continue;
      const value = lookup(name);
      if (value === null) continue;
      seen.add(name);
      const at = anchor.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'block-value';
      el.textContent = clip(`${name} = ${value}`);
      el.title = `${name} = ${value}`;
      this.layer.append(el);
      // Arriba del bloque; si choca con otro globo, más arriba.
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      let top = at.top - h - 3;
      const left = at.left;
      const rect = () => new DOMRect(left, top, w, h);
      for (let guard = 0; guard < 6 && placed.some((p) => overlaps(p, rect())); guard++) top -= h + 2;
      const r = rect();
      const inside = r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom;
      if (!inside || blocked.some((c) => overlaps(r, c))) {
        el.remove();
        continue;
      }
      el.style.left = `${r.left - box.left}px`;
      el.style.top = `${r.top - box.top}px`;
      placed.push(r);
      out.push(el);
    }
    this.layer.replaceChildren(...out);
  }
}
