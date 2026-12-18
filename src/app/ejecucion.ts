/**
 * Ejecución y depuración (M17; SPEC §4): el Service Worker, el runtime, los
 * botones y atajos, y los archivos externos que corren aislados (§5).
 */
import { limite, onLimite } from './limite.js';
import { ctl, dock, status, view, ws } from './ctx.js';
import { modeCHint, Runner, type RunState } from './run.js';
import { mostrarCodigoEnPausa, setInsignia } from './actividad.js';
import { setTitleRunState } from './titulo.js';
import { detectEnv, modeAAvailable, Runtime } from '../runtime/host.js';
import { Cmd } from '../runtime/protocol.js';
import { runToHere, showSelected, toggleBreakpointHere } from './canvas.js';
import { activate, downloadBlob, editorStateOf, projectSources, scheduleSave } from './files.js';
import { renderTabs } from './tabs.js';

// ------------------------------------------------------------------ ejecución y depuración (SPEC §4)

/**
 * Service Worker (§3.1, §3.2): caché PWA y, en hostings que no envían
 * COOP/COEP, aislamiento entre orígenes. Si la página no está aislada, se
 * recarga una sola vez para que el Service Worker agregue los headers
 * (Modo A); si aun así no queda aislada (p. ej. en un iframe de un LMS),
 * sigue con el Modo B. Sin Service Worker (origen opaco, `file://`), Modo C.
 */
const RELOAD_KEY = 'hijitus-coi-reload';

/** Pyodide, servido desde el mismo origen y bajo la ruta de publicación. */
const PYODIDE_URL = `${import.meta.env.BASE_URL}pyodide/`;

async function ensureServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const setup = (async () => {
    await sw.register(`${import.meta.env.BASE_URL}hijitus-sw.js`);
    await sw.ready;
    if (sw.controller) return;
    // El Service Worker reclama la página al activarse (clients.claim()).
    await new Promise<void>((res) => sw.addEventListener('controllerchange', () => res(), { once: true }));
  })();
  // Si el navegador bloquea los Service Workers, `ready` nunca resuelve: Modo C.
  await Promise.race([setup.catch(() => {}), new Promise((res) => setTimeout(res, 3000))]);
  const wantIsolation = new URLSearchParams(location.search).get('coi') !== '0';
  if (!modeAAvailable() && sw.controller && wantIsolation && !sessionStorage.getItem(RELOAD_KEY)) {
    sessionStorage.setItem(RELOAD_KEY, '1');
    location.reload();
    await new Promise(() => {}); // la página se va
  }
}

/** `?jspi=1`: probar la variante JSPI en lugar del Modo B (en evaluación, §3.2). */
const preferJspi = new URLSearchParams(location.search).get('jspi') === '1';

/**
 * Pyodide (≈10 MB) empieza a bajar recién cuando el editor es usable: en la
 * primera visita con poco ancho de banda, no le compite al editor (§6.1).
 */
export let markEditorReady: () => void = () => {};

const editorReady = new Promise<void>((res) => (markEditorReady = res));

export let runtimePromise: Promise<Runtime | null>;

let triggerRuntimeLoad: (() => void) | null = null;

/**
 * Si se entró en modo apunte (`#apunte=…`), Pyodide se carga en segundo plano
 * después de mostrar el texto (o apenas el usuario ejecute un ejemplo).
 */
export function ensureRuntime(): Promise<Runtime | null> {
  triggerRuntimeLoad?.();
  return runtimePromise;
}

/**
 * Ejecuta un ejemplo confiable del Apunte en el runtime principal (sin
 * aislamiento, SPEC §5), sin modificar los archivos del estudiante.
 */
export async function runApunteSnippet(
  code: string,
  mode: 'run' | 'debug',
  opts: { inputs?: string[]; memory?: boolean; label?: string } = {},
): Promise<boolean> {
  const rt = await ensureRuntime();
  if (!rt) {
    status([{ text: 'Python no está disponible para ejecutar el ejemplo.', cls: 'warn' }]);
    return false;
  }
  await rt.ready;
  if (external) r.attach(rt);
  return r.startEphemeral(code, mode, opts);
}

export const MODE_TEXT = {
  A: 'Modo A',
  B: 'Modo B (sin memoria compartida)',
  C: 'Modo C (mínimo: la entrada se escribe antes y no hay paso a paso)',
  J: 'Modo J (JSPI, en evaluación)',
};

