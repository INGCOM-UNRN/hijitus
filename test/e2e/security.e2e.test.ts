/**
 * Seguridad (SPEC §5, §6.3): un programa externo que llega a `js` por una
 * ruta indirecta no puede leer IndexedDB ni hacer fetch fuera del origen
 * estático cuando corre en el iframe aislado.
 */
import { launchBrowser, } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => process.env.DEBUG_E2E && process.stdout.write(`[${m.type()}] ${m.text()}\n`));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** Programa "malicioso": esquiva el gancho de importación y prueba el entorno. */
const ATTACK = `
import sys
r = []
# Rutas indirectas que esquivan el gancho de importación (§5): importlib no
# pasa por builtins.__import__, y sys.modules guarda lo ya cargado.
import importlib
try:
    js = importlib.import_module("js")
except Exception:
    js = sys.modules.get("js")
r.append("js:" + ("sí" if js is not None else "no"))
try:
    js.indexedDB.open("hijitus")
    r.append("idb:abierta")
except Exception as e:
    r.append("idb:bloqueada")
print(" ".join(r))
`;

/** Sonda de red (solo en el iframe: afuera, según el entorno, puede quedar colgada). */
const NET = `
import importlib
js = importlib.import_module("js")
try:
    x = js.XMLHttpRequest.new()
    x.open("GET", "https://example.com/", False)
    x.send()
    print("red:" + str(x.status))
except Exception as e:
    print("red:bloqueada")
`;

async function runIn(opts: object, program = ATTACK): Promise<{ out: string; env: string; status: string }> {
  return page.evaluate(
    async ([code, o]) => {
      const { Runtime } = (window as any).__hijitus.runtime;
      const rt = new Runtime('/pyodide/', { reserve: false, ...(o as object) });
      await rt.ready;
      let out = '';
      const status = await new Promise<string>((res) =>
        rt.on((e: any) => {
          if (e.type === 'stdout') out += e.text;
          if (e.type === 'finished') res(e.status);
        }) && rt.start(code, 'run'),
      );
      return { out: out.trim(), env: rt.env, status };
    },
    [program, opts] as const,
  );
}

describe('aislamiento de entregas de terceros', () => {
  it('sin iframe, la ruta indirecta llega a IndexedDB (por eso hace falta el aislamiento)', async () => {
    const r = await runIn({});
    expect(r.out).toContain('js:sí');
    expect(r.out).toContain('idb:abierta');
  });

  it('en el iframe aislado (origen opaco) no hay IndexedDB ni red hacia afuera', async () => {
    const r = await runIn({ sandbox: true });
    console.log(`iframe aislado en Modo ${r.env}: ${r.out}`);
    expect(r.status).toBe('ok');
    expect(r.out).toContain('idb:bloqueada');
    const net = await runIn({ sandbox: true }, NET);
    expect(net.out).toBe('red:bloqueada');
    expect(errors).toEqual([]);
  });
});

describe('archivos externos en la interfaz', () => {
  const state = (s: string, timeout = 30_000) =>
    page.waitForFunction((x) => (window as any).__hijitus.runner().current === x, s, { timeout });

  it('abrir un .py lo marca como externo y se ejecuta (y depura) aislado', async () => {
    await page.setInputFiles('#open', { name: 'entrega.py', mimeType: 'text/x-python', buffer: Buffer.from('n = input("¿n? ")\nprint(n * 2)\n') });
    await page.waitForFunction(() => (window as any).__hijitus.isExternal() === true);
    expect(await page.locator('#external').isVisible()).toBe(true);
    await state('idle', 60_000);
    // WebKit no deja aislado (crossOriginIsolated) un iframe de origen opaco: ahí el
    // archivo externo corre en el Modo C, con la entrada precargada y sin paso a paso.
    const env = await page.evaluate(() => (window as any).__hijitus.runner().env as string);
    if (env === 'C') {
      expect(await page.locator('#run-mode').getAttribute('title')).toContain('Ejecutar sin aislar');
      expect(await page.locator('#btn-debug').isDisabled()).toBe(true);
      await page.fill('#preload', 'ab');
      await page.click('#btn-run');
      await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('abab'), null, { timeout: 30_000 });
      await state('idle');
      // La entrada precargada no se repite en la terminal.
      expect(await page.locator('#console-out').textContent()).toBe('¿n? abab\n');
      expect(await page.locator('iframe[sandbox="allow-scripts"]').count()).toBeGreaterThanOrEqual(1);
      return;
    }
    expect(env).toBe('A');
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', 'ab');
    await page.press('#console-input input', 'Enter');
    await state('idle');
    expect(await page.locator('#console-out').innerText()).toBe('¿n? ab\nabab\n');
    // El iframe aislado existe y tiene origen opaco.
    expect(await page.locator('iframe[sandbox="allow-scripts"]').count()).toBeGreaterThanOrEqual(1);

    await page.click('#btn-debug');
    await state('paused');
    expect(await page.locator('.cm-run-active').allInnerTexts()).toEqual(['n = input("¿n? ")']);
    await page.click('#btn-stop');
    await state('idle');
  });

  it('la marca de externo se guarda con el proyecto; el aviso es solo al abrirlo; Ejecutar sin aislar la quita', async () => {
    await page.waitForTimeout(2600); // guardado automático
    await page.reload();
    await page.waitForFunction(() => (window as any).__hijitus?.isExternal?.() === true, null, { timeout: 30_000 });
    // Sigue aislado, pero el aviso ya se mostró al abrirlo: no vuelve.
    expect(await page.locator('#external').isVisible()).toBe(false);
    await page.click('#menubar >> text="Ejecutar"');
    await page.click('[role="menu"]:visible >> text=Ejecutar sin aislar');
    await page.waitForFunction(() => (window as any).__hijitus.isExternal() === false);
    expect(errors).toEqual([]);
  });
});

describe('CSP en la página principal (M48)', () => {
  it('bloquea un <script> inline inyectado y la página carga sin violaciones', async () => {
    const res = await page.evaluate(async () => {
      let violated = false;
      const onV = (e: SecurityPolicyViolationEvent) => {
        if (e.violatedDirective.startsWith('script-src')) violated = true;
      };
      document.addEventListener('securitypolicyviolation', onV);
      (window as any).__csp_probe = false;
      const s = document.createElement('script');
      s.textContent = 'window.__csp_probe = true;';
      document.body.append(s);
      await new Promise((r) => setTimeout(r, 100));
      s.remove();
      document.removeEventListener('securitypolicyviolation', onV);
      return { ran: Boolean((window as any).__csp_probe), violated };
    });
    expect(res.ran).toBe(false);
    expect(res.violated).toBe(true);
    expect(errors).toEqual([]);
  });
});
