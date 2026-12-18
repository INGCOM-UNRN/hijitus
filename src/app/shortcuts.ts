/**
 * Ayuda › Atajos de teclado: los atajos por categoría, generados de los menús
 * (M97), y cómo se separa una combinación en teclas para mostrarlas con
 * `<kbd>`. Puro (se prueba en Node).
 */

import type { Menu } from './menubar.js';

export interface ShortcutGroup {
  title: string;
  rows: [keys: string, what: string][];
}

/**
 * Los atajos que no tienen un ítem de menú: los del editor, los bloques, las
 * pestañas y la terminal, que dependen de dónde está el foco. Los demás
 * salen de los menús (`shortcutHelp`), así la ayuda no se desactualiza.
 */
export const KEYBOARD_ONLY: ShortcutGroup[] = [
  {
    title: 'En el texto',
    rows: [
      ['Ctrl+Alt+D', 'Convertir las sentencias seleccionadas en borrador, o volver a código (como Ctrl+Shift+/)'],
      ['Alt+↑ / Alt+↓', 'Mover la línea; en la cabecera de un if, for, while, def o try, la sentencia entera'],
      ['Alt+Shift+↓', 'Duplicar la línea; en una cabecera, la sentencia entera'],
      ['F12 o Ctrl+clic', 'Ir a la definición del nombre (también sobre un bloque de variable)'],
      ['F2', 'Renombrar la variable del cursor en su ámbito'],
      ['Tab / Shift+Tab', 'Ir al hueco ___ siguiente / anterior (también en los bloques). Con huecos, Tab no sale del editor'],
    ],
  },
  {
    title: 'En los bloques',
    rows: [
      ['Flechas', 'Recorrer los bloques y sus partes'],
      ['Enter', 'Editar el campo, o confirmar'],
      ['Enter o doble clic', 'En un hueco vacío, escribir una expresión (se convierte en bloques)'],
      ['M, Flechas, Enter', 'Mover el bloque (Esc cancela); Shift+M mueve la pila'],
      ['Supr', 'Eliminar el bloque'],
      ['D / Ctrl+C / Ctrl+V', 'Duplicar / copiar / pegar el bloque'],
      ['Shift+F10 o Ctrl+Enter', 'Menú del bloque'],
      ['T / W', 'Ir a la caja de herramientas / al lienzo'],
      ['N / B', 'Pila siguiente / anterior'],
      ['I / Shift+I', 'Anunciar el bloque / con detalle (lector de pantalla)'],
    ],
  },
  {
    title: 'En las pestañas y los paneles',
    rows: [
      ['F6 / Shift+F6', 'Ir a la región siguiente / anterior de la página'],
      ['Ctrl+Alt+RePág / Ctrl+Alt+AvPág', 'Archivo anterior / siguiente'],
      ['F2 / Supr', 'En la pestaña de un archivo: renombrarlo / eliminarlo'],
      ['Alt+Shift+Flechas', 'Con el foco en la pestaña de un panel, moverlo'],
    ],
  },
  {
    title: 'En la terminal',
    rows: [
      ['↑ / ↓', 'Líneas anteriores'],
      ['Ctrl+R', 'Buscar en las líneas anteriores'],
      ['Ctrl+C', 'Descartar la entrada a medio escribir'],
    ],
  },
];

/**
 * Ayuda › Atajos de teclado (M97): un grupo por menú con sus ítems que
 * tienen atajo (la descripción es `ayuda`, o si no el nombre del ítem), y
 * después los atajos sin menú. Puro: se prueba en Node.
 */
export function shortcutHelp(menus: readonly Menu[], extra: readonly ShortcutGroup[] = KEYBOARD_ONLY): ShortcutGroup[] {
  const fromMenus = menus.flatMap((m): ShortcutGroup[] => {
    const rows = m.items.flatMap((it): [string, string][] => (it !== 'sep' && it.shortcut ? [[it.shortcut, it.ayuda ?? it.label]] : []));
    return rows.length ? [{ title: m.label, rows }] : [];
  });
  return [...fromMenus, ...extra];
}

/** Un trozo de la combinación: una tecla, o el texto entre teclas («+», «/», «o»). */
export type KeyPart = { key: string } | { text: string };

/** Palabras que no son teclas (se muestran como texto). */
const NOT_KEYS = new Set(['clic']);

/**
 * Separa `Ctrl+Shift+/ o Ctrl+Alt+D` en teclas y separadores. Las
 * alternativas van separadas por « / », « o » o «, »; las teclas de una
 * combinación, por «+» (una tecla «+» sola también vale).
 */
export function keyParts(s: string): KeyPart[] {
  const out: KeyPart[] = [];
  const chunks = s.split(/( \/ | o |, )/);
  chunks.forEach((chunk, i) => {
    if (i % 2 === 1) {
      out.push({ text: chunk === ', ' ? ', ' : ` ${chunk.trim()} ` });
      return;
    }
    const keys = chunk === '+' ? ['+'] : chunk.split(/\+(?=.)/);
    keys.forEach((k, j) => {
      if (j > 0) out.push({ text: '+' });
      out.push(NOT_KEYS.has(k) ? { text: k } : { key: k });
    });
  });
  return out;
}

/** Convierte un atajo humano («Ctrl+Shift+F5») al formato `aria-keyshortcuts` («Control+Shift+F5»). */
export function ariaKeyShortcut(shortcut: string): string {
  return shortcut
    .split(/ o | \/ /)
    .map((combo) =>
      combo
        .trim()
        .split(/\+(?=.)/)
        .map((k) => (k === 'Ctrl' ? 'Control' : k === '+' ? 'Plus' : k))
        .join('+'),
    )
    .join(' ');
}

/** Quita un sufijo de atajo entre paréntesis al final de un `title` y aplica el formato «Base (Atajo)». */
export function buttonTitleWithShortcut(base: string, shortcut: string): string {
  const clean = base.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return `${clean} (${shortcut})`;
}