/** Qué significa cada modo, para el `title` de la barra de estado (M107). */
const MODE_HINT = {
  A: 'Modo A: la ejecución completa, con paso a paso y entrada mientras corre el programa.',
  B: 'Modo B: el navegador no deja compartir memoria con el programa; la entrada y el paso a paso pasan por un intermediario y son un poco más lentos.',
  J: 'Modo J: JSPI, una forma nueva de esperar la entrada que se está evaluando (?jspi=1).',
} as const;

export const buttons = {
  run: document.getElementById('btn-run') as HTMLButtonElement,
  debug: document.getElementById('btn-debug') as HTMLButtonElement,
  over: document.getElementById('btn-over') as HTMLButtonElement,
  into: document.getElementById('btn-into') as HTMLButtonElement,
  out: document.getElementById('btn-out') as HTMLButtonElement,
  stop: document.getElementById('btn-stop') as HTMLButtonElement,
  here: document.getElementById('btn-here') as HTMLButtonElement,
  casos: document.getElementById('btn-casos') as HTMLButtonElement,
};

const modeLabel = document.getElementById('run-mode')!;

const runLabel = buttons.run.querySelector('.lbl')!;
let waitingInput = false;
let unreadOutput = false;

function refreshTerminalBadge() {
  if (waitingInput) setInsignia('terminal', '⌨', 'espera entrada');
  else if (unreadOutput) setInsignia('terminal', '•', 'salida nueva');
  else setInsignia('terminal', null);
}

function onRunState(s: RunState) {
  buttons.run.disabled = !(s === 'idle' || s === 'paused');
  // En pausa, el mismo botón continúa (F5), como en VS Code.
  buttons.run.classList.toggle('paused', s === 'paused');
  runLabel.textContent = s === 'paused' ? 'Continuar' : 'Ejecutar';
  buttons.run.title = s === 'paused' ? 'Continuar hasta el próximo breakpoint (F5)' : 'Ejecutar (F5)';
  buttons.debug.disabled = s !== 'idle';
  const varsEmptyDbg = document.getElementById('vars-empty-debug') as HTMLButtonElement | null;
  if (varsEmptyDbg) varsEmptyDbg.disabled = buttons.debug.disabled;
  for (const b of [buttons.over, buttons.into, buttons.out, buttons.here]) b.disabled = s !== 'paused';
  buttons.stop.disabled = !(s === 'running' || s === 'paused' || s === 'input');
  buttons.casos.disabled = s !== 'idle';
  dock.setWaiting('terminal', s === 'input');
  waitingInput = s === 'input';
  refreshTerminalBadge();
  setTitleRunState(s);
  if (s === 'paused') mostrarCodigoEnPausa();
  if (s === 'input') status([{ text: 'Esperando entrada (input())…', cls: 'warn' }]);
  const env = runner?.env;
  if (env === 'C') buttons.debug.disabled = true;
  renderTabs();
  modeLabel.textContent = s === 'unavailable' ? 'Ejecución no disponible' : s === 'loading' ? 'Cargando Python…' : env ? MODE_TEXT[env] : '';
  if (env === 'C') modeLabel.title = modeCHint();
  else if (env) modeLabel.title = MODE_HINT[env];
  else modeLabel.removeAttribute('title');
  // Embebido en un LMS sin Modo A: se ofrece abrir en pestaña nueva (§3.2).
  if (env && env !== 'A' && window.top !== window) {
    const a = document.createElement('a');
    a.href = location.href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Abrir en pestaña nueva';
    modeLabel.append(' · ', a);
  }
}

export let runner: Runner | undefined;
export let r: Runner;

const continueOrRun = () => (r.current === 'paused' ? r.command(Cmd.CONTINUE) : r.start('run'));

// ------------------------------------------------------------------ archivos externos (SPEC §5)

export let external = false;

let sandboxRuntime: Runtime | null = null;

const externalBadge = document.getElementById('external')!;

/** El límite del watchdog (§5, `limite.ts`), en los dos runtimes. */
function applyWatchdog(rt: Runtime | null) {
  if (rt) rt.watchdogSeconds = limite();
}

/**
 * Marca el programa como externo (de terceros) o propio. Un programa externo
 * se ejecuta en un iframe con origen opaco, sin acceso a los proyectos
 * guardados. Si no se puede crear ese entorno, se avisa antes de ejecutar
 * sin aislamiento.
 */
