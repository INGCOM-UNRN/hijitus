/**
 * Disposición de los paneles (editor, bloques, terminal, consigna, variables,
 * lienzo…): un árbol de divisiones con grupos de pestañas en las hojas. Cada
 * panel está en un solo grupo; un grupo con varios paneles los superpone como
 * pestañas. Es puro (sin DOM): se prueba en Node. La vista está en `dock.ts`.
 *
 * Las operaciones nombran un grupo por uno de sus paneles, que es estable
 * aunque el árbol cambie de forma.
 */

export type PanelId = string;
/** `row`: hijos de izquierda a derecha; `col`: de arriba abajo. */
export type Dir = "row" | "col";

export interface Group {
  kind: "group";
  panels: PanelId[];
  active: PanelId;
}
export interface Split {
  kind: "split";
  dir: Dir;
  children: Node[];
  /** Fracción de cada hijo; suman 1. */
  sizes: number[];
}
export type Node = Group | Split;

/** Dónde se suelta un panel: como pestaña del grupo, o a un lado (lo divide). */
export type Zone = "center" | "left" | "right" | "top" | "bottom";
export type Side = Exclude<Zone, "center">;

/** Tamaño mínimo de un hijo, en fracción de su división. */
export const MIN_SIZE = 0.06;

export const group = (panels: PanelId[], active = panels[0]!): Group => ({
  kind: "group",
  panels,
  active,
});
export const split = (dir: Dir, children: Node[], sizes?: number[]): Split => ({
  kind: "split",
  dir,
  children,
  sizes: sizes ?? children.map(() => 1 / children.length),
});

const sideDir = (s: Side): Dir =>
  s === "left" || s === "right" ? "row" : "col";
const before = (s: Side) => s === "left" || s === "top";

/** Los paneles del árbol, en orden. */
export function panelsOf(n: Node): PanelId[] {
  return n.kind === "group" ? [...n.panels] : n.children.flatMap(panelsOf);
}

/** Los grupos del árbol, en orden. */
export function groupsOf(n: Node): Group[] {
  return n.kind === "group" ? [n] : n.children.flatMap(groupsOf);
}

/** El grupo que contiene el panel. */
export function groupOf(n: Node, id: PanelId): Group | undefined {
  return groupsOf(n).find((g) => g.panels.includes(id));
}

function normSizes(sizes: number[]): number[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  return total > 0
    ? sizes.map((s) => s / total)
    : sizes.map(() => 1 / sizes.length);
}

/** Simplifica: una división de un hijo es ese hijo, y una división dentro de otra de la misma dirección se aplana. */
function tidy(n: Node): Node {
  if (n.kind === "group") return n;
  const children: Node[] = [];
  const sizes: number[] = [];
  n.children.forEach((c0, i) => {
    const c = tidy(c0);
    const s = n.sizes[i] ?? 0;
    if (c.kind === "split" && c.dir === n.dir) {
      c.children.forEach((cc, j) => {
        children.push(cc);
        sizes.push(s * (c.sizes[j] ?? 0));
      });
    } else {
      children.push(c);
      sizes.push(s);
    }
  });
  if (children.length === 1) return children[0]!;
  return { kind: "split", dir: n.dir, children, sizes: normSizes(sizes) };
}

/** Saca el panel de su grupo; un grupo que queda vacío desaparece y su lugar se lo lleva un vecino. */
export function removePanel(root: Node, id: PanelId): Node | null {
  const rec = (n: Node): Node | null => {
    if (n.kind === "group") {
      if (!n.panels.includes(id)) return n;
      const panels = n.panels.filter((p) => p !== id);
      if (!panels.length) return null;
      const i = n.panels.indexOf(id);
      return {
        kind: "group",
        panels,
        active:
          n.active === id ? panels[Math.min(i, panels.length - 1)]! : n.active,
      };
    }
    const children: Node[] = [];
    const sizes: number[] = [];
    n.children.forEach((c, i) => {
      const r = rec(c);
      const s = n.sizes[i] ?? 0;
      if (r) {
        children.push(r);
        sizes.push(s);
      } else if (sizes.length) {
        sizes[sizes.length - 1]! += s; // el de antes se queda con el lugar
      } else {
        sizes.push(-s); // el de después (se suma abajo)
      }
    });
    if (!children.length) return null;
    // Un tamaño negativo al principio es el lugar del primero que se fue: lo toma el siguiente.
    const fixed: number[] = [];
    let carry = 0;
    for (const s of sizes) {
      if (s < 0) carry += -s;
      else {
        fixed.push(s + carry);
        carry = 0;
      }
    }
    return { kind: "split", dir: n.dir, children, sizes: normSizes(fixed) };
  };
  const r = rec(root);
  return r ? tidy(r) : null;
}

