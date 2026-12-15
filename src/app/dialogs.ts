/**
 * Diálogos de la interfaz (M17): el de ayuda (`#help-dialog`, título y nodos
 * armados a mano, nunca HTML) y el que pide un dato (`#ask-dialog`).
 */
import { keyParts, SHORTCUT_GROUPS } from './shortcuts.js';
import { view } from './ctx.js';

export const helpDialog = document.getElementById('help-dialog') as HTMLDialogElement;
/** Diálogo con un título y nodos armados a mano (nunca HTML). */
export function showDialog(title: string, nodes: Node[]) {
  document.getElementById('help-title')!.textContent = title;
  document.getElementById('help-body')!.replaceChildren(...nodes);
  helpDialog.showModal();
}
/** Una combinación de teclas, con cada tecla en un `<kbd>`. */
export function keysElement(s: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'keys';
  for (const p of keyParts(s)) {
    if ('key' in p) {
      const k = document.createElement('kbd');
      k.textContent = p.key;
      span.append(k);
    } else span.append(p.text);
  }
  return span;
}

/** Ayuda › Atajos de teclado: una tabla por categoría, con las teclas como teclas. */
export function showShortcuts() {
  const nodes: Node[] = [];
  for (const g of SHORTCUT_GROUPS) {
    const h = document.createElement('h3');
    h.textContent = g.title;
    const table = document.createElement('table');
    table.className = 'shortcuts';
    for (const [keys, what] of g.rows) {
      const tr = table.insertRow();
      const k = document.createElement('th');
      k.scope = 'row';
      k.append(keysElement(keys));
      tr.append(k);
      tr.insertCell().textContent = what;
    }
    nodes.push(h, table);
  }
  showDialog('Atajos de teclado', nodes);
  helpDialog.classList.add('wide');
  helpDialog.addEventListener('close', () => helpDialog.classList.remove('wide'), { once: true });
}

/** Muestra la ayuda: un título y filas de dos columnas. */
export function showHelp(title: string, rows: [string, string][], note?: string) {
  const table = document.createElement('table');
  for (const [a, b] of rows) {
    const tr = table.insertRow();
    const k = document.createElement('th');
    k.scope = 'row';
    k.textContent = a;
    tr.append(k);
    tr.insertCell().textContent = b;
  }
  const nodes: Node[] = [table];
  if (note) {
    const p = document.createElement('p');
    p.textContent = note;
    nodes.push(p);
  }
  showDialog(title, nodes);
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

const askDialog = document.getElementById('ask-dialog') as HTMLDialogElement;
const askForm = document.getElementById('ask-form') as HTMLFormElement;
const askError = document.getElementById('ask-error')!;
const askOk = document.getElementById('ask-ok') as HTMLButtonElement;
document.getElementById('ask-cancel')!.addEventListener('click', () => askDialog.close('cancel'));

/** Muestra el diálogo con `body`; resuelve true si se aceptó. `check` puede rechazar con un mensaje. */
export function ask(title: string, body: Node[], okLabel: string, check: () => string | null = () => null): Promise<boolean> {
  // Uno por vez: abrir otro encima sumaría un segundo `submit` al mismo formulario.
  if (askDialog.open) return Promise.resolve(false);
  document.getElementById('ask-title')!.textContent = title;
  document.getElementById('ask-body')!.replaceChildren(...body);
  askError.textContent = '';
  askOk.textContent = okLabel;
  askDialog.returnValue = '';
  return new Promise((resolve) => {
    const onSubmit = (e: SubmitEvent) => {
      // El diálogo se cierra a mano: con `method="dialog"`, Firefox pone en
      // `returnValue` el valor del botón ('') después de este evento, y el
      // diálogo parecería cancelado.
      e.preventDefault();
      const err = check();
      if (err) {
        askError.textContent = err;
        return;
      }
      askDialog.close('ok');
    };
    askForm.addEventListener('submit', onSubmit);
    askDialog.addEventListener(
      'close',
      () => {
        askForm.removeEventListener('submit', onSubmit);
        resolve(askDialog.returnValue === 'ok');
        view.focus();
      },
      { once: true },
    );
    askDialog.showModal();
  });
}

export async function askText(title: string, label: string, initial: string, validate: (v: string) => string | null): Promise<string | null> {
  const l = document.createElement('label');
  l.textContent = label;
  const field = document.createElement('input');
  field.id = 'ask-field';
  field.type = 'text';
  field.value = initial;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.addEventListener('input', () => (askError.textContent = ''));
  l.append(field);
  queueMicrotask(() => {
    field.focus();
    // Se selecciona el nombre sin la extensión, como en los exploradores de archivos.
    const dot = initial.lastIndexOf('.');
    field.setSelectionRange(0, dot > 0 ? dot : initial.length);
  });
  const ok = await ask(title, [l], 'Aceptar', () => validate(field.value.trim()));
  return ok ? field.value.trim() : null;
}

export function askConfirm(title: string, text: string, okLabel: string): Promise<boolean> {
  const p = document.createElement('p');
  p.textContent = text;
  queueMicrotask(() => document.getElementById('ask-cancel')!.focus());
  return ask(title, [p], okLabel);
}
