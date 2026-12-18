import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  addFile,
  closeTab,
  entradasFileName,
  MAX_ENTRADAS,
  removeEntrada,
  saveEntrada,
  openFiles,
  reopenTab,
  copyName,
  duplicateWorkspace,
  exerciseFileName,
  fileNameError,
  findExercise,
  isWorkspace,
  legacyWorkspace,
  LEGACY_KEY,
  MAX_FILES,
  neighbor,
  newWorkspace,
  practiceId,
  practiceWorkspace,
  removeFile,
  renameFile,
  sanitizeFileName,
  uniqueFileName,
  updateFile,
  zipName,
} from '../src/app/project.js';
import { crc32, makeZip, readZip } from '../src/app/zip.js';

describe('proyectos con varios archivos', () => {
  it('el primer proyecto reutiliza la clave anterior (migración sin copiar)', () => {
    const ws = legacyWorkspace(1);
    expect(ws.archivos).toEqual([{ nombre: 'programa.py', clave: LEGACY_KEY }]);
    expect(ws.activo).toBe(LEGACY_KEY);
    expect(isWorkspace(ws)).toBe(true);
    expect(isWorkspace({ ...ws, archivos: [] })).toBe(false);
    expect(isWorkspace(null)).toBe(false);
  });

  it('valida los nombres: .py, sin carpetas ni espacios, únicos sin importar mayúsculas', () => {
    const ws = legacyWorkspace();
    expect(fileNameError('ejercicio_1.py', ws)).toBeNull();
    expect(fileNameError('año-2.py', ws)).toBeNull();
    expect(fileNameError('ejercicio', ws)).toMatch(/\.py/);
    expect(fileNameError('mi programa.py', ws)).toMatch(/sin espacios/);
    expect(fileNameError('../x.py', ws)).toMatch(/carpetas/);
    expect(fileNameError('1x.py', ws)).toMatch(/número/);
    expect(fileNameError('Programa.py', ws)).toMatch(/Ya hay/);
    // Renombrar un archivo a su mismo nombre no choca consigo mismo.
    expect(fileNameError('Programa.py', ws, LEGACY_KEY)).toBeNull();
  });

  it('agrega con nombre libre y deja activo el nuevo', () => {
    let ws = legacyWorkspace();
    const a = addFile(ws, 'programa.py', 'k1');
    ws = a.ws;
    expect(a.file).toEqual({ nombre: 'programa-2.py', clave: 'k1' });
    expect(ws.activo).toBe('k1');
    expect(uniqueFileName('programa.py', ws)).toBe('programa-3.py');
    expect(copyName('programa.py', ws)).toBe('programa-copia.py');
  });

  it('limpia nombres de archivos subidos', () => {
    expect(sanitizeFileName('C:\\tmp\\Mi Entrega (1).py')).toBe('Mi_Entrega_1.py');
    expect(sanitizeFileName('2024.py')).toBe('_2024.py');
    expect(sanitizeFileName('???')).toBe('programa.py');
    expect(fileNameError(sanitizeFileName('C:\\tmp\\Mi Entrega (1).py'), newWorkspace('x'))).toBeNull();
  });

  it('renombra sin cambiar la clave, y rechaza nombres inválidos', () => {
    const ws = renameFile(legacyWorkspace(), LEGACY_KEY, 'suma.py');
    expect(ws.archivos[0]).toEqual({ nombre: 'suma.py', clave: LEGACY_KEY });
    expect(() => renameFile(ws, LEGACY_KEY, 'suma')).toThrow(/\.py/);
  });

  it('al sacar el activo pasa al vecino; el único archivo no se saca', () => {
    let ws = legacyWorkspace();
    ws = addFile(ws, 'a.py', 'a').ws;
    ws = addFile(ws, 'b.py', 'b').ws;
    expect(removeFile(ws, 'b').activo).toBe('a');
    expect(removeFile({ ...ws, activo: 'a' }, 'a').activo).toBe('b');
    expect(removeFile({ ...ws, activo: 'a' }, 'b').activo).toBe('a');
    expect(() => removeFile(legacyWorkspace(), LEGACY_KEY)).toThrow(/al menos un archivo/);
    expect(neighbor(ws, 'b', 1).clave).toBe(LEGACY_KEY);
    expect(neighbor(ws, LEGACY_KEY, -1).clave).toBe('b');
  });

  it(`no pasa de ${MAX_FILES} archivos`, () => {
    let ws = legacyWorkspace();
    for (let i = 1; i < MAX_FILES; i++) ws = addFile(ws, `f${i}.py`, `k${i}`).ws;
    expect(() => addFile(ws, 'otro.py')).toThrow(/hasta/);
  });

  it('ejercicios de un banco: proyecto de práctica y archivo por ejercicio', () => {
    const ej = { banco: 'enunciados-python', id: 'par-o-impar', inicial: 'x = ___\n', pistas: 0 };
    let ws = practiceWorkspace('enunciados-python', { nombre: exerciseFileName('par-o-impar'), clave: 'k1', ejercicio: ej }, undefined, 5);
    expect(ws).toMatchObject({ id: practiceId('enunciados-python'), nombre: 'Práctica — enunciados-python', activo: 'k1', abierto: 5 });
    expect(ws.archivos[0]!.nombre).toBe('par-o-impar.py');
    expect(isWorkspace(ws)).toBe(true);
    expect(findExercise(ws, 'enunciados-python', 'par-o-impar')?.clave).toBe('k1');
    expect(findExercise(ws, 'otro-banco', 'par-o-impar')).toBeUndefined();
    // Si el nombre está ocupado, el ejercicio igual se encuentra por banco e id.
    ws = addFile(ws, 'par-o-impar.py', 'k2', { ...ej, id: 'otro' }).ws;
    expect(ws.archivos[1]!.nombre).toBe('par-o-impar-2.py');
    ws = updateFile(ws, 'k1', (f) => ({ ...f, ejercicio: { ...f.ejercicio!, pistas: 2 } }));
    expect(ws.archivos[0]!.ejercicio!.pistas).toBe(2);
    expect(isWorkspace({ ...ws, archivos: [{ nombre: 'a.py', clave: 'a', ejercicio: { banco: 'b' } }] })).toBe(false);
    expect(exerciseFileName('2-sumas')).toBe('_2-sumas.py');
  });

  it('nombre del zip del proyecto', () => {
    expect(zipName({ ...legacyWorkspace(), nombre: 'Guía 1: Condición' })).toBe('guia-1-condicion.zip');
    expect(zipName({ ...legacyWorkspace(), nombre: '¿?' })).toBe('proyecto.zip');
  });
});

