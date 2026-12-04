import { describe, expect, it } from 'vitest';
import { consignaAddress, decodeText, encodeText, fetchConsigna, MAX_DECODED, readShareHash, shareHash } from '../src/app/share.js';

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

describe('consigna por dirección', () => {
  const base = 'https://ide.example.edu/hijitus/';

  it('la dirección viaja codificada en el enlace, o en texto plano', async () => {
    const hash = await shareHash({ codigo: 'x = 1\n', consignaUrl: 'https://raw.example.org/curso/ej1.md' });
    expect(hash).toMatch(/^codigo=[\w-]+&consigna-url=[\w-]+$/);
    expect(await readShareHash(hash)).toEqual({ codigo: 'x = 1\n', consignaUrl: 'https://raw.example.org/curso/ej1.md' });
    expect(await readShareHash(`consigna-url-texto=${encodeURIComponent(' consignas/ej2.md ')}`)).toEqual({ consignaUrl: 'consignas/ej2.md' });
  });

  it('si el enlace trae la consigna como texto, gana el texto', async () => {
    const hash = await shareHash({ consigna: 'hola', consignaUrl: 'https://x.org/a.md' });
    expect(await readShareHash(hash)).toEqual({ consigna: 'hola' });
  });

  it('solo https o el mismo origen del IDE', () => {
    expect(consignaAddress('https://raw.example.org/a.md', base).href).toBe('https://raw.example.org/a.md');
    expect(consignaAddress('consignas/ej1.md', base).href).toBe('https://ide.example.edu/hijitus/consignas/ej1.md');
    expect(consignaAddress('http://localhost:8000/c.md', base).href).toBe('http://localhost:8000/c.md');
    expect(() => consignaAddress('http://otro.example.org/a.md', base)).toThrow(/https/);
    expect(() => consignaAddress('javascript:alert(1)', base)).toThrow(/https/);
    expect(() => consignaAddress('data:text/plain,hola', base)).toThrow(/https/);
    expect(() => consignaAddress('https://user:pw@x.org/a.md', base)).toThrow(/usuario/);
  });

  it('descarga sin cookies y con tope de tamaño', async () => {
    let init: RequestInit | undefined;
    const ok = (async (_u: string, i?: RequestInit) => {
      init = i;
      return new Response('# Hola');
    }) as unknown as typeof fetch;
    expect(await fetchConsigna('https://x.org/a.md', base, ok)).toBe('# Hola');
    expect(init?.credentials).toBe('omit');
    const big = (async () => new Response('a'.repeat(MAX_DECODED + 1))) as unknown as typeof fetch;
    await expect(fetchConsigna('https://x.org/a.md', base, big)).rejects.toThrow(/demasiado grande/);
    const missing = (async () => new Response('no', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchConsigna('https://x.org/a.md', base, missing)).rejects.toThrow(/404/);
    const cors = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchConsigna('https://x.org/a.md', base, cors)).rejects.toThrow(/CORS/);
  });
});