/** Reemplaza el grupo que contiene `target` por lo que devuelve `f`. */
function mapGroup(
  n: Node,
  target: PanelId,
  f: (g: Group, parent: Split | null, index: number) => Node,
): Node {
  const rec = (x: Node, parent: Split | null, index: number): Node => {
    if (x.kind === "group")
      return x.panels.includes(target) ? f(x, parent, index) : x;
    return { ...x, children: x.children.map((c, i) => rec(c, x, i)) };
  };
  return rec(n, null, 0);
}

/**
 * Mueve el panel `id` al grupo de `target`: como pestaña (`center`) o a un
 * lado, dividiendo ese grupo. Mover un panel a su propio grupo, si está solo,
 * no cambia nada.
 */
export function movePanel(
  root: Node,
  id: PanelId,
  target: PanelId,
  zone: Zone,
): Node {
  const from = groupOf(root, id);
  const to = groupOf(root, target);
  if (!from || !to) return root;
  if (from === to && (zone === "center" || from.panels.length === 1))
    return activate(root, id);
  // Dividir el propio grupo: el grupo se nombra por otro de sus paneles.
  if (from === to) target = from.panels.find((p) => p !== id)!;
  const rest = removePanel(root, id);
  if (!rest) return root;
  if (zone === "center") {
    return mapGroup(rest, target, (g) => ({
      kind: "group",
      panels: [...g.panels, id],
      active: id,
    }));
  }
  const fresh = group([id]);
  const dir = sideDir(zone);
  return tidy(
    mapGroup(rest, target, (g) => {
      const pair = before(zone) ? [fresh, g] : [g, fresh];
      return split(dir, pair, [0.5, 0.5]);
    }),
  );
}

/** Mueve el panel a un borde de toda la disposición (ocupa el 30 %). */
export function movePanelToEdge(root: Node, id: PanelId, side: Side): Node {
  if (!groupOf(root, id)) return root;
  const rest = removePanel(root, id);
  if (!rest) return root;
  const fresh = group([id]);
  const children = before(side) ? [fresh, rest] : [rest, fresh];
  const sizes = before(side) ? [0.3, 0.7] : [0.7, 0.3];
  return tidy(split(sideDir(side), children, sizes));
}

/** Pone el panel al frente de su grupo. */
export function activate(root: Node, id: PanelId): Node {
  const g = groupOf(root, id);
  if (!g || g.active === id) return root;
  return mapGroup(root, id, (x) => ({ ...x, active: id }));
}

/** Cambia el orden de las pestañas de un grupo: el panel pasa a la posición `to`. */
export function reorder(root: Node, id: PanelId, to: number): Node {
  return mapGroup(root, id, (g) => {
    const panels = g.panels.filter((p) => p !== id);
    panels.splice(Math.max(0, Math.min(to, panels.length)), 0, id);
    return { ...g, panels };
  });
}

/** El camino (índices de hijos) hasta el nodo que cumple `pred`. */
export function pathTo(n: Node, pred: (x: Node) => boolean): number[] | null {
  if (pred(n)) return [];
  if (n.kind === "group") return null;
  for (let i = 0; i < n.children.length; i++) {
    const p = pathTo(n.children[i]!, pred);
    if (p) return [i, ...p];
  }
  return null;
}

export function nodeAt(n: Node, path: number[]): Node | undefined {
  let x: Node | undefined = n;
  for (const i of path) x = x?.kind === "split" ? x.children[i] : undefined;
  return x;
}

/**
 * Cambia el borde entre los hijos `i` y `j` (`i < j`, vecinos entre los
 * visibles) de la división en `path`: `delta` es la fracción que pasa de `j` a `i`.
 */
export function resize(
  root: Node,
  path: number[],
  i: number,
  j: number,
  delta: number,
): Node {
  const rec = (n: Node, depth: number): Node => {
    if (n.kind === "group") return n;
    if (depth === path.length) {
      const a = n.sizes[i] ?? 0;
      const b = n.sizes[j] ?? 0;
      const d = Math.max(MIN_SIZE - a, Math.min(b - MIN_SIZE, delta));
      const sizes = [...n.sizes];
      sizes[i] = a + d;
      sizes[j] = b - d;
      return { ...n, sizes };
    }
    const k = path[depth]!;
    return {
      ...n,
      children: n.children.map((c, x) => (x === k ? rec(c, depth + 1) : c)),
    };
  };
  return rec(root, 0);
}

