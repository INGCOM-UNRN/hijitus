/**
 * La barra de menús y la de herramientas (M17), y los atajos globales.
 */
import { showPrefs } from './prefsui.js';
import { askGoToLine } from './statusbar.js';
import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { minimalChange } from '../sync/print.js';
import { dock, status, view, ws } from './ctx.js';
import { exportBlocksPng, exportBlocksSvg } from './exportblocks.js';
import { showHelp, showShortcuts } from './dialogs.js';
import { formatPython } from './format.js';
import { buildMenubar, type Menu } from './menubar.js';
import { ariaKeyShortcut, buttonTitleWithShortcut, shortcutHelp } from './shortcuts.js';
import { openPalette, openQuickOpen } from './commands.js';
import { openProjectSearch } from './buscar.js';
import { cambiarTamano, proyectorActivo, toggleProyector } from './vista.js';
import { activeFile, neighbor, openFiles } from './project.js';
import { theme, toggleTheme } from './theme.js';
import { draftCommand } from './editor.js';
import { editConditionHere, expandAll, focusCurrentFunction, runToHere, toggleBreakpointHere, toggleTextBlocks } from './canvas.js';
import {
  activate,
  busy,
  closeFileTab,
  deleteFile,
  downloadButton,
  downloadProject,
  duplicateActive,
  eraseEverything,
  newFile,
  openInput,
  quickOpenItems,
  renameActive,
  showDataHelp,
  showProjects,
  showTrash,
  workspace,
} from './files.js';
import { explorerEl, explorerToggle, focusExplorer } from './tabs.js';
import { togglePanel } from './actividad.js';
import { buttons, external, MODE_TEXT, r, runner, setExternal } from './ejecucion.js';
import { openApunte } from './apunte_ui.js';
import { detectLayoutProfile, getLayoutProfile, LAYOUT_PROFILES, type LayoutProfileId } from './layoutprofiles.js';
import { askConsignaUrl, consigna, openMd, setConsigna } from './consignaui.js';
import { resetToInitial, shareButton, showGuides } from './guias.js';
import { entregarGuia } from './entregaui.js';

/** La versión de este build (vite.config.ts): SemVer, con `+<commit>` si no es la publicada. */
const VERSION = __HIJITUS_VERSION__;

// ------------------------------------------------------------------ formatear (SPEC §2.2)

const formatButton = document.getElementById('format') as HTMLButtonElement;

// ------------------------------------------------------------------ barra de menús y herramientas

const undoButton = document.getElementById('undo') as HTMLButtonElement;

const redoButton = document.getElementById('redo') as HTMLButtonElement;

/** Deshacer y Rehacer, habilitados según el historial del texto. */
export function refreshHistory() {
  undoButton.disabled = undoDepth(view.state) === 0;
  redoButton.disabled = redoDepth(view.state) === 0;
}

const memToggle = document.getElementById('mem-toggle') as HTMLButtonElement;

/** Aplica un perfil de disposición de ventanas y anuncia el cambio en la barra de estado. */
export function applyLayoutProfile(id: LayoutProfileId) {
  const p = getLayoutProfile(id);
  document.body.classList.remove('apunte-reading');
  dock.setLayout(p.build(), { undoLabel: `Perfil «${p.label}»` });
  if (id === 'estudiar') void openApunte();
  status([{ text: `${p.label} — ${p.description}.` }]);
}

/** Ítem de menú que repite un botón: mismo efecto, mismo estado habilitado y mismo atajo (M120). */
const viaButton = (b: HTMLButtonElement) => ({ button: b, action: () => b.click(), enabled: () => !b.disabled });

/** Aplica a cada botón vinculado su `title` («Acción (Atajo)») y `aria-keyshortcuts` desde `menuModel` (M120). */
function syncButtonShortcuts(menus: readonly Menu[]) {
  for (const m of menus) {
    for (const it of m.items) {
      if (it === 'sep' || !it.button || !it.shortcut) continue;
      const base = it.button.dataset.baseTitle ?? (it.button.title || it.label);
      it.button.dataset.baseTitle = base;
      it.button.title = buttonTitleWithShortcut(base, it.shortcut);
      it.button.setAttribute('aria-keyshortcuts', ariaKeyShortcut(it.shortcut));
    }
  }
}

