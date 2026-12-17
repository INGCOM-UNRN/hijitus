/**
 * Tamaño de letra único y modo proyector (M98).
 *
 * - El tamaño (`tamanoLetra`, una preferencia de M99) escala junto el texto, la
 *   terminal, el inspector (la variable CSS `--escala`) y el zoom de los bloques.
 *   Ctrl+= y Ctrl+- lo cambian por escalones y Ctrl+0 lo vuelve al normal. El
 *   zoom del navegador sigue aparte (Ctrl+rueda o su menú).
 * - El modo proyector deja solo el texto, los bloques y la terminal, con alto
 *   contraste. La disposición de antes queda en `localStorage` y vuelve al
 *   salir (también si se recargó la página en el medio).
 */
import { dock, status, view, ws } from './ctx.js';
import { group, parseLayout, split, type Node, type PanelId } from './docklayout.js';
import { ALL_PANELS } from './layoutprofiles.js';
import { siguienteTamano } from './prefs.js';
import { onPrefsChange, prefs, setPrefs } from './prefstore.js';

/** La disposición de antes del modo proyector (mientras está activo). */
export const PROYECTOR_KEY = 'hijitus-proyector';
const PROYECTOR_PANELES: readonly PanelId[] = ['editor', 'bloques', 'terminal'];

function applyTamano(t: number, prev: number) {
  document.documentElement.style.setProperty('--escala', String(t / 100));
  // Los bloques conservan el zoom que haya puesto el alumno, escalado igual.
  if (t !== prev) ws.setScale(ws.scale * (t / prev));
  view.requestMeasure();
}

/** Ctrl+= / Ctrl+- (`dir`), o el tamaño normal. */
export function cambiarTamano(dir: 1 | -1 | 0) {
  const actual = prefs().tamanoLetra;
  const t = dir === 0 ? 100 : siguienteTamano(actual, dir);
  if (t !== actual) setPrefs({ tamanoLetra: t });
  status([{ text: `Tamaño de letra: ${t} %${t === actual && dir !== 0 ? (dir > 0 ? ' (el más grande)' : ' (el más chico)') : ''}.` }]);
}

function proyectorLayout(): Node {
  const rest = ALL_PANELS.filter((p) => !PROYECTOR_PANELES.includes(p));
  return split('col', [split('row', [group(['editor']), group(['bloques'])], [0.5, 0.5]), group(['terminal', ...rest], 'terminal')], [0.7, 0.3]);
}

export function proyectorActivo(): boolean {
  return document.body.classList.contains('proyector');
}

export function toggleProyector() {
  if (proyectorActivo()) {
    let prev: Node | null = null;
    try {
      prev = parseLayout(JSON.parse(localStorage.getItem(PROYECTOR_KEY) ?? 'null'), ALL_PANELS);
    } catch {
      prev = null;
    }
    localStorage.removeItem(PROYECTOR_KEY);
    document.body.classList.remove('proyector');
    dock.setOnly(null);
    if (prev) dock.setLayout(prev);
    else dock.reset();
    status([{ text: 'Modo proyector desactivado: los paneles vuelven a como estaban.' }]);
  } else {
    try {
      localStorage.setItem(PROYECTOR_KEY, JSON.stringify(dock.layout()));
    } catch {
      // Sin lugar: al salir se vuelve a la disposición por omisión.
    }
    document.body.classList.add('proyector');
    dock.setLayout(proyectorLayout());
    dock.setOnly(PROYECTOR_PANELES);
    status([{ text: 'Modo proyector: solo el código, los bloques y la terminal, con alto contraste. Se sale desde Ver › Modo proyector.' }]);
  }
}

export function initVista() {
  applyTamano(prefs().tamanoLetra, 100);
  onPrefsChange((p, prev) => {
    if (p.tamanoLetra !== prev.tamanoLetra) applyTamano(p.tamanoLetra, prev.tamanoLetra);
  });
  // Se recargó la página en modo proyector: sigue en él (la disposición ya es la suya).
  if (localStorage.getItem(PROYECTOR_KEY) !== null) {
    document.body.classList.add('proyector');
    dock.setOnly(PROYECTOR_PANELES);
  }
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const dir = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' ? 1 : e.key === '-' || e.code === 'NumpadSubtract' ? -1 : e.key === '0' || e.code === 'Numpad0' ? 0 : null;
    if (dir === null) return;
    e.preventDefault();
    cambiarTamano(dir);
  });
}
