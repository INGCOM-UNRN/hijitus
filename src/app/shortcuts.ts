/**
 * Ayuda › Atajos de teclado: los atajos por categoría y cómo se separa una
 * combinación en teclas para mostrarlas con `<kbd>`. Puro (se prueba en Node).
 */

export interface ShortcutGroup {
  title: string;
  rows: [keys: string, what: string][];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Ejecutar y depurar',
    rows: [
      ['F5', 'Ejecutar, o Continuar en una pausa'],
      ['Shift+F5', 'Terminar la ejecución'],
      ['F10', 'Paso'],
      ['F11', 'Entrar en la función'],
      ['Shift+F11', 'Salir de la función'],
      ['Alt+F5', 'En una pausa, mostrar la línea y el bloque donde está detenido el programa'],
      ['Ctrl+Shift+F10 / Ctrl+Shift+F11', 'Paso atrás / adelante: volver a mirar las pausas anteriores (el programa no retrocede)'],
      ['Ctrl+Shift+F5', 'Ejecutar otra vez con la misma entrada de la última ejecución'],
      ['Ctrl+Shift+Enter', 'Probar casos: correr las pruebas del ejercicio o las propias'],
      ['Ctrl+F10', 'Ejecutar hasta la sentencia del cursor (o del bloque con el foco): depura sin pausar hasta ahí'],
      ['F9', 'Poner o quitar el breakpoint de la línea del cursor, o del bloque seleccionado'],
    ],
  },
  {
    title: 'Archivos',
    rows: [
      ['Ctrl+O', 'Abrir uno o varios .py (se agregan al proyecto)'],
      ['Ctrl+S', 'Descargar el archivo activo'],
      ['Ctrl+Alt+N', 'Nuevo archivo'],
      ['Ctrl+Alt+RePág / Ctrl+Alt+AvPág', 'Archivo anterior / siguiente'],
      ['F2 / Supr', 'En una pestaña: renombrar / eliminar el archivo'],
    ],
  },
  {
    title: 'Edición del texto',
    rows: [
      ['Ctrl+Z / Ctrl+Y', 'Deshacer / Rehacer (también desde los bloques)'],
      ['Shift+Alt+F', 'Formatear'],
      ['Ctrl+Shift+/ o Ctrl+Alt+D', 'Convertir las sentencias seleccionadas en borrador, o volver a código'],
      ['Alt+↑ / Alt+↓', 'Mover la línea; en la cabecera de un if, for, while, def o try, la sentencia entera'],
      ['Alt+Shift+↓', 'Duplicar la línea; en una cabecera, la sentencia entera'],
      ['F12 o Ctrl+clic', 'Ir a la definición del nombre (también sobre un bloque de variable)'],
      ['F2', 'Renombrar la variable del cursor en su ámbito'],
      ['Tab / Shift+Tab', 'Ir al hueco ___ siguiente / anterior (también en los bloques). Con huecos, Tab no sale del editor'],
    ],
  },
  {
    title: 'Bloques',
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
    title: 'Paneles',
    rows: [
      ['Ctrl+Alt+B', 'Pasar del texto al bloque de la línea, y del bloque a su línea'],
      ['Ctrl+`', 'Ir a la terminal'],
      ['Ctrl+,', 'Preferencias'],
      ['Alt+1 / Alt+5', 'Cambiar de perfil de ventanas (Inicial, Estudiar, Practicar, Depurar, Solo código)'],
      ['Alt+Shift+Flechas', 'Con el foco en la pestaña de un panel, moverlo'],
    ],
  },
  {
    title: 'Terminal',
    rows: [
      ['↑ / ↓', 'Líneas anteriores'],
      ['Ctrl+C', 'Descartar la entrada a medio escribir'],
      ['Ctrl+L', 'Limpiar la terminal'],
    ],
  },
];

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