/** Los menús, para la ayuda de atajos (M97) y la paleta de comandos (M96). */
export let menuModel: Menu[] = [];

/** Ayuda › Atajos de teclado, armada desde los menús (M97). */
export function showShortcutHelp() {
  showShortcuts(shortcutHelp(menuModel));
}

/** La paleta de comandos (M96), con todo lo de los menús menos ella misma. */
function showPalette() {
  openPalette(menuModel, (it) => it.action === showPalette);
}

/** Abrir rápido (M117): archivos del proyecto y proyectos recientes, o comandos con `>`. */
async function showQuickOpen() {
  const items = await quickOpenItems();
  openQuickOpen(items, menuModel, (it) => it.action === showPalette);
}

/** Arma los menús y conecta la barra de herramientas y los atajos globales. */
/** M109: maximiza el panel donde está el foco (o el del código), o vuelve si ya hay uno maximizado. */
function toggleMaximizeHere() {
  if (dock.maximized() !== null) {
    dock.restore();
    return;
  }
  const here = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.dock-panel')?.dataset.panel;
  const tab = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.dock-tab')?.id.replace(/^tab-/, '');
  dock.maximize(here ?? tab ?? 'editor');
}

/** Ayuda › Acerca de hijitus (también desde la versión de la barra de estado, M107). */
export function showAbout() {
  showHelp(
    'hijitus',
    [
      ['Qué es', 'Un IDE de Python con texto y bloques sincronizados'],
      ['Versión', VERSION],
      ['Python', runner?.pythonVersion ?? 'cargando…'],
      ['Modo', runner?.env ? MODE_TEXT[runner.env] : '—'],
    ],
    'El texto es la fuente de verdad: los bloques se derivan de él, y todo lo que se arma con bloques es Python válido.',
  );
}

