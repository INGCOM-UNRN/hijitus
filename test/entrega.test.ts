import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import {
  armarEntrega,
  avisos,
  errorAlumno,
  importados,
  modulosImportados,
  nombreZip,
  resumen,
  separarCabecera,
  type DatosEntrega,
} from "../src/app/entrega.js";
import { sha256 } from "../src/app/sha.js";

const SUMA = "a = int(input())\nb = int(input())\nprint(a + b)  # ñandú\n";
const datos = async (): Promise<DatosEntrega> => ({
  banco: "enunciados-python",
  guia: { id: "primeros-programas", nombre: "Primeros programas" },
  alumno: { nombre: "Ana\nPérez", legajo: " 12345 " },
  fecha: new Date("2026-12-09T12:00:00Z"),
  ejercicios: [
    {
      id: "suma",
      titulo: "Suma",
      codigo: SUMA,
      inicial: "",
      pistas: 1,
      probado: {
        sha256: await sha256(SUMA),
        bien: 2,
        total: 2,
        fecha: 0,
        veredictos: [],
      },
    },
    {
      id: "par",
      titulo: "Par | impar",
      codigo: "n = 1\n",
      inicial: "",
      pistas: 0,
      probado: { sha256: "viejo", bien: 1, total: 2, fecha: 0, veredictos: [] },
    },
    {
      id: "resta",
      titulo: "Resta",
      codigo: "# inicial\n",
      inicial: "# inicial\n",
      pistas: 0,
    },
    { id: "mult", titulo: "Multiplicar", codigo: null, inicial: "", pistas: 0 },
  ],
});

describe("entregar la guía (§6)", () => {
  it("cada .py lleva la cabecera, sigue siendo Python válido y el sha256 es el del código", async () => {
    const { json, archivos } = await armarEntrega(await datos());
    expect(archivos.map((a) => a.nombre)).toEqual([
      "suma.py",
      "par.py",
      "resta.py",
    ]);
    const suma = archivos[0]!.texto;
    expect(suma.split("\n").slice(0, 7)).toEqual([
      "# --- hijitus: entrega ---",
      "# guía: Primeros programas (enunciados-python/primeros-programas)",
      "# ejercicio: Suma (suma)",
      "# alumno: Ana Pérez · legajo: 12345",
      "# fecha: 2026-12-09T12:00:00.000Z",
      `# sha256: ${await sha256(SUMA)}`,
      "# --- fin de la cabecera ---",
    ]);
    const { cabecera, codigo } = separarCabecera(suma);
    expect(codigo).toBe(SUMA);
    expect(cabecera!.sha256).toBe(json.ejercicios[0]!.sha256);
    expect(separarCabecera(SUMA)).toEqual({ cabecera: null, codigo: SUMA });
    // CPython: el .py compila y el sha256 del código (sin la cabecera) coincide.
    const out = execFileSync(
      "python3",
      [
        "-I",
        "-c",
        `import sys, hashlib\nt = sys.stdin.read()\ncompile(t, 'x', 'exec')\nfin = '# --- fin de la cabecera ---\\n'\nc = t[t.index(fin) + len(fin):]\nprint(hashlib.sha256(c.encode()).hexdigest())`,
      ],
      { input: suma, encoding: "utf8" },
    );
    expect(out.trim()).toBe(json.ejercicios[0]!.sha256);
  });

  it("entrega.json, los estados y los avisos", async () => {
    const { json } = await armarEntrega(await datos());
    expect(json.alumno).toEqual({ nombre: "Ana Pérez", legajo: "12345" });
    expect(
      json.ejercicios.map((e) => [
        e.id,
        e.estado,
        e.archivo,
        e.pruebas?.al_dia ?? null,
      ]),
    ).toEqual([
      ["suma", "bien", "suma.py", true],
      ["par", "empezado", "par.py", false],
      ["resta", "nuevo", "resta.py", null],
      ["mult", "nuevo", null, null],
    ]);
    expect(avisos(json)).toEqual([
      "2 ejercicios no tienen código tuyo: Resta, Multiplicar.",
      "Un ejercicio no se probó con su código de ahora: Par | impar.",
    ]);
    const md = resumen(json);
    expect(md).toContain("| ✔ | Suma | suma.py | 2/2 | 1 |");
    expect(md).toContain(
      "| ◐ | Par \\| impar | par.py | 1/2 (de otra versión) | 0 |",
    );
    expect(md).toContain("| ○ | Multiplicar | (sin código) | — | 0 |");
  });

  it("nombre del zip y datos del alumno", () => {
    expect(nombreZip("primeros-programas", "FAI-1234 / b")).toBe(
      "primeros-programas-FAI-1234-b.zip",
    );
    expect(nombreZip("Guía 1", "ñ")).toBe("Guia-1-n.zip");
    expect(errorAlumno({ nombre: " ", legajo: "1" })).toBe(
      "Escribí tu nombre y apellido.",
    );
    expect(errorAlumno({ nombre: "Ana", legajo: "" })).toBe(
      "Escribí tu legajo.",
    );
    expect(errorAlumno({ nombre: "Ana", legajo: "---" })).toBe(
      "El legajo tiene que tener letras o números.",
    );
    expect(errorAlumno({ nombre: "Ana", legajo: "123" })).toBeNull();
  });

  it("M22: los archivos que importa cada ejercicio van al lado, sin cabecera, y entrega.json los nombra", async () => {
    const proyecto = new Map([
      ["suma.py", "from util import doble\nimport math, extra as e  # no es del proyecto: math\n"],
      ["util.py", "import extra\n\ndef doble(x):\n    return 2 * x\n"],
      ["extra.py", "Y = 1\n"],
      ["otro.py", "import util\n"],
    ]);
    expect(modulosImportados(proyecto.get("suma.py")!)).toEqual(["util", "math", "extra"]);
    // Transitivos y sin repetir; no el propio ni lo que no es del proyecto.
    expect(importados(proyecto.get("suma.py")!, proyecto, "suma.py").map((f) => f.nombre)).toEqual(["util.py", "extra.py"]);
    expect(importados("import suma\n", proyecto, "suma.py")).toEqual([]);
    const d = await datos();
    d.ejercicios[0]!.importa = importados(proyecto.get("suma.py")!, proyecto, "suma.py");
    // Uno con el nombre de un ejercicio no entra: manda el ejercicio.
    d.ejercicios[1]!.importa = [{ nombre: "suma.py", texto: "x" }, { nombre: "util.py", texto: proyecto.get("util.py")! }];
    const { json, archivos } = await armarEntrega(d);
    expect(archivos.map((a) => a.nombre)).toEqual(["suma.py", "util.py", "extra.py", "par.py", "resta.py"]);
    expect(archivos.find((a) => a.nombre === "util.py")!.texto).toBe(proyecto.get("util.py"));
    expect(json.ejercicios.map((e) => e.importa ?? null)).toEqual([["util.py", "extra.py"], ["util.py"], null, null]);
    expect(json.formato).toBe(1);
  });
});
