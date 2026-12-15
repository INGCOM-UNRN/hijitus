import { describe, expect, it } from "vitest";
import {
  activate,
  group,
  groupOf,
  groupsOf,
  movePanel,
  movePanelToEdge,
  moveToward,
  neighbor,
  panelsOf,
  parseLayout,
  rects,
  removePanel,
  reorder,
  resize,
  split,
  type Node,
} from "../src/app/docklayout.js";

/** La disposición por omisión de hijitus: editor | bloques arriba, terminal | (consigna, variables, lienzo) abajo. */
const base = (): Node =>
  split(
    "col",
    [
      split("row", [group(["editor"]), group(["bloques"])], [0.4, 0.6]),
      split(
        "row",
        [group(["terminal"]), group(["consigna", "vars", "lienzo"], "vars")],
        [0.4, 0.6],
      ),
    ],
    [0.72, 0.28],
  );

/** Forma compacta para comparar: [dir, ...] y grupos como 'a|b*' (con * el activo). */
function shape(n: Node): unknown {
  if (n.kind === "group")
    return n.panels.map((p) => (p === n.active ? `${p}*` : p)).join("|");
  return [n.dir, ...n.children.map(shape)];
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
function sizesOk(n: Node): boolean {
  return (
    n.kind === "group" ||
    (Math.abs(sum(n.sizes) - 1) < 1e-9 &&
      n.children.length === n.sizes.length &&
      n.children.every(sizesOk))
  );
}

describe("disposición de los paneles", () => {
  it("superponer: un panel pasa a ser pestaña de otro grupo", () => {
    const r = movePanel(base(), "lienzo", "bloques", "center");
    expect(shape(r)).toEqual([
      "col",
      ["row", "editor*", "bloques|lienzo*"],
      ["row", "terminal*", "consigna|vars*"],
    ]);
    expect(sizesOk(r)).toBe(true);
  });

  it("dividir: un panel al costado de otro grupo", () => {
    const r = movePanel(base(), "consigna", "editor", "left");
    expect(shape(r)).toEqual([
      "col",
      ["row", "consigna*", "editor*", "bloques*"],
      ["row", "terminal*", "vars*|lienzo"],
    ]);
    // La mitad del lugar del editor (0,4) para cada uno.
    expect(
      (r as any).children[0].sizes.map((x: number) => +x.toFixed(3)),
    ).toEqual([0.2, 0.2, 0.6]);
    const abajo = movePanel(base(), "terminal", "bloques", "bottom");
    expect(shape(abajo)).toEqual([
      "col",
      ["row", "editor*", ["col", "bloques*", "terminal*"]],
      "consigna|vars*|lienzo",
    ]);
  });

  it("un grupo que queda vacío desaparece y su lugar lo toma el vecino", () => {
    const r = movePanel(base(), "terminal", "editor", "center");
    expect(shape(r)).toEqual([
      "col",
      ["row", "editor|terminal*", "bloques*"],
      "consigna|vars*|lienzo",
    ]);
    expect(sizesOk(r)).toBe(true);
    // El primero de una división le deja su lugar al siguiente.
    const s = removePanel(
      split("row", [group(["a"]), group(["b"]), group(["c"])], [0.2, 0.3, 0.5]),
      "a",
    ) as any;
    expect(s.sizes.map((x: number) => +x.toFixed(3))).toEqual([0.5, 0.5]);
  });

  it("dividir el propio grupo, y no hacer nada con un panel solo", () => {
    const r = movePanel(base(), "lienzo", "lienzo", "right");
    expect(shape(r)).toEqual([
      "col",
      ["row", "editor*", "bloques*"],
      ["row", "terminal*", "consigna|vars*", "lienzo*"],
    ]);
    expect(movePanel(base(), "editor", "editor", "left")).toEqual(base());
    expect(shape(movePanel(base(), "consigna", "vars", "center"))).toEqual([
      "col",
      ["row", "editor*", "bloques*"],
      ["row", "terminal*", "consigna*|vars|lienzo"],
    ]);
  });

  it("al borde de toda la disposición", () => {
    const r = movePanelToEdge(base(), "consigna", "left");
    expect(shape(r)).toEqual([
      "row",
      "consigna*",
      [
        "col",
        ["row", "editor*", "bloques*"],
        ["row", "terminal*", "vars*|lienzo"],
      ],
    ]);
    expect((r as any).sizes).toEqual([0.3, 0.7]);
  });

  it("cada panel queda una sola vez, con cualquier secuencia de movidas", () => {
    const ids = panelsOf(base());
    const zones = ["center", "left", "right", "top", "bottom"] as const;
    let r = base();
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let k = 0; k < 2000; k++) {
      const a = ids[rnd(ids.length)]!;
      const b = ids[rnd(ids.length)]!;
      r =
        k % 7 === 0
          ? movePanelToEdge(r, a, zones[1 + rnd(4)] as any)
          : movePanel(r, a, b, zones[rnd(5)]!);
      expect(panelsOf(r).sort()).toEqual([...ids].sort());
      expect(sizesOk(r)).toBe(true);
      for (const g of groupsOf(r)) expect(g.panels).toContain(g.active);
      // Ninguna división de un solo hijo ni anidada en la misma dirección.
      const check = (n: Node, parent?: string): void => {
        if (n.kind === "group") return;
        expect(n.children.length).toBeGreaterThan(1);
        expect(n.dir).not.toBe(parent);
        n.children.forEach((c) => check(c, n.dir));
      };
      check(r);
    }
  });

  it("activar, reordenar y cambiar tamaños con tope", () => {
    expect(groupOf(activate(base(), "lienzo"), "lienzo")!.active).toBe(
      "lienzo",
    );
    expect(groupOf(reorder(base(), "lienzo", 0), "lienzo")!.panels).toEqual([
      "lienzo",
      "consigna",
      "vars",
    ]);
    const r = resize(base(), [], 0, 1, 0.1) as any;
    expect(r.sizes.map((x: number) => +x.toFixed(3))).toEqual([0.82, 0.18]);
    const tope = resize(base(), [0], 0, 1, -5) as any;
    expect(tope.children[0].sizes[0]).toBeCloseTo(0.06);
  });

  it("vecinos y mover con el teclado", () => {
    expect(neighbor(base(), "editor", "right")!.panels).toEqual(["bloques"]);
    expect(neighbor(base(), "editor", "bottom")!.panels).toEqual(["terminal"]);
    expect(neighbor(base(), "editor", "left")).toBeUndefined();
    // El de abajo con más contacto: el editor (0–0,4) toca la terminal (0–0,4) y nada más.
    expect(neighbor(base(), "bloques", "bottom")!.panels).toEqual([
      "consigna",
      "vars",
      "lienzo",
    ]);
    expect(shape(moveToward(base(), "vars", "top"))).toEqual([
      "col",
      ["row", "editor*", "bloques|vars*"],
      ["row", "terminal*", "consigna|lienzo*"],
    ]);
    // Sin vecino: si el grupo tiene otros, abre uno nuevo a ese lado; si está solo, nada.
    expect(shape(moveToward(base(), "lienzo", "right"))).toEqual([
      "col",
      ["row", "editor*", "bloques*"],
      ["row", "terminal*", "consigna|vars*", "lienzo*"],
    ]);
    expect(moveToward(base(), "editor", "left")).toEqual(base());
  });

  it("los grupos ocultos no ocupan lugar", () => {
    const r = split(
      "row",
      [group(["guia"]), group(["editor"]), group(["bloques"])],
      [0.2, 0.4, 0.4],
    );
    const rs = rects(r, (g) => !g.panels.includes("guia"));
    expect([...rs.values()].map((x) => +x.w.toFixed(3))).toEqual([0.5, 0.5]);
    expect(
      neighbor(r, "editor", "left", (g) => !g.panels.includes("guia")),
    ).toBeUndefined();
  });

  it("guardado: se valida y se completan los paneles nuevos", () => {
    const known = panelsOf(base());
    expect(parseLayout(JSON.parse(JSON.stringify(base())), known)).toEqual(
      base(),
    );
    expect(parseLayout({ kind: "nada" }, known)).toBeNull();
    expect(parseLayout(null, known)).toBeNull();
    // Paneles desconocidos o repetidos se descartan; los que faltan van al primer grupo.
    const r = parseLayout(
      {
        kind: "split",
        dir: "row",
        children: [
          { kind: "group", panels: ["editor", "viejo", "editor"], active: "x" },
          { kind: "group", panels: ["terminal"] },
        ],
        sizes: [1, "a"],
      },
      known,
    )!;
    expect(shape(r)).toEqual([
      "row",
      "editor*|bloques|consigna|vars|lienzo",
      "terminal*",
    ]);
    expect(sizesOk(r)).toBe(true);
  });
});
