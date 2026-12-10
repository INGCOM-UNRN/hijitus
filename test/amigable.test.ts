/**
 * Errores en español con friendly-traceback (src/runtime/amigable.py) y las
 * ruedas que instala el Worker (vendor/wheels). amigable.py es Python puro:
 * se prueba con CPython, con las mismas ruedas descomprimidas.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { WHEELS } from '../src/runtime/wheels.js';
import { validate } from '../src/runtime/protocol.js';

const runtimeDir = path.resolve(__dirname, '../src/runtime');
const wheelsDir = path.resolve(__dirname, '../vendor/wheels');
let site = '';

beforeAll(() => {
  site = mkdtempSync(path.join(tmpdir(), 'hijitus-ruedas-'));
  execFileSync('python3', ['-I', '-c', 'import sys, zipfile\nfor w in sys.argv[2:]: zipfile.ZipFile(w).extractall(sys.argv[1])', site, ...WHEELS.map((w) => path.join(wheelsDir, w))]);
});

type Explicacion = { sugerencia?: string; general?: string; causa?: string } | null;

/** Corre `code` como `<alumno>` y devuelve la explicación del error (null si no hubo o no hay friendly-traceback). */
function explicar(code: string, conRuedas = true): Explicacion {
  const script = `
import json, sys
sys.path[:0] = [${JSON.stringify(runtimeDir)}${conRuedas ? `, ${JSON.stringify(site)}` : ''}]
import amigable
src = sys.stdin.read()
try:
    exec(compile(src, "<alumno>", "exec"), {"__name__": "__main__"})
    print("null")
except BaseException as e:
    print(json.dumps(amigable.explicar(e, {"<alumno>": src})))
`;
  const out = execFileSync('python3', ['-I', '-c', script], { input: code, stdio: ['pipe', 'pipe', 'pipe'] }).toString('utf8');
  return JSON.parse(out.trimEnd().split('\n').at(-1)!);
}

describe('ruedas del Worker', () => {
  it('la lista coincide con vendor/wheels y con sus sumas', () => {
    expect([...WHEELS].sort()).toEqual(readdirSync(wheelsDir).filter((f) => f.endsWith('.whl')).sort());
    const sumas = Object.fromEntries(
      readFileSync(path.join(wheelsDir, 'SHA256SUMS'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => l.split(/\s+\*?/).reverse()),
    );
    for (const w of WHEELS) expect(createHash('sha256').update(readFileSync(path.join(wheelsDir, w))).digest('hex'), w).toBe(sumas[w]);
  });

  it('friendly-traceback trae el código y el español (la 0.7.63 de PyPI viene vacía)', () => {
    const out = execFileSync('python3', ['-I', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(site)}); import friendly_traceback, snoop; print(friendly_traceback.__version__)`]).toString();
    expect(out.trim()).toBe('0.7.61');
  });
});

describe('explicación de errores en español', () => {
  it('NameError: sugiere el nombre parecido', () => {
    const e = explicar('contador = 0\nprint(contadr)\n')!;
    expect(e.sugerencia).toBe('¿Quieres decir `contador`?');
    expect(e.causa).toContain('`contadr`');
  });

  it('TypeError al sumar un texto y un número: sugiere convertir', () => {
    const e = explicar('edad = "3"\nprint(edad + 1)\n')!;
    expect(e.sugerencia).toContain('convertir');
    expect(e.causa).toContain('concatenar');
  });

  it('IndexError: dice la longitud y los índices válidos', () => {
    const e = explicar('def f(lista):\n    return lista[3]\n\nf([1, 2])\n')!;
    expect(e.causa).toContain('longitud `2`');
  });

  it('UnboundLocalError: menciona global, con el código en su propio párrafo', () => {
    const e = explicar('n = 0\ndef sumar():\n    n = n + 1\nsumar()\n')!;
    expect(e.sugerencia).toContain('global n');
    expect(e.causa).toContain('\n\n    global n\n\n');
  });

  it('SyntaxError: el error de compilación también se explica', () => {
    const e = explicar('x = 1\nif x > 3\n    print(x)\n')!;
    expect(e.sugerencia).toBe('¿Olvidaste los dos puntos `:`?');
  });

  it('los párrafos quedan en una línea', () => {
    const e = explicar('print(1 / 0)\n')!;
    expect(e.general).not.toMatch(/[^\n]\n[^\n]/);
  });

  it('lo que friendly-traceback no reconoce no se muestra (pide reportarlo)', () => {
    const e = explicar('len(5)\n')!;
    expect(e.sugerencia).toBeUndefined();
    expect(e.causa).toBeUndefined();
    expect(e.general).toContain('TypeError');
  });

  it('sin friendly-traceback devuelve null (la UI usa el catálogo corto)', () => {
    expect(explicar('print(x)\n', false)).toBeNull();
  });

  it('la UI acepta la explicación solo como textos, recortados', () => {
    const m = validate({
      type: 'finished',
      status: 'error',
      error: { type: 'NameError', message: 'x', pos: null, traceback: '', amigable: { sugerencia: 'a'.repeat(5000), causa: 3, otra: 'x' } },
    }) as any;
    expect(m.error.amigable).toEqual({ sugerencia: 'a'.repeat(2000) });
    expect((validate({ type: 'finished', status: 'error', error: { type: 'E', message: '', pos: null, traceback: '', amigable: 'x' } }) as any).error.amigable).toBeUndefined();
    expect(validate({ type: 'traza', text: '>>> Call' })).toEqual({ type: 'traza', text: '>>> Call' });
  });
});