// ------------------------------------------------------------------ geometría

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** El rectángulo de cada grupo en el cuadrado unidad, contando solo lo visible. */
export function rects(
  root: Node,
  visible: (g: Group) => boolean = () => true,
): Map<Group, Rect> {
  const out = new Map<Group, Rect>();
  const shown = (n: Node): boolean =>
    n.kind === "group" ? visible(n) : n.children.some(shown);
  const rec = (n: Node, r: Rect) => {
    if (n.kind === "group") {
      if (visible(n)) out.set(n, r);
      return;
    }
    const idx = n.children
      .map((_, i) => i)
      .filter((i) => shown(n.children[i]!));
    const total = idx.reduce((a, i) => a + (n.sizes[i] ?? 0), 0) || 1;
    let at = 0;
    for (const i of idx) {
      const f = (n.sizes[i] ?? 0) / total;
      const sub =
        n.dir === "row"
          ? { x: r.x + at * r.w, y: r.y, w: f * r.w, h: r.h }
          : { x: r.x, y: r.y + at * r.h, w: r.w, h: f * r.h };
      rec(n.children[i]!, sub);
      at += f;
    }
  };
  rec(root, { x: 0, y: 0, w: 1, h: 1 });
  return out;
}

/** El grupo vecino del que tiene al panel, hacia ese lado (el de más contacto), si hay. */
export function neighbor(
  root: Node,
  id: PanelId,
  side: Side,
  visible?: (g: Group) => boolean,
): Group | undefined {
  const rs = rects(root, visible);
  const g = groupOf(root, id);
  const me = g && rs.get(g);
  if (!me) return undefined;
  const eps = 1e-9;
  let best: Group | undefined;
  let bestOverlap = 0;
  for (const [o, r] of rs) {
    if (o === g) continue;
    const touches =
      side === "left"
        ? Math.abs(r.x + r.w - me.x) < eps
        : side === "right"
          ? Math.abs(me.x + me.w - r.x) < eps
          : side === "top"
            ? Math.abs(r.y + r.h - me.y) < eps
            : Math.abs(me.y + me.h - r.y) < eps;
    if (!touches) continue;
    const overlap =
      sideDir(side) === "row"
        ? Math.min(me.y + me.h, r.y + r.h) - Math.max(me.y, r.y)
        : Math.min(me.x + me.w, r.x + r.w) - Math.max(me.x, r.x);
    if (overlap > bestOverlap + eps) {
      bestOverlap = overlap;
      best = o;
    }
  }
  return best;
}

/**
 * Mover con el teclado: el panel pasa al grupo vecino hacia ese lado; si no
 * hay vecino y el grupo tiene otros paneles, se abre uno nuevo a ese lado.
 */
export function moveToward(
  root: Node,
  id: PanelId,
  side: Side,
  visible?: (g: Group) => boolean,
): Node {
  const n = neighbor(root, id, side, visible);
  if (n) return movePanel(root, id, n.active, "center");
  const g = groupOf(root, id);
  if (g && g.panels.length > 1)
    return movePanel(
      root,
      id,
      g.panels.find((p) => p !== id)!,
      side,
    );
  return root;
}

// ------------------------------------------------------------------ guardado

/**
 * Valida una disposición guardada contra los paneles que existen: cada uno
 * exactamente una vez. Los que falten (paneles nuevos) se agregan al grupo
 * del primero. Devuelve null si no se puede usar.
 */
export function parseLayout(
  json: unknown,
  known: readonly PanelId[],
): Node | null {
  const seen = new Set<PanelId>();
  const rec = (x: unknown, depth: number): Node | null => {
    if (!x || typeof x !== "object" || depth > 12) return null;
    const o = x as Record<string, unknown>;
    if (o.kind === "group") {
      if (!Array.isArray(o.panels)) return null;
      const panels: PanelId[] = [];
      for (const p of o.panels as unknown[]) {
        if (typeof p === "string" && known.includes(p) && !seen.has(p)) {
          seen.add(p);
          panels.push(p);
        }
      }
      if (!panels.length) return null;
      const active =
        typeof o.active === "string" && panels.includes(o.active)
          ? o.active
          : panels[0]!;
      return { kind: "group", panels, active };
    }
    if (o.kind === "split") {
      if (
        (o.dir !== "row" && o.dir !== "col") ||
        !Array.isArray(o.children) ||
        !Array.isArray(o.sizes) ||
        o.children.length !== o.sizes.length
      )
        return null;
      const children: Node[] = [];
      const sizes: number[] = [];
      const raw = o.sizes as unknown[];
      o.children.forEach((c, i) => {
        const r = rec(c, depth + 1);
        const s = raw[i];
        if (r) {
          children.push(r);
          sizes.push(
            typeof s === "number" && Number.isFinite(s) && s > 0 ? s : 0.1,
          );
        }
      });
      if (!children.length) return null;
      return tidy({
        kind: "split",
        dir: o.dir,
        children,
        sizes: normSizes(sizes),
      });
    }
    return null;
  };
  const root = rec(json, 0);
  if (!root) return null;
  const missing = known.filter((p) => !seen.has(p));
  if (!missing.length) return root;
  const first = groupsOf(root)[0]!;
  return mapGroup(root, first.panels[0]!, (g) => ({
    ...g,
    panels: [...g.panels, ...missing],
  }));
}
