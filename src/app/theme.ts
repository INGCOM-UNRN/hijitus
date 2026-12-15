/**
 * El tema claro u oscuro (SPEC §6.2), del texto, de los bloques y de la página
 * (M17). Es una preferencia (M99): `sistema` sigue a `prefers-color-scheme`,
 * también si cambia con la página abierta.
 */
import * as Blockly from 'blockly/core';
import { Compartment, type Extension } from '@codemirror/state';
import { accessibleDark } from './darktheme.js';
import { view, ws } from './ctx.js';
import { resolveTheme } from './prefs.js';
import { onPrefsChange, prefs, setPrefs } from './prefstore.js';

export type Theme = 'light' | 'dark';
const systemDark = matchMedia('(prefers-color-scheme: dark)');
export let theme: Theme = resolveTheme(prefs().tema, systemDark.matches);
document.documentElement.dataset.theme = theme;
/** El tema del editor: cada archivo tiene su `EditorState`, así que va en un compartimento. */
export const editorTheme = new Compartment();
/** Lo que el tema actual le agrega a un editor de CodeMirror. */
export const themeExtension = (): Extension => (theme === 'dark' ? accessibleDark : []);

/** Tema oscuro de Blockly; los colores de los bloques son los de la paleta (AA). */
const darkBlocks = Blockly.Theme.defineTheme('hijitus-dark', {
  name: 'hijitus-dark',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#1d2127',
    toolboxBackgroundColour: '#262b33',
    toolboxForegroundColour: '#e6e9ee',
    flyoutBackgroundColour: '#262b33',
    flyoutForegroundColour: '#e6e9ee',
    flyoutOpacity: 1,
    scrollbarColour: '#5a6372',
    scrollbarOpacity: 0.7,
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.3,
    cursorColour: '#d0d0d0',
  },
});
export const blocksTheme = (t: Theme) => (t === 'dark' ? darkBlocks : Blockly.Themes.Classic);

export const themeButton = document.getElementById('theme') as HTMLButtonElement;
const others: ((ext: Extension) => void)[] = [];

/** Otro editor de CodeMirror que sigue el tema (el de las pruebas propias). */
export function onThemeChange(f: (ext: Extension) => void) {
  others.push(f);
}

export function applyTheme(t: Theme) {
  if (t === theme) return;
  theme = t;
  document.documentElement.dataset.theme = t;
  view.dispatch({ effects: editorTheme.reconfigure(themeExtension()) });
  for (const f of others) f(themeExtension());
  ws.setTheme(blocksTheme(t));
  themeButton.setAttribute('aria-pressed', String(t === 'dark'));
}

/** Conecta el botón del tema. */
export function initTheme() {
  // El botón elige un tema fijo; volver a seguir al sistema es desde Preferencias.
  themeButton.addEventListener('click', () => setPrefs({ tema: theme === 'dark' ? 'claro' : 'oscuro' }));
  onPrefsChange((p) => applyTheme(resolveTheme(p.tema, systemDark.matches)));
  systemDark.addEventListener('change', () => applyTheme(resolveTheme(prefs().tema, systemDark.matches)));
  // Botón de alternar: el nombre es fijo ("Tema oscuro") y aria-pressed dice si está activo.
  themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
}
