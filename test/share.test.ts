import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, MAX_DECODED, readShareHash, shareHash } from '../src/app/share.js';

describe('enlaces con el programa en la URL', () => {
  it('ida y vuelta con tildes, ñ, emojis y saltos de línea', async () => {
    const src = 'año = int(input("¿Año? "))\nprint("🐍", año)\n';
    const enc = await encodeText(src);
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeText(enc)).toBe(src);
  });

  it('el fragmento lleva código y consigna, y se vuelve a leer igual', async () => {
    const s = { codigo: 'print(1)\n', consigna: '# Ejercicio\n\nSumá **dos** números.' };
    const hash = await shareHash(s);
    expect(hash).toMatch(/^codigo=[\w-]+&consigna=[\w-]+$/);
    expect(await readShareHash('#' + hash)).toEqual(s);
  });

  it('sin consigna, el fragmento solo trae el código', async () => {
    expect(await shareHash({ codigo: 'x = 1\n' })).toMatch(/^codigo=[\w-]+$/);
    expect(await shareHash({ codigo: 'x = 1\n', consigna: '' })).toMatch(/^codigo=[\w-]+$/);
  });

  it('variantes en texto plano para escribir el enlace a mano', async () => {
    const hash = `#codigo-texto=${encodeURIComponent('print("hola")\r\n')}&consigna-texto=${encodeURIComponent('Decí *hola*')}`;
    expect(await readShareHash(hash)).toEqual({ codigo: 'print("hola")\n', consigna: 'Decí *hola*' });
  });

  it('un fragmento ajeno no es un enlace de hijitus', async () => {
    expect(await readShareHash('')).toBeNull();
    expect(await readShareHash('#seccion-2')).toBeNull();
  });

  it('un enlace dañado da un error que se puede mostrar', async () => {
    await expect(readShareHash('#codigo=%%%')).rejects.toThrow(/no se pudo leer el programa/);
    await expect(readShareHash('#codigo=AAAA')).rejects.toThrow(/no se pudo leer el programa/);
  });

  it('un texto comprimido que se infla de más se rechaza', async () => {
    const bomb = await encodeText('a'.repeat(MAX_DECODED + 10));
    expect(bomb.length).toBeLessThan(5000);
    await expect(decodeText(bomb)).rejects.toThrow(/demasiado grande/);
  });
});