export async function setExternal(on: boolean, save = true, notice = false) {
  external = on;
  externalBadge.hidden = !(on && notice);
  if (save) scheduleSave();
  if (!on) {
    const rt = await runtimePromise;
    // Mientras se esperaba, otro archivo pudo pasar a ser externo.
    if (rt && !external) r.attach(rt);
    return;
  }
  sandboxRuntime ??= new Runtime(PYODIDE_URL, { reserve: true, sandbox: true });
  const sb = sandboxRuntime;
  applyWatchdog(sb);
  r.attach(sb);
  sb.ready.catch(async () => {
    if (!external) return;
    const ok = window.confirm(
      'No se pudo crear el entorno aislado para este archivo externo. Si lo ejecutás sin aislamiento, ' +
        'su código podría leer o borrar tus proyectos guardados en este navegador. ¿Ejecutarlo igual, sin aislamiento?',
    );
    if (ok) await setExternal(false);
  });
}

/** Crea el runtime y el Runner, y conecta los botones y atajos de ejecución. */
export function initRun() {
  const inApunteMode = /^#?apunte=/i.test(location.hash);
  const startGate = inApunteMode
    ? new Promise<void>((res) => {
        let done = false;
        const go = () => {
          if (done) return;
          done = true;
          res();
        };
        triggerRuntimeLoad = go;
        // Carga diferida en segundo plano para no competir con la lectura inicial.
        setTimeout(go, 1500);
      })
    : Promise.resolve();

  runtimePromise = Promise.all([preferJspi ? Promise.resolve() : ensureServiceWorker(), editorReady, startGate]).then(
    () => new Runtime(PYODIDE_URL, { reserve: true, env: detectEnv(preferJspi) }),
  );
  runner = new Runner({
    view,
    ws,
    runtime: runtimePromise,
    model: () => ctl.currentModel(),
    onState: onRunState,
    showSelected,
    showPanel: (t) => dock.show(t),
    warn: (msg) => status([{ text: msg, cls: 'warn' }]),
    info: (msg) => status([{ text: msg }]),
    // M22: los archivos que el programa puede importar, y seguir la ejecución a ellos.
    projectFiles: projectSources,
    stateOf: editorStateOf,
    showFile: activate,
  });

  r = runner;
  buttons.run.addEventListener('click', continueOrRun);
  buttons.debug.addEventListener('click', () => r.start('debug'));
  buttons.over.addEventListener('click', () => r.command(Cmd.STEP_OVER));
  buttons.into.addEventListener('click', () => r.command(Cmd.STEP_INTO));
  buttons.here.addEventListener('click', () => r.showCurrent());
  buttons.out.addEventListener('click', () => r.command(Cmd.STEP_OUT));
  buttons.stop.addEventListener('click', () => r.stop());

  // Atajos de VS Code (§6.2), los que el alumno va a encontrar después.
  window.addEventListener(
    'keydown',
    (e) => {
      const k = e.key;
      if (k === 'F9' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (toggleBreakpointHere()) e.preventDefault();
        return;
      }
      if (k === 'F10' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        // M24: «Ejecutar hasta el cursor», como en VS Code.
        if (runToHere()) e.preventDefault();
        return;
      }
      if (k === 'Enter' && (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        // M93: Probar casos, si el archivo tiene pruebas.
        if (buttons.casos.hidden || buttons.casos.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        buttons.casos.click();
        return;
      }
      if (k === 'F5' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        // M120: Depurar paso a paso.
        e.preventDefault();
        if (!buttons.debug.disabled) buttons.debug.click();
        return;
      }
      if (k === 'F5' && (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        // M76: repetir la última ejecución con la misma entrada.
        e.preventDefault();
        r.repeatLast();
        return;
      }
      if ((k === 'F10' || k === 'F11') && (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        // M27: paso atrás y adelante por las pausas de la sesión (solo la vista).
        e.preventDefault();
        if (k === 'F10') r.stepBack();
        else r.stepForward();
        return;
      }
      if (k === 'F5' && e.altKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        r.showCurrent();
        return;
      }
      if (k !== 'F5' && k !== 'F10' && k !== 'F11') return;
      e.preventDefault();
      if (k === 'F5') e.shiftKey ? r.stop() : continueOrRun();
      else if (k === 'F10') r.command(Cmd.STEP_OVER);
      else r.command(e.shiftKey ? Cmd.STEP_OUT : Cmd.STEP_INTO);
    },
    { capture: true },
  );

  onLimite(() => {
    void runtimePromise.then(applyWatchdog);
    applyWatchdog(sandboxRuntime);
  });

  void runtimePromise.then(applyWatchdog);
  document.getElementById('trust')!.addEventListener('click', () => void setExternal(false));

  document.getElementById('external-ok')!.addEventListener('click', () => {
    externalBadge.hidden = true;
    view.focus();
  });

  // M115: insignia de la terminal en la barra de actividad (⌨ si espera entrada, punto si llegó salida tapada).
  const outEl = document.getElementById('console-out')!;
  const outObs = new MutationObserver(() => {
    if (!dock.isShown('terminal') && outEl.textContent?.trim()) {
      unreadOutput = true;
      refreshTerminalBadge();
    }
  });
  outObs.observe(outEl, { childList: true, subtree: true, characterData: true });
  dock.subscribe(() => {
    if (dock.isShown('terminal') && unreadOutput) {
      unreadOutput = false;
      refreshTerminalBadge();
    }
  });

  // M122: estado vacío de Variables y Lienzo.
  const varsBody = document.getElementById('vars-body')!;
  const varsEmpty = document.getElementById('vars-empty')!;
  const syncVarsEmpty = () => {
    varsEmpty.hidden = varsBody.childElementCount > 0;
  };
  new MutationObserver(syncVarsEmpty).observe(varsBody, { childList: true });
  syncVarsEmpty();
  document.getElementById('vars-empty-debug')!.addEventListener('click', () => buttons.debug.click());

  document.getElementById('lienzo-export-png')!.addEventListener('click', () => {
    if (!runner) return;
    void runner.exportLienzoPng().then((blob) => downloadBlob(blob, 'lienzo.png'));
  });
  document.getElementById('lienzo-export-svg')!.addEventListener('click', () => {
    if (!runner) return;
    downloadBlob(new Blob([runner.exportLienzoSvg()], { type: 'image/svg+xml;charset=utf-8' }), 'lienzo.svg');
  });

  document.getElementById('lienzo-empty-example')!.addEventListener('click', () => {
    const ejemplo = [
      'import lienzo',
      '',
      'lienzo.rect(0, 0, 400, 100, "#75AADB", relleno=True)',
      'lienzo.rect(0, 100, 400, 100, "white", relleno=True)',
      'lienzo.rect(0, 200, 400, 100, "#75AADB", relleno=True)',
      'lienzo.circulo(200, 150, 28, "#FCBF49", relleno=True)',
      '',
    ].join('\n');
    const doc = view.state.doc.toString();
    const insert = doc.trim() === '' ? ejemplo : `${doc.endsWith('\n') ? '' : '\n'}\n${ejemplo}`;
    const from = doc.trim() === '' ? 0 : doc.length;
    view.dispatch({ changes: { from, to: doc.length, insert }, selection: { anchor: from + insert.length } });
    dock.show('editor');
    view.focus();
  });

  document.getElementById('console-restart')!.addEventListener('click', () => {
    void runner?.restartInterpreter();
  });

  // M112: menú «⋯» de la barra de la terminal (Repetir, Copiar salida, Descargar .txt).
  const moreBtn = document.getElementById('console-more-btn') as HTMLButtonElement;
  const moreMenu = document.getElementById('console-more-menu')!;
  const moreItems = () => [...moreMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].filter((b) => !b.disabled);
  const closeMore = (refocus = false) => {
    if (moreMenu.hidden) return;
    moreMenu.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDocMore, true);
    window.removeEventListener('resize', onResizeMore);
    if (refocus) moreBtn.focus();
  };
  const onDocMore = (e: PointerEvent) => {
    const t = e.target as Node | null;
    if (t && (moreMenu.contains(t) || moreBtn.contains(t))) return;
    closeMore();
  };
  const onResizeMore = () => closeMore();
  const openMore = (last = false) => {
    moreMenu.hidden = false;
    moreBtn.setAttribute('aria-expanded', 'true');
    const r = moreBtn.getBoundingClientRect();
    const mw = moreMenu.offsetWidth;
    const mh = moreMenu.offsetHeight;
    const left = Math.max(4, Math.min(r.right - mw, window.innerWidth - mw - 4));
    const top = r.bottom + mh + 4 <= window.innerHeight ? r.bottom + 2 : Math.max(4, r.top - mh - 2);
    moreMenu.style.left = `${left}px`;
    moreMenu.style.top = `${top}px`;
    document.addEventListener('pointerdown', onDocMore, true);
    window.addEventListener('resize', onResizeMore);
    const items = moreItems();
    (last ? items[items.length - 1] : items[0])?.focus();
  };
  moreBtn.addEventListener('click', () => {
    if (moreMenu.hidden) openMore();
    else closeMore(true);
  });
  moreBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openMore(e.key === 'ArrowUp');
    }
  });
  moreMenu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[role="menuitem"]')) closeMore();
  });
  moreMenu.addEventListener('keydown', (e) => {
    const items = moreItems();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMore(true);
    } else if (e.key === 'Tab') {
      closeMore();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length]!.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]!.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]!.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]!.focus();
    }
  });
}