export function initMenus() {
  formatButton.addEventListener('click', async () => {
    const text = view.state.doc.toString();
    formatButton.disabled = true;
    formatButton.setAttribute('aria-busy', 'true');
    status([{ text: 'Formateando…' }]);
    try {
      const formatted = await formatPython(text);
      // Si el texto cambió mientras se cargaba ruff, no se pisa la edición.
      if (view.state.doc.toString() !== text) return;
      const change = minimalChange(text, formatted);
      // Es una edición normal: se puede deshacer y se sincroniza con los bloques.
      if (change) view.dispatch({ changes: change, userEvent: 'format' });
      else status([{ text: 'Sin cambios: el programa ya estaba formateado.' }]);
    } catch (err) {
      status([{ text: `No se puede formatear: el programa tiene errores de sintaxis. (${String(err).split('\n')[0]})`, cls: 'error' }]);
    } finally {
      formatButton.disabled = false;
      formatButton.removeAttribute('aria-busy');
    }
  });

  undoButton.addEventListener('click', () => {
    undo(view);
    view.focus();
  });

  redoButton.addEventListener('click', () => {
    redo(view);
    view.focus();
  });

  refreshHistory();

  const menus: Menu[] = [
    {
      label: 'Archivo',
      items: [
        { label: 'Nuevo archivo…', shortcut: 'Ctrl+Alt+N', ayuda: 'Nuevo archivo', action: () => void newFile(), enabled: () => !busy() },
        { label: 'Abrir .py…', shortcut: 'Ctrl+O', ayuda: 'Abrir uno o varios .py (se agregan al proyecto)', button: openInput.closest('label')!, action: () => openInput.click(), enabled: () => !busy() },
        { label: 'Renombrar archivo…', shortcut: 'F2', ayuda: 'Renombrar el archivo (en el texto, F2 renombra la variable del cursor)', action: () => void renameActive(), enabled: () => !busy() },
        { label: 'Cerrar la pestaña', action: () => void closeFileTab(), enabled: () => !busy() && openFiles(workspace).length > 1 },
        { label: 'Duplicar archivo', action: () => void duplicateActive(), enabled: () => !busy() },
        {
          label: 'Volver al código inicial',
          action: resetToInitial,
          enabled: () => !busy() && activeFile(workspace).ejercicio !== undefined,
        },
        { label: 'Eliminar archivo…', action: () => void deleteFile(), enabled: () => !busy() && workspace.archivos.length > 1 },
        'sep',
        { label: 'Descargar el archivo', shortcut: 'Ctrl+S', ayuda: 'Descargar el archivo activo', ...viaButton(downloadButton) },
        { label: 'Descargar el proyecto (.zip)', action: () => void downloadProject() },
        { label: 'Exportar bloques como SVG', action: exportBlocksSvg, enabled: () => ws.getTopBlocks(false).length > 0 },
        { label: 'Exportar bloques como PNG', action: () => void exportBlocksPng(), enabled: () => ws.getTopBlocks(false).length > 0 },
        'sep',
        { label: 'Proyectos…', action: () => void showProjects() },
        { label: 'Papelera…', action: () => showTrash() },
        { label: 'Guías…', action: () => void showGuides(), enabled: () => !busy() },
        { label: 'Entregar la guía…', action: () => void entregarGuia(), enabled: () => !busy() && workspace.guia !== undefined },
        'sep',
        { label: 'Abrir consigna (.md)…', action: () => openMd.click() },
        { label: 'Abrir consigna desde una dirección…', action: askConsignaUrl },
        { label: 'Quitar la consigna', action: () => setConsigna(''), enabled: () => consigna !== '' },
        'sep',
        { label: 'Copiar enlace para compartir', ...viaButton(shareButton) },
      ],
    },
    {
      label: 'Editar',
      items: [
        { label: 'Deshacer', shortcut: 'Ctrl+Z', ayuda: 'Deshacer (también lo hecho desde los bloques)', ...viaButton(undoButton) },
        { label: 'Rehacer', shortcut: 'Ctrl+Y', ...viaButton(redoButton) },
        'sep',
        { label: 'Formatear', shortcut: 'Shift+Alt+F', ...viaButton(formatButton) },
        'sep',
        { label: 'Ir a la línea…', shortcut: 'Ctrl+G', ayuda: 'Llevar el cursor a una línea (o línea:columna) del texto', action: () => void askGoToLine(view) },
        { label: 'Buscar en el proyecto…', shortcut: 'Ctrl+Shift+F', ayuda: 'Buscar un texto en todos los archivos del proyecto', action: openProjectSearch },
        'sep',
        {
          label: 'Convertir en borrador o volver',
          shortcut: 'Ctrl+Shift+/',
          ayuda: 'Convertir las sentencias seleccionadas en borrador, o volver a código',
          action: () => {
            view.focus();
            draftCommand();
          },
        },
      ],
    },
    {
      label: 'Ver',
      items: [
        { label: 'Paleta de comandos…', shortcut: 'Ctrl+Shift+P o F1', ayuda: 'Paleta de comandos: buscar y ejecutar cualquier acción de los menús', action: showPalette },
        { label: 'Abrir rápido…', shortcut: 'Ctrl+P', ayuda: 'Buscar y abrir un archivo del proyecto o un proyecto reciente (escribí > para comandos)', action: () => void showQuickOpen() },
        { label: 'Configuración…', shortcut: 'Ctrl+,', ayuda: 'Configuración: tema, letra, sangría, límite de tiempo y la terminal', button: document.getElementById('ab-config')!, action: () => void showPrefs() },
        { label: 'Agrandar la letra', shortcut: 'Ctrl+=', ayuda: 'Agrandar la letra del código, los bloques, la terminal y las variables', action: () => cambiarTamano(1) },
        { label: 'Achicar la letra', shortcut: 'Ctrl+-', ayuda: 'Achicar la letra', action: () => cambiarTamano(-1) },
        { label: 'Tamaño de letra normal', shortcut: 'Ctrl+0', action: () => cambiarTamano(0) },
        { label: 'Modo proyector', action: toggleProyector, checked: proyectorActivo },
        { label: 'Tema oscuro', action: toggleTheme, checked: () => theme === 'dark' },
        { label: 'Archivos del proyecto', shortcut: 'Ctrl+B', ayuda: 'Mostrar u ocultar el explorador de archivos', button: explorerToggle, action: () => explorerToggle.click(), checked: () => explorerEl.hidden === false },
        { label: 'Ir al explorador', shortcut: 'Ctrl+Shift+E', ayuda: 'Pasar el foco a los archivos del proyecto', action: focusExplorer },
        { label: 'Terminal', shortcut: 'Ctrl+J', ayuda: 'Mostrar u ocultar la terminal', action: () => togglePanel('terminal'), checked: () => dock.isShown('terminal') },
        { label: 'Vista de memoria', action: () => memToggle.click(), checked: () => memToggle.getAttribute('aria-pressed') === 'true' },
        'sep',
        ...LAYOUT_PROFILES.map((p) => ({
          label: p.label,
          shortcut: p.shortcut,
          action: () => applyLayoutProfile(p.id),
          checked: () => detectLayoutProfile(dock.layout()) === p.id,
        })),
        'sep',
        { label: 'Apunte', action: () => void openApunte() },
        { label: 'Consigna', action: () => dock.show('consigna') },
        { label: 'Variables', action: () => dock.show('vars') },
        { label: 'Lienzo', action: () => dock.show('lienzo') },
        { label: 'Restablecer los paneles', action: () => dock.reset() },
        { label: 'Maximizar el panel', shortcut: 'Ctrl+Alt+M', ayuda: 'Maximizar el panel donde está el foco, o volver', action: toggleMaximizeHere, checked: () => dock.maximized() !== null },
        'sep',
        { label: 'Ir a la terminal', shortcut: 'Ctrl+`', action: () => r.focusRepl() },
        { label: 'Alternar texto y bloques', shortcut: 'Ctrl+Alt+B', ayuda: 'Pasar del texto al bloque de la línea, y del bloque a su línea', action: () => toggleTextBlocks() },
        { label: 'Enfocar la función actual', action: () => focusCurrentFunction() },
        { label: 'Expandir todo', action: () => expandAll() },
        { label: 'Limpiar la terminal', shortcut: 'Ctrl+L', button: document.getElementById('console-clear')!, action: () => r.clearConsole() },
      ],
    },
    {
      label: 'Ejecutar',
      items: [
        { label: 'Ejecutar / Continuar', shortcut: 'F5', ayuda: 'Ejecutar, o Continuar en una pausa', ...viaButton(buttons.run) },
        { label: 'Depurar paso a paso', shortcut: 'Ctrl+F5', ...viaButton(buttons.debug) },
        { label: 'Probar casos', shortcut: 'Ctrl+Shift+Enter', ...viaButton(buttons.casos), enabled: () => !buttons.casos.disabled && !buttons.casos.hidden },
        'sep',
        { label: 'Paso', shortcut: 'F10', ...viaButton(buttons.over) },
        { label: 'Entrar', shortcut: 'F11', ayuda: 'Entrar en la función', ...viaButton(buttons.into) },
        { label: 'Salir', shortcut: 'Shift+F11', ayuda: 'Salir de la función', ...viaButton(buttons.out) },
        'sep',
        { label: 'Terminar', shortcut: 'Shift+F5', ayuda: 'Terminar la ejecución', ...viaButton(buttons.stop) },
        { label: 'Reiniciar Python', ayuda: 'Reciclar el intérprete y limpiar las variables del REPL', action: () => void runner?.restartInterpreter(), enabled: () => runner?.current !== 'unavailable' && runner?.current !== 'loading' },
        { label: 'Ir a la línea actual', shortcut: 'Alt+F5', ayuda: 'En una pausa, mostrar la línea y el bloque donde está detenido el programa', ...viaButton(buttons.here) },
        { label: 'Paso atrás (solo la vista)', shortcut: 'Ctrl+Shift+F10', button: document.getElementById('btn-back')!, action: () => void runner?.stepBack(), enabled: () => runner?.current === 'paused' },
        { label: 'Paso adelante (solo la vista)', shortcut: 'Ctrl+Shift+F11', action: () => void runner?.stepForward(), enabled: () => runner?.current === 'paused' },
        { label: 'Poner o quitar breakpoint', shortcut: 'F9', ayuda: 'Poner o quitar el breakpoint de la línea del cursor, o del bloque seleccionado', action: () => void toggleBreakpointHere(true) },
        { label: 'Breakpoint con condición…', action: () => void editConditionHere(true) },
        { label: 'Ejecutar hasta el cursor', shortcut: 'Ctrl+F10', ayuda: 'Ejecutar hasta la sentencia del cursor (o del bloque con el foco): depura sin pausar hasta ahí', action: () => void runToHere(true) },
        { label: 'Repetir con la misma entrada', shortcut: 'Ctrl+Shift+F5', ayuda: 'Ejecutar otra vez con la misma entrada de la última ejecución', button: document.getElementById('console-repeat')!, action: () => void runner?.repeatLast() },
        'sep',
        { label: 'Ejecutar sin aislar (el archivo es mío)', action: () => void setExternal(false), enabled: () => external && !busy() },
      ],
    },
    {
      label: 'Ayuda',
      items: [
        { label: 'Atajos de teclado', shortcut: 'Ctrl+?', action: () => showShortcutHelp() },
        { label: 'Restablecer los paneles', action: () => dock.reset() },
        { label: 'Tus datos en este navegador…', action: () => void showDataHelp() },
        { label: 'Borrar todos mis datos…', action: () => void eraseEverything() },
        { label: 'Acerca de hijitus', action: showAbout },
      ],
    },
  ];
  menuModel = menus;
  buildMenubar(document.getElementById('menubar')!, menus);
  syncButtonShortcuts(menus);

  // La versión en la barra de estado (AGENTS.md, «Versiones y lanzamientos»).
  {
    const v = document.getElementById('version')!;
    v.textContent = `hijitus ${VERSION}`;
    v.title = VERSION.includes('+') ? `Versión ${VERSION.split('+')[0]}, en el commit ${VERSION.split('+')[1]}: no es una versión publicada` : `Versión publicada ${VERSION}`;
  }

  // Atajos globales de la barra (los de ejecución están en `ejecucion.ts`).
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      openInput.click();
    } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyB') {
      // M113: mostrar u ocultar el explorador.
      e.preventDefault();
      explorerToggle.click();
    } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyJ') {
      // M113: mostrar u ocultar la terminal.
      e.preventDefault();
      togglePanel('terminal');
    } else if (mod && e.shiftKey && !e.altKey && e.code === 'KeyE') {
      // M113: pasar el foco a los archivos del explorador.
      e.preventDefault();
      focusExplorer();
    } else if (e.ctrlKey && e.altKey && !e.shiftKey && !e.getModifierState('AltGraph') && e.code === 'KeyM') {
      e.preventDefault();
      toggleMaximizeHere();
    } else if (mod && e.shiftKey && !e.altKey && e.code === 'KeyF') {
      // M89: buscar en todo el proyecto.
      e.preventDefault();
      openProjectSearch();
    } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyG') {
      // M107: Ir a la línea (el navegador lo usa para «buscar siguiente», que hijitus no necesita).
      e.preventDefault();
      void askGoToLine(view);
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      downloadButton.click();
    } else if (e.shiftKey && e.altKey && !mod && e.code === 'KeyF') {
      e.preventDefault();
      if (!formatButton.disabled) formatButton.click();
    } else if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      if (!busy()) void newFile();
    } else if (e.ctrlKey && e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault();
      void activate(neighbor(workspace, workspace.activo, e.key === 'PageDown' ? 1 : -1).clave);
    } else if (e.ctrlKey && e.altKey && !e.shiftKey && !e.getModifierState('AltGraph') && e.code === 'KeyB') {
      e.preventDefault();
      toggleTextBlocks();
    } else if ((mod && e.shiftKey && !e.altKey && e.code === 'KeyP') || (e.key === 'F1' && !mod && !e.shiftKey && !e.altKey)) {
      e.preventDefault();
      showPalette();
    } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyP') {
      // M117: Abrir rápido (reemplaza a imprimir, que no tiene uso en hijitus).
      e.preventDefault();
      void showQuickOpen();
    } else if (mod && !e.altKey && e.key === '?' && !e.defaultPrevented) {
      // M97. En un teclado en inglés es Ctrl+Shift+/: en el texto, ese es el borrador (ya atendido).
      e.preventDefault();
      showShortcutHelp();
    } else if (mod && !e.shiftKey && !e.altKey && e.key === ',') {
      e.preventDefault();
      void showPrefs();
    } else if (e.ctrlKey && (e.key === '`' || e.code === 'Backquote')) {
      e.preventDefault();
      r.focusRepl();
    } else if (e.altKey && !mod && !e.shiftKey && !e.getModifierState('AltGraph') && /^Digit[1-5]$/.test(e.code)) {
      const idx = Number(e.code.slice(5)) - 1;
      const profile = LAYOUT_PROFILES[idx];
      if (profile) {
        e.preventDefault();
        applyLayoutProfile(profile.id);
      }
    }
  });
}
