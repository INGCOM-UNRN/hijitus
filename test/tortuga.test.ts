/**
 * Módulo `turtle` compatible (SPEC §3.3): src/runtime/tortuga.py es Python
 * puro, así que su semántica se prueba con CPython, y las operaciones que
 * emite pasan por la misma validación que la UI (protocol.validDrawOp).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validDrawOp, validate } from '../src/runtime/protocol.js';
import { loadCorpus } from './helpers.js';

const runtimeDir = path.resolve(__dirname, '../src/runtime');

/** Corre `code` con un módulo turtle nuevo; devuelve lo impreso, las operaciones y las esperas. */
function turtle(code: string): { out: unknown; ops: any[]; sleeps: number[] } {
  const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(runtimeDir)})
import tortuga
ops, sleeps, out = [], [], []
sys.modules["turtle"] = tortuga.make(ops.append, sleeps.append)
def show(x): out.append(x)
exec(compile(sys.stdin.read(), "<alumno>", "exec"), {"show": show})
print(json.dumps({"out": out, "ops": ops, "sleeps": sleeps}))
`;
  // El resultado es la última línea: antes puede estar lo que imprima el programa.
  const stdout = execFileSync('python3', ['-I', '-c', script], { input: code, stdio: ['pipe', 'pipe', 'pipe'] }).toString('utf8');
  return JSON.parse(stdout.trimEnd().split('\n').at(-1)!);
}

function error(code: string): string {
  try {
    turtle(code);
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr);
  }
  return '';
}

describe('turtle sobre el lienzo', () => {
  it('cuadrado: vuelve al origen, con la misma orientación, y dibuja en coordenadas del lienzo', () => {
    const r = turtle('import turtle\nfor i in range(4):\n    turtle.forward(100)\n    turtle.left(90)\nshow(turtle.position())\nshow(turtle.heading())\n');
    expect(r.out).toEqual([[0, 0], 0]);
    const lines = r.ops.filter((o) => o.op === 'linea');
    expect(lines).toHaveLength(4);
    // Origen en el centro (200, 150) y la y hacia arriba.
    expect(lines[0]).toMatchObject({ x1: 200, y1: 150, x2: 300, y2: 150 });
    expect(lines[1].x2).toBeCloseTo(300);
    expect(lines[1].y2).toBeCloseTo(50);
  });

  it('circle: centro a la izquierda, vuelve al punto de partida; con arco gira lo pedido', () => {
    const r = turtle('import turtle\nturtle.circle(50)\nshow(turtle.position())\nturtle.circle(50, 90)\nshow(round(turtle.heading()))\nshow([round(v) for v in turtle.position()])\n');
    expect(r.out).toEqual([[0, 0], 90, [50, 50]]);
  });

  it('pluma, goto, colores (nombre, tupla y colormode 255) y velocidades', () => {
    const r = turtle(
      'import turtle\nt = turtle.Turtle()\nt.penup()\nt.goto(10, 20)\nt.pendown()\nt.setx(30)\n' +
        't.color((1, 0, 0.5))\nshow(t.pencolor())\nturtle.colormode(255)\nt.pencolor(0, 255, 0)\nshow(t.color())\n' +
        't.speed("fastest")\nshow(t.speed())\nt.speed(20)\nshow(t.speed())\nshow(t.distance(0, 0) > 30)\n',
    );
    expect(r.out).toEqual(['#ff0080', ['#00ff00', '#ff0080'], 0, 0, true]);
    // penup: el goto no dibuja; el setx sí.
    expect(r.ops.filter((o) => o.op === 'linea')).toHaveLength(1);
  });

  it('relleno: begin_fill/end_fill emite el polígono con el color de relleno y su borde', () => {
    const r = turtle('import turtle\nturtle.color("red", "yellow")\nturtle.begin_fill()\nfor i in range(3):\n    turtle.forward(50)\n    turtle.left(120)\nturtle.end_fill()\nshow(turtle.filling())\n');
    const polys = r.ops.filter((o) => o.op === 'poligono');
    expect(polys.map((p) => [p.color, p.relleno])).toEqual([
      ['yellow', true],
      ['red', false],
    ]);
    expect(polys[0].puntos).toHaveLength(4);
    expect(r.out).toEqual([false]);
  });

  it('anima con esperas según la velocidad; speed(0) y tracer(0) no esperan', () => {
    expect(turtle('import turtle\nturtle.forward(10)\n').sleeps).toEqual([0.02]);
    expect(turtle('import turtle\nturtle.speed(0)\nturtle.forward(10)\n').sleeps).toEqual([]);
    expect(turtle('import turtle\nturtle.tracer(0)\nturtle.forward(10)\nturtle.done()\n').sleeps).toEqual([]);
  });

  it('el cursor viaja como operación `tortuga` (visible, posición y ángulo del lienzo)', () => {
    const r = turtle('import turtle\nturtle.left(90)\nturtle.hideturtle()\n');
    const cur = r.ops.filter((o) => o.op === 'tortuga');
    expect(cur.at(-2)).toMatchObject({ x: 200, y: 150, angulo: -90, visible: true });
    expect(cur.at(-1)!.visible).toBe(false);
  });

  it('errores claros en español', () => {
    expect(error('import turtle\nturtle.forward("diez")\n')).toContain('la distancia tiene que ser un número');
    expect(error('import turtle\nturtle.color((2, 0, 0))\n')).toContain('cada componente del color va de 0 a 1');
    expect(error('import turtle\nturtle.speed("rapidísimo")\n')).toContain('velocidad desconocida');
  });

  it('todas las operaciones que emite pasan la validación de la UI', () => {
    const r = turtle(
      'import turtle\ns = turtle.Screen()\ns.bgcolor("lightblue")\nturtle.begin_fill()\nturtle.circle(30)\nturtle.end_fill()\n' +
        'turtle.dot(10, "red")\nturtle.write("hola ñ", align="center", font=("Arial", 12, "normal"))\nturtle.clear()\n',
    );
    const kinds = new Set(r.ops.map((o) => o.op));
    expect([...kinds].sort()).toEqual(['circulo', 'fondo', 'limpiar', 'linea', 'poligono', 'texto', 'tortuga']);
    for (const o of r.ops) expect(validDrawOp(o), JSON.stringify(o)).not.toBeNull();
    expect(validDrawOp(r.ops.find((o) => o.op === 'texto'))).toMatchObject({ alinear: 'center' });
  });
});

describe('validación de las operaciones nuevas (§5)', () => {
  it('descarta polígonos y cursores malformados, y acota los valores', () => {
    expect(validDrawOp({ op: 'poligono', puntos: [[0, 0]], color: 'red' })).toBeNull();
    expect(validDrawOp({ op: 'poligono', puntos: [[0, 0], ['x', 1]], color: 'red' })).toBeNull();
    expect(validDrawOp({ op: 'poligono', puntos: Array.from({ length: 5000 }, () => [1, 1]) })).toMatchObject({ puntos: { length: 2000 } });
    expect(validDrawOp({ op: 'tortuga', id: 1, x: 0, y: 0 })).toBeNull();
    expect(validDrawOp({ op: 'texto', x: 0, y: 0, texto: 'a', alinear: '<script>' })).not.toHaveProperty('alinear');
    expect(validDrawOp({ op: 'fondo', color: 'x'.repeat(100) })).toEqual({ op: 'fondo', color: 'black' });
  });

  it('el aviso de espera se acota a 60 s', () => {
    expect(validate({ type: 'sleep', ms: 1e9 })).toEqual({ type: 'sleep', ms: 60_000 });
    expect(validate({ type: 'sleep', ms: 'mucho' })).toBeNull();
  });
});

describe('heurística de memoria (§5)', () => {
  it('suma solo lo atribuido a Workers dedicados', async () => {
    const { workerBytes } = await import('../src/runtime/memguard.js');
    expect(
      workerBytes({
        breakdown: [
          { bytes: 100, attribution: [{ scope: 'Window', url: 'http://x/' }] },
          { bytes: 40, attribution: [{ scope: 'DedicatedWorkerGlobalScope', url: 'http://x/w.js' }] },
          { bytes: 2, attribution: [{ scope: 'DedicatedWorkerGlobalScope' }] },
          { bytes: 7, attribution: [] },
        ],
      }),
    ).toBe(42);
  });

  it('fuera de un contexto aislado no hay medición', async () => {
    const { defaultMemoryMeter } = await import('../src/runtime/memguard.js');
    expect(defaultMemoryMeter()).toBeUndefined();
  });
});

describe('programas del corpus con turtle', () => {
  for (const { name, src } of loadCorpus({ synthetic: false }).filter((c) => /^import turtle$/m.test(c.src))) {
    it(`${name}: corre y todas sus operaciones son válidas`, () => {
      const r = turtle(src);
      expect(r.ops.length).toBeGreaterThan(10);
      for (const op of r.ops) expect(validDrawOp(op), JSON.stringify(op)).not.toBeNull();
    });
  }
});
