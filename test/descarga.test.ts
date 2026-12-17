/** La fecha y la hora al descargar un archivo. */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { conMarcaDeTiempo, fechaLocal, MARCA } from '../src/app/descarga.js';

const d = new Date(2026, 11, 17, 8, 5, 9);
const m = `${MARCA}${fechaLocal(d)}`;

describe('marca de la descarga', () => {
  it('la fecha en hora local, con la zona', () => {
    expect(fechaLocal(d)).toMatch(/^2026-12-17 08:05:09 \(UTC[+-]\d\d:\d\d\)$/);
  });

  it('va arriba de todo', () => {
    expect(conMarcaDeTiempo('print(1)\n', d)).toBe(`${m}\nprint(1)\n`);
    expect(conMarcaDeTiempo('', d)).toBe(`${m}\n`);
    expect(conMarcaDeTiempo('x = 1', d)).toBe(`${m}\nx = 1`);
  });

  it('después del shebang y de la codificación, que siguen valiendo', () => {
    expect(conMarcaDeTiempo('#!/usr/bin/env python3\nprint(1)\n', d)).toBe(`#!/usr/bin/env python3\n${m}\nprint(1)\n`);
    expect(conMarcaDeTiempo('# -*- coding: latin-1 -*-\nx = 1\n', d)).toBe(`# -*- coding: latin-1 -*-\n${m}\nx = 1\n`);
    expect(conMarcaDeTiempo('#!/usr/bin/python\n# coding=utf-8\nx = 1\n', d)).toBe(`#!/usr/bin/python\n# coding=utf-8\n${m}\nx = 1\n`);
    expect(conMarcaDeTiempo('# Mi programa\n# vim: set fileencoding=utf-8 :\nx = 1\n', d)).toBe(`# Mi programa\n# vim: set fileencoding=utf-8 :\n${m}\nx = 1\n`);
  });

  it('una descarga de algo ya descargado reemplaza la marca, no suma otra', () => {
    const despues = new Date(2026, 11, 18, 10, 0, 0);
    const una = conMarcaDeTiempo('print(1)\n', d);
    const dos = conMarcaDeTiempo(una, despues);
    expect(dos).toBe(`${MARCA}${fechaLocal(despues)}\nprint(1)\n`);
    const cod = conMarcaDeTiempo('# coding: utf-8\nx = 1\n', d);
    expect(conMarcaDeTiempo(cod, despues)).toBe(`# coding: utf-8\n${MARCA}${fechaLocal(despues)}\nx = 1\n`);
  });

  it('el archivo sigue compilando igual en CPython, también con codificación', () => {
    for (const src of ['print("ñ")\n', '#!/usr/bin/env python3\n# -*- coding: utf-8 -*-\nprint("ñ")\n']) {
      const out = execFileSync('python3', ['-c', 'import sys; compile(sys.stdin.buffer.read(), "<x>", "exec"); print("ok")'], { input: conMarcaDeTiempo(src, d) });
      expect(out.toString().trim()).toBe('ok');
    }
  });
});