describe('zip', () => {
  it('crc32 conocido', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('CPython lo lee: nombres UTF-8, comprimido y guardado tal cual', async () => {
    const enc = new TextEncoder();
    const largo = 'print("hola")\n'.repeat(200);
    const zip = await makeZip([
      { nombre: 'año.py', datos: enc.encode('x = "ñandú"\n'), fecha: new Date(2026, 11, 4, 10, 30, 0) },
      { nombre: 'largo.py', datos: enc.encode(largo) },
      { nombre: 'vacio.py', datos: new Uint8Array() },
    ]);
    const out = execFileSync(
      'python3',
      [
        '-c',
        `import sys, zipfile, io, json
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
print(json.dumps({i.filename: [z.read(i).decode(), i.compress_type, list(i.date_time)] for i in z.infolist()}))`,
      ],
      { input: zip },
    );
    const files = JSON.parse(out.toString()) as Record<string, [string, number, number[]]>;
    expect(files['año.py']![0]).toBe('x = "ñandú"\n');
    expect(files['año.py']![2]).toEqual([2026, 12, 4, 10, 30, 0]);
    expect(files['largo.py']![0]).toBe(largo);
    expect(files['largo.py']![1]).toBe(8); // deflate
    expect(files['vacio.py']).toEqual(['', 0, expect.any(Array)]);
    // M87: readZip lee lo que generó makeZip (deflate, stored y UTF-8).
    const read = await readZip(zip);
    const dec = new TextDecoder();
    expect(read.map((e) => [e.nombre, dec.decode(e.datos)])).toEqual([
      ['año.py', 'x = "ñandú"\n'],
      ['largo.py', largo],
      ['vacio.py', ''],
    ]);
  });

  it('cerrar la pestaña de un archivo no lo borra; la última no se cierra', () => {
    let ws = legacyWorkspace(1);
    const b = addFile(ws, 'b.py');
    const c = addFile(b.ws, 'c.py');
    ws = { ...c.ws, activo: b.file.clave };
    const cerrado = closeTab(ws, b.file.clave)!;
    expect(cerrado.archivos).toHaveLength(3);
    expect(cerrado.cerrados).toEqual([b.file.clave]);
    expect(cerrado.activo).toBe(c.file.clave); // el de la derecha
    expect(openFiles(cerrado).map((f) => f.nombre)).toEqual(['programa.py', 'c.py']);
    expect(neighbor(cerrado, c.file.clave, 1).nombre).toBe('programa.py');
    expect(isWorkspace(cerrado)).toBe(true);
    expect(closeTab(cerrado, b.file.clave)).toBeNull(); // ya cerrada
    const una = closeTab(cerrado, c.file.clave)!;
    expect(una.activo).toBe(LEGACY_KEY);
    expect(closeTab(una, LEGACY_KEY)).toBeNull(); // la última abierta
    // Reabrir, y borrar un archivo cerrado.
    expect(openFiles(reopenTab(una, b.file.clave)).map((f) => f.nombre)).toEqual(['programa.py', 'b.py']);
    expect(reopenTab(reopenTab(una, b.file.clave), c.file.clave).cerrados).toBeUndefined();
    expect(removeFile(una, b.file.clave).cerrados).toEqual([c.file.clave]);
    // Borrar el activo cuando los demás están cerrados: el siguiente se reabre.
    const solo = removeFile(una, LEGACY_KEY);
    expect(openFiles(solo)).toHaveLength(1);
    expect(solo.cerrados).toEqual([solo.archivos.find((f) => f.clave !== solo.activo)!.clave]);
  });

  it('duplicar un proyecto genera claves nuevas y quita la marca de guía (M86)', () => {
    const base = legacyWorkspace(1);
    const b = addFile(base, 'util.py');
    const src = {
      ...b.ws,
      nombre: 'Guía 1',
      banco: { id: 'prog1', raiz: 'https://ejemplo.edu.ar/' },
      guia: { id: 'g1', nombre: 'Guía 1' },
      entrega: { fecha: 123, sha256: { e1: 'abc' } },
      cerrados: [b.file.clave],
      archivos: b.ws.archivos.map((f, i) =>
        i === 0
          ? {
              ...f,
              ejercicio: { banco: 'prog1', id: 'e1', inicial: '', pistas: 1 },
              pruebas: 'casos: []\n',
              entradas: [{ nombre: 'uno', texto: '1\n' }],
            }
          : f,
      ),
    };
    let n = 0;
    const { workspace: copy, keyMap } = duplicateWorkspace(src, 'Guía 1 (copia)', 999, () => `k${++n}`);
    expect(copy.id).not.toBe(src.id);
    expect(copy.nombre).toBe('Guía 1 (copia)');
    expect(copy.guia).toBeUndefined();
    expect(copy.banco).toBeUndefined();
    expect(copy.entrega).toBeUndefined();
    expect(copy.archivos.map((f) => f.nombre)).toEqual(['programa.py', 'util.py']);
    for (const f of copy.archivos) {
      expect(src.archivos.some((o) => o.clave === f.clave)).toBe(false);
      expect(f.ejercicio).toBeUndefined();
    }
    expect(copy.archivos[0]!.pruebas).toBe('casos: []\n');
    expect(copy.archivos[0]!.entradas).toEqual([{ nombre: 'uno', texto: '1\n' }]);
    expect(copy.archivos[0]!.entradas).not.toBe(src.archivos[0]!.entradas);
    expect(copy.activo).toBe(keyMap.get(src.activo));
    expect(copy.cerrados).toEqual([keyMap.get(b.file.clave)]);
    expect(isWorkspace(copy)).toBe(true);
  });
});

describe('entradas guardadas (M76)', () => {
  const f = { nombre: 'programa.py', clave: 'archivo:1' };

  it('guardar agrega, o reemplaza la del mismo nombre; borrar la quita', () => {
    let g = saveEntrada(f, ' dos números ', '3\n4\n');
    g = saveEntrada(g, 'vacía', '');
    expect(g.entradas).toEqual([
      { nombre: 'dos números', texto: '3\n4\n' },
      { nombre: 'vacía', texto: '' },
    ]);
    g = saveEntrada(g, 'dos números', '5\n6\n');
    expect(g.entradas).toEqual([
      { nombre: 'vacía', texto: '' },
      { nombre: 'dos números', texto: '5\n6\n' },
    ]);
    g = removeEntrada(removeEntrada(g, 'vacía'), 'dos números');
    expect(g).toEqual(f);
    expect('entradas' in g).toBe(false);
  });

  it('se queda con las últimas MAX_ENTRADAS', () => {
    let g: typeof f & { entradas?: { nombre: string; texto: string }[] } = f;
    for (let i = 0; i < MAX_ENTRADAS + 5; i++) g = saveEntrada(g, `e${i}`, String(i));
    expect(g.entradas).toHaveLength(MAX_ENTRADAS);
    expect(g.entradas![0]!.nombre).toBe('e5');
  });

  it('el proyecto las valida, y un proyecto sin ellas sigue valiendo', () => {
    const w = newWorkspace('P');
    expect(isWorkspace(w)).toBe(true);
    const con = updateFile(w, w.activo, (x) => saveEntrada(x, 'a', '1'));
    expect(isWorkspace(con)).toBe(true);
    expect(isWorkspace(updateFile(w, w.activo, (x) => ({ ...x, entradas: [{ nombre: 1, texto: '' }] as never })))).toBe(false);
  });

  it('en el zip van al lado del programa', () => {
    expect(entradasFileName('suma.py')).toBe('suma.entradas.json');
    expect(entradasFileName('suma')).toBe('suma.entradas.json');
  });
});

