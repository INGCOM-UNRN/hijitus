/**
 * Esquema del programa (M68): las funciones, anidadas, y el código
 * principal. `outlineOf` es puro (se prueba en Node); `Outline` es la vista,
 * con el patrón `tree` de ARIA, y solo se redibuja si el esquema cambió.
 */
import { childBodies, type Module, type Stmt } from '../sync/model.js';

export interface OutlineItem {
  /** ID de la sentencia (el del bloque). */
  id: string;
  label: string;
  kind: 'def' | 'class' | 'main';
  children: OutlineItem[];
}

/** Las funciones y clases de `body`, con las que están adentro (también dentro de if, for, while o try). */
function defsIn(body: Stmt[]): OutlineItem[] {
  const out: OutlineItem[] = [];
  for (const s of body) {
    if (s.kind === 'def') out.push({ id: s.id, label: `${s.name}(${s.params.join(', ')})`, kind: 'def', children: defsIn(s.body) });
    else if (s.kind === 'class') out.push({ id: s.id, label: s.base === null ? s.name : `${s.name}(${s.base})`, kind: 'class', children: defsIn(s.body) });
    else for (const b of childBodies(s)) out.push(...defsIn(b));
  }
  return out;
}

/** ¿Es parte del código que corre al ejecutar el módulo? (no una función, un import, un comentario o un borrador) */
const isMainCode = (s: Stmt) => s.kind !== 'def' && s.kind !== 'class' && s.kind !== 'import' && s.kind !== 'comment' && s.kind !== 'draft';

/** El esquema: las funciones en orden y, al final, el código principal (su primera sentencia). */
export function outlineOf(m: Module): OutlineItem[] {
  const items = defsIn(m.body);
  const main = m.body.find(isMainCode);
  if (main) items.push({ id: main.id, label: 'Código principal', kind: 'main', children: [] });
  return items;
}

/** Lo que se ve del esquema: si no cambió, no se redibuja. */
export function outlineKey(items: OutlineItem[]): string {
  return JSON.stringify(items);
}

/** Vista del esquema: un árbol que se maneja con el teclado (flechas, Inicio, Fin, Enter). */
export class Outline {
  private key = '';
  private readonly tree: HTMLUListElement;
  private readonly empty: HTMLDivElement;
  private current: string | null = null;

  constructor(
    host: HTMLElement,
    private readonly pick: (id: string) => void,
    onEmptyAction?: () => void,
  ) {
    this.tree = document.createElement('ul');
    this.tree.className = 'outline-tree';
    this.tree.setAttribute('role', 'tree');
    this.tree.setAttribute('aria-label', 'Esquema del programa');
    this.empty = document.createElement('div');
    this.empty.className = 'panel-empty outline-empty';
    const p = document.createElement('p');
    p.textContent = 'El esquema muestra las funciones, clases y el código principal del archivo.';
    this.empty.append(p);
    if (onEmptyAction) {
      const actions = document.createElement('div');
      actions.className = 'panel-empty-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Ir al código';
      btn.addEventListener('click', onEmptyAction);
      actions.append(btn);
      this.empty.append(actions);
    }
    host.append(this.tree, this.empty);
    this.tree.addEventListener('keydown', (e) => this.onKey(e));
    this.tree.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLLIElement>('[role="treeitem"]');
      if (!li) return;
      e.stopPropagation();
      this.focus(li);
      this.pick(li.dataset.id!);
    });
  }

  /** Muestra `items`; devuelve false si eran los mismos (no se tocó el DOM). */
  update(items: OutlineItem[]): boolean {
    const key = outlineKey(items);
    if (key === this.key) return false;
    this.key = key;
    const hadFocus = this.tree.contains(document.activeElement);
    const build = (list: OutlineItem[], level: number, into: HTMLElement) => {
      for (const it of list) {
        const li = document.createElement('li');
        li.setAttribute('role', 'treeitem');
        li.setAttribute('aria-level', String(level));
        li.dataset.id = it.id;
        li.className = `outline-item outline-${it.kind}`;
        li.tabIndex = -1;
        const label = document.createElement('span');
        label.className = 'outline-label';
        label.textContent = it.kind === 'main' ? it.label : `${it.kind} ${it.label}`;
        li.append(label);
        if (it.children.length) {
          li.setAttribute('aria-expanded', 'true');
          const group = document.createElement('ul');
          group.setAttribute('role', 'group');
          build(it.children, level + 1, group);
          li.append(group);
        }
        into.append(li);
      }
    };
    this.tree.replaceChildren();
    build(items, 1, this.tree);
    this.empty.hidden = items.length > 0;
    const all = this.items();
    const keep = all.find((li) => li.dataset.id === this.current) ?? all[0];
    if (keep) keep.tabIndex = 0;
    if (hadFocus) keep?.focus();
    return true;
  }

  private items(): HTMLLIElement[] {
    // Todos los nodos están expandidos: el orden visible es el del documento.
    return [...this.tree.querySelectorAll<HTMLLIElement>('[role="treeitem"]')];
  }

  private focus(li: HTMLLIElement) {
    for (const x of this.items()) x.tabIndex = -1;
    li.tabIndex = 0;
    li.focus();
    this.current = li.dataset.id ?? null;
  }

  private onKey(e: KeyboardEvent) {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>('[role="treeitem"]');
    if (!li) return;
    const all = this.items();
    const i = all.indexOf(li);
    let to: HTMLLIElement | undefined;
    switch (e.key) {
      case 'ArrowDown':
        to = all[i + 1];
        break;
      case 'ArrowUp':
        to = all[i - 1];
        break;
      case 'Home':
        to = all[0];
        break;
      case 'End':
        to = all[all.length - 1];
        break;
      case 'ArrowRight':
        to = li.querySelector<HTMLLIElement>('[role="treeitem"]') ?? undefined;
        break;
      case 'ArrowLeft':
        to = li.parentElement?.closest<HTMLLIElement>('[role="treeitem"]') ?? undefined;
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        this.pick(li.dataset.id!);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (to) this.focus(to);
  }
}
