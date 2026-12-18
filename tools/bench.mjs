#!/usr/bin/env node
/**
 * Benchmark de SPEC §6.1 en condiciones de gama baja emuladas.
 *
 *   node tools/bench.mjs [--cpu 4] [--mbps 10] [--latency 40] [--out docs/rendimiento.md]
 *
 * - Build de producción con el gancho de pruebas (HIJITUS_TEST_HOOK=1), en
 *   dist-bench/, servido por `uv run hijitus-serve` con el ancho de banda y la
 *   latencia simulados en el servidor (así también alcanza a los pedidos del
 *   Worker de Pyodide, que la emulación de red del navegador no cubre).
 * - Chrome con la CPU ralentizada por CDP (Emulation.setCPUThrottlingRate).
 *
 * Cada métrica sigue la definición de la tabla de §6.1 ("desde → hasta").
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const CPU = Number(arg('cpu', '4'));
const MBPS = Number(arg('mbps', '10'));
const LATENCY = Number(arg('latency', '40'));
const OUT = arg('out', '');
const SAVE_BASELINE = arg('save-baseline', '');
const CHECK_BASELINE = arg('check', '');
const TOLERANCE = Number(arg('tolerance', '0.30'));
const OUT_DIR = 'dist-bench';
// Muestras por métrica de sincronización: con 40, el p95 es la 38.ª; con 15 era el máximo.
const SAMPLES = Number(arg('samples', '40'));

const p95 = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(s.length * 0.95) - 1)];
};

async function main() {
  process.env.NODE_ENV = 'production';
  process.env.HIJITUS_TEST_HOOK = '1';
  await build({ logLevel: 'silent', mode: 'production', build: { outDir: OUT_DIR, emptyOutDir: true } });

  const server = spawn('uv', ['run', 'hijitus-serve', '--dir', OUT_DIR, '--port', '0', '--quiet', '--limit-mbps', String(MBPS), '--latency-ms', String(LATENCY)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise((res, rej) => {
    let out = '';
    server.stdout.on('data', (d) => {
      out += d;
      const m = /http:\/\/[\d.]+:\d+\//.exec(out);
      // ?perf=1: la barra de estado muestra los tiempos de cada sincronización (M107).
      if (m) res(`${m[0]}?perf=1`);
    });
    server.on('exit', (c) => rej(new Error(`hijitus-serve terminó (${c})`)));
  });

  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
  const results = [];
  const record = (name, from, target, value, ok, note = '') => results.push({ name, from, target, value, ok, note });

  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

    // ---------------- primera visita (sin caché)
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('status')?.textContent?.startsWith('Sincronizado'), null, { timeout: 120_000 });
    const usable = await page.evaluate(() => performance.now());
    record('Editor usable, primera visita', `Navegación → texto y bloques editables (${MBPS} Mbps)`, '< 3 s', usable, usable < 3000);
    await page.waitForFunction(() => !document.getElementById('btn-run').disabled, null, { timeout: 300_000 });
    const pyFirst = await page.evaluate(() => performance.now());
    record('Pyodide listo, primera visita', `Navegación → RUN habilitado (${MBPS} Mbps)`, '< 20 s', pyFirst, pyFirst < 20_000);

    // ---------------- visita con caché (Service Worker + caché HTTP)
    await page.waitForTimeout(1500); // que el Service Worker termine de cachear
    await page.reload();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await page.waitForFunction(() => !document.getElementById('btn-run').disabled, null, { timeout: 120_000 });
    const pyCached = await page.evaluate(() => performance.now());
    record('Pyodide listo, visita con caché', 'Navegación → RUN habilitado', '< 4 s', pyCached, pyCached < 4000);

    // ---------------- texto → bloques (300 líneas)
    const src = readFileSync('test/corpus/11_anidado.py', 'utf8');
    let prog = '';
    while (prog.split('\n').length < 300) prog += src.replace(/busca/g, `busca${prog.length}`) + '\n';
    await page.evaluate((p) => {
      const v = window.__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: p } });
    }, prog);
    await page.waitForTimeout(2500);
    const t2b = [];
    for (let i = 0; i < SAMPLES; i++) {
      await page.evaluate((k) => {
        const v = window.__hijitus.view;
        const at = v.state.doc.toString().indexOf('contador = ');
        const end = v.state.doc.toString().indexOf('\n', at);
        v.dispatch({ changes: { from: at, to: end, insert: `contador = ${k}` } });
      }, i + 1);
      await page.waitForFunction((k) => window.__hijitus.view.state.doc.toString().includes(`contador = ${k}`), i + 1);
      await page.waitForTimeout(900);
      const status = await page.locator('#status').innerText();
      const m = /· ([\d.]+) ms/.exec(status);
      if (m) t2b.push(Number(m[1]));
    }
    const profText = await page.evaluate(() => window.__hijitus.profile().text);
    const v1 = p95(t2b);
    record('Texto → bloques', 'Fin del debounce de 300 ms → bloques dibujados, 300 líneas', '< 50 ms', v1, v1 < 50);

    // ---------------- bloques → texto
    const cpuprofile = process.argv.includes('--cpuprofile');
    if (cpuprofile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
      await cdp.send('Profiler.start');
    }
    const { times: b2t, profs: b2tProfs } = await page.evaluate(async (SAMPLES) => {
      const { ws, view } = window.__hijitus;
      const nums = ws.getAllBlocks(false).filter((b) => b.type === 'py_number');
      const times = [];
      const profs = [];
      // §6.1 mide desde el evento de Blockly (que Blockly entrega en un tick
      // posterior al cambio) hasta la transacción aplicada en CodeMirror.
      let tEvent = 0;
      ws.addChangeListener((e) => {
        if (e.type === 'change' && !tEvent) tEvent = performance.now();
      });
      for (let i = 0; i < SAMPLES; i++) {
        const b = nums[i % nums.length];
        const before = view.state.doc.toString();
        tEvent = 0;
        b.setFieldValue(String(100 + i), 'RAW');
        while (view.state.doc.toString() === before) await new Promise((r) => setTimeout(r, 0));
        // Medida exacta de §6.1, tomada dentro de la app: desde que llega el
        // evento de Blockly hasta que CodeMirror aplicó la transacción (detectar
        // el cambio desde acá agregaría la espera hasta la próxima tarea).
        const prof = window.__hijitus.profile().blocks;
        times.push((prof['espera evento→sync'] ?? 0) + prof['→ transacción']);
        profs.push(prof);
        void tEvent;
        await new Promise((r) => setTimeout(r, 50));
      }
      return { times, profs };
    }, SAMPLES);
    if (cpuprofile) {
      const { profile } = await cdp.send('Profiler.stop');
      // Tiempo propio por función (las 20 más pesadas), solo como guía.
      const self = new Map();
      const dt = profile.timeDeltas;
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, i) => {
        const n = byId.get(id);
        const f = n.callFrame;
        const k = `${f.functionName || '(anónima)'} ${f.url.split('/').pop()}:${f.lineNumber}`;
        self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
      });
      const top = [...self.entries()].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 20);
      console.log('perfil de CPU (bloques → texto, tiempo propio en ms):\n' + top.map(([k, v]) => `  ${v.toFixed(1).padStart(7)}  ${k}`).join('\n'));
    }
    const profBlocks = await page.evaluate(() => window.__hijitus.profile().blocks);
    const v2 = p95(b2t);
    record('Bloques → texto', 'Evento de Blockly → transacción aplicada en CodeMirror', '< 16 ms', v2, v2 < 16);
    if (process.argv.includes('--profile')) {
      const show = (t, o) => console.log(t + ': ' + Object.entries(o).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · '));
      show('perfil texto → bloques (ms, última)', profText);
      show('perfil bloques → texto (ms, última)', profBlocks);
      const dist = (xs) => [...xs].sort((a, b) => a - b).map((x) => x.toFixed(1)).join(' ');
      console.log('muestras texto → bloques (ms): ' + dist(t2b));
      console.log('muestras bloques → texto (ms): ' + dist(b2t));
      const worst = b2t.map((t, i) => [t, b2tProfs[i]]).sort((a, b) => b[0] - a[0]).slice(0, 3);
      for (const [t, p] of worst) show(`  peor muestra de bloques → texto (${t.toFixed(1)} ms)`, p);
    }

    // ---------------- paso del depurador (Modo A)
    await page.evaluate(() => {
      const v = window.__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: Array.from({ length: 40 }, (_, i) => `v${i} = ${i} * 2`).join('\n') + '\n' } });
    });
    await page.waitForTimeout(1500);
    await page.click('#btn-debug');
    await page.waitForFunction(() => window.__hijitus.runner().current === 'paused', null, { timeout: 30_000 });
    const steps = await page.evaluate(async () => {
      const { runner, runtime } = window.__hijitus;
      const r = runner();
      const times = [];
      for (let i = 0; i < 20; i++) {
        const before = document.querySelector('.cm-run-active')?.textContent;
        const t0 = performance.now();
        r.command(runtime.Cmd.STEP_OVER);
        // Hasta que el resaltado cambió en el texto y en los bloques.
        for (;;) {
          const now = document.querySelector('.cm-run-active')?.textContent;
          if (r.current === 'paused' && now && now !== before && document.querySelector('#blocks .blocklyHighlighted')) break;
          await new Promise((res) => requestAnimationFrame(res));
        }
        times.push(performance.now() - t0);
      }
      r.stop();
      return times;
    });
    const v3 = p95(steps);
    record('Paso del depurador', 'Clic → resaltado en ambas vistas (Modo A)', '< 100 ms', v3, v3 < 100);
    await page.waitForFunction(() => window.__hijitus.runner().current === 'idle', null, { timeout: 30_000 });

    // ---------------- Stop (peor caso: bucle que atrapa la interrupción)
    await page.evaluate(() => {
      const v = window.__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'while True:\n    pass\n' } });
    });
    await page.waitForTimeout(1000);
    await page.click('#btn-run');
    await page.waitForTimeout(500);
    const stopMs = await page.evaluate(async () => {
      const r = window.__hijitus.runner();
      const t0 = performance.now();
      r.stop();
      while (r.current !== 'idle') await new Promise((res) => setTimeout(res, 5));
      return performance.now() - t0;
    });
    record('Stop', 'Clic → listo para ejecutar de nuevo', '< 1,5 s', stopMs, stopMs < 1500);

    // ---------------- consola larga (M79): no es de §6.1, pero se mide igual
    await page.evaluate(() => {
      const v = window.__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'for i in range(100000):\n    print("línea", i)\n' } });
    });
    await page.waitForTimeout(1000);
    const consola = await page.evaluate(async () => {
      const r = window.__hijitus.runner();
      let worst = 0;
      let last = performance.now();
      let on = true;
      const tick = () => {
        const t = performance.now();
        worst = Math.max(worst, t - last);
        last = t;
        if (on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const t0 = performance.now();
      document.getElementById('btn-run').click();
      await new Promise((res) => setTimeout(res, 50));
      while (r.current !== 'idle') await new Promise((res) => setTimeout(res, 20));
      on = false;
      return { worst, total: performance.now() - t0 };
    });
    record(
      'Consola: 100.000 líneas (M79)',
      'Cuadro más largo mientras imprime',
      '< 100 ms',
      consola.worst,
      consola.worst < 100,
      `todo en ${(consola.total / 1000).toFixed(2).replace('.', ',')} s`,
    );
  } finally {
    await browser.close();
    server.kill();
  }

  const fmt = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(2).replace('.', ',')} s` : `${ms.toFixed(1).replace('.', ',')} ms`);
  const lines = [
    `Condiciones: CPU de la página ralentizada ×${CPU} (Chrome), red simulada de ${MBPS} Mbps con ${LATENCY} ms de latencia por pedido (en el servidor), build de producción.`,
    '',
    '| Métrica | Medida desde → hasta | Objetivo | Medido | ¿Cumple? |',
    '| --- | --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.name} | ${r.from} | ${r.target} | ${fmt(r.value)}${r.note ? ` (${r.note})` : ''} | ${r.ok ? 'sí' : '**no**'} |`),
  ];
  const md = lines.join('\n');
  console.log(md);
  if (OUT) writeFileSync(OUT, md + '\n');

  if (SAVE_BASELINE) {
    const data = {
      generatedAt: new Date().toISOString().slice(0, 10),
      conditions: { cpu: CPU, mbps: MBPS, latency: LATENCY, samples: SAMPLES },
      metrics: Object.fromEntries(results.map((r) => [r.name, Number(r.value.toFixed(2))])),
    };
    writeFileSync(SAVE_BASELINE, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`\nLínea de base guardada en ${SAVE_BASELINE}`);
  }

  if (CHECK_BASELINE) {
    const base = JSON.parse(readFileSync(CHECK_BASELINE, 'utf8'));
    const failures = [];
    for (const r of results) {
      const ref = base.metrics?.[r.name];
      if (typeof ref !== 'number') continue;
      // Umbral: +30 % sobre la línea de base, con piso de 5 ms de ruido para métricas muy chicas (p. ej. Stop).
      const limit = Math.max(ref * (1 + TOLERANCE), ref + 5);
      if (r.value > limit) {
        const pct = (((r.value - ref) / ref) * 100).toFixed(1);
        failures.push(`- ${r.name}: ${fmt(r.value)} (+${pct} % respecto de ${fmt(ref)}, límite ${fmt(limit)})`);
      }
    }
    if (failures.length) {
      console.error(`\nRegresión de rendimiento (> ${(TOLERANCE * 100).toFixed(0)} %):\n${failures.join('\n')}`);
      process.exitCode = 1;
    } else {
      console.log(`\nPresupuesto de rendimiento OK (tolerancia +${(TOLERANCE * 100).toFixed(0)} % respecto de ${CHECK_BASELINE}).`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
