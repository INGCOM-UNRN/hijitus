/**
 * Barra de menús estilo IDE (patrón `menubar` de ARIA).
 *
 * Teclado: en la barra, ←/→ cambian de menú y ↓, Enter o Espacio lo abren; en
 * un menú, ↑/↓ (y Inicio/Fin) recorren los ítems, Enter o Espacio activan,
 * ←/→ pasan al menú vecino y Escape cierra. Al activar un ítem, el foco
 * vuelve a donde estaba antes de entrar a la barra (el editor, en general).
 *
 * El estado de cada ítem (habilitado, marcado) se consulta al abrir el menú:
 * los ítems que repiten un botón de la barra de herramientas leen su
 * `disabled`, así los dos nunca se contradicen.
 */

export type MenuItem =
  | 'sep'
  | {
      label: string;
      /** Atajo que se muestra a la derecha (solo texto: el atajo lo atiende quien lo define). */
      shortcut?: string;
      /** Descripción para Ayuda › Atajos de teclado (M97), si el nombre no alcanza. */
      ayuda?: string;
      /** Botón asociado en la interfaz (M120): recibe `title` y `aria-keyshortcuts` desde `shortcut`. */
      button?: HTMLElement;
      action: () => void;
      enabled?: () => boolean;
      /** Si está, el ítem es una casilla (`menuitemcheckbox`). */
      checked?: () => boolean;
    };

export interface Menu {
  label: string;
  items: MenuItem[];
}

export function buildMenubar(bar: HTMLElement, menus: Menu[]) {
  const tops: HTMLButtonElement[] = [];
  const panels: HTMLElement[] = [];
  let open = -1;
  let returnFocus: HTMLElement | null = null;

  const entries = (i: number) => [...panels[i]!.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')];
  const enabledEntries = (i: number) => entries(i).filter((b) => b.getAttribute('aria-disabled') !== 'true');

  function refresh(i: number) {
    const items = menus[i]!.items.filter((x) => x !== 'sep');
    entries(i).forEach((b, k) => {
      const it = items[k]!;
      b.setAttribute('aria-disabled', String(it.enabled ? !it.enabled() : false));
      if (it.checked) b.setAttribute('aria-checked', String(it.checked()));
    });
  }

  function close(focusTop = false) {
    if (open < 0) return;
    const i = open;
    panels[i]!.hidden = true;
    tops[i]!.setAttribute('aria-expanded', 'false');
    open = -1;
    if (focusTop) tops[i]!.focus();
  }

  function show(i: number, focus: 'first' | 'last' | 'none' = 'none') {
    if (open !== i) close();
    refresh(i);
    panels[i]!.hidden = false;
    fitInViewport(panels[i]!);
    tops[i]!.setAttribute('aria-expanded', 'true');
    open = i;
    setRoving(i);
    const list = enabledEntries(i);
    if (focus === 'first') list[0]?.focus();
    else if (focus === 'last') list[list.length - 1]?.focus();
  }

  /** En una pantalla angosta el menú se corre a la izquierda para no salirse del viewport. */
  function fitInViewport(panel: HTMLElement) {
    panel.style.left = '';
    const r = panel.getBoundingClientRect();
    const sobra = r.right - (document.documentElement.clientWidth - 4);
    if (sobra > 0) panel.style.left = `${-Math.min(sobra, r.left - 4)}px`;
  }

  /** Un solo botón de la barra es alcanzable con Tab. */
  function setRoving(i: number) {
    tops.forEach((t, k) => (t.tabIndex = k === i ? 0 : -1));
  }

  function activate(it: Exclude<MenuItem, 'sep'>) {
    if (it.enabled && !it.enabled()) return;
    close();
    const back = returnFocus;
    returnFocus = null;
    back?.focus();
    it.action();
  }

  menus.forEach((m, i) => {
    const top = document.createElement('button');
    top.type = 'button';
    top.className = 'menu-top';
    top.textContent = m.label;
    top.setAttribute('role', 'menuitem');
    top.setAttribute('aria-haspopup', 'menu');
    top.setAttribute('aria-expanded', 'false');
    top.id = `menu-${i}`;
    top.tabIndex = i === 0 ? 0 : -1;

    const panel = document.createElement('div');
    panel.className = 'menu';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-labelledby', top.id);
    panel.hidden = true;
    for (const it of m.items) {
      if (it === 'sep') {
        const hr = document.createElement('div');
        hr.setAttribute('role', 'separator');
        hr.className = 'menu-sep';
        panel.append(hr);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.setAttribute('role', it.checked ? 'menuitemcheckbox' : 'menuitem');
      const lbl = document.createElement('span');
      lbl.className = 'menu-label';
      lbl.textContent = it.label;
      b.append(lbl);
      if (it.shortcut) {
        const k = document.createElement('span');
        k.className = 'menu-key';
        k.textContent = it.shortcut;
        b.append(k);
      }
      b.addEventListener('click', () => activate(it));
      b.addEventListener('pointerenter', () => b.focus());
      panel.append(b);
    }

    top.addEventListener('pointerdown', (e) => {
      // Se guarda a dónde volver antes de que el botón tome el foco.
      if (!bar.contains(document.activeElement)) returnFocus = document.activeElement as HTMLElement | null;
      e.preventDefault();
      if (open === i) close();
      else {
        top.focus();
        show(i);
      }
    });
    top.addEventListener('click', (e) => {
      // Activación por teclado (Enter/Espacio) o por tecnología asistiva.
      if (e.detail !== 0) return;
      if (open === i) close();
      else show(i, 'first');
    });
    top.addEventListener('pointerenter', () => {
      if (open >= 0 && open !== i) {
        top.focus();
        show(i);
      }
    });
    top.addEventListener('keydown', (e) => {
      const n = menus.length;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const j = (i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
        tops[j]!.focus();
        setRoving(j);
        if (open >= 0) show(j);
      } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show(i, 'first');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        show(i, 'last');
      } else if (e.key === 'Escape') {
        close();
        returnFocus?.focus();
        returnFocus = null;
      }
    });

    panel.addEventListener('keydown', (e) => {
      const list = enabledEntries(i);
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const n = menus.length;
      switch (e.key) {
        case 'ArrowDown':
          list[(at + 1) % list.length]?.focus();
          break;
        case 'ArrowUp':
          list[(at - 1 + list.length) % list.length]?.focus();
          break;
        case 'Home':
          list[0]?.focus();
          break;
        case 'End':
          list[list.length - 1]?.focus();
          break;
        case 'ArrowRight':
        case 'ArrowLeft': {
          const j = (i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
          tops[j]!.focus();
          show(j, 'first');
          break;
        }
        case 'Escape':
          close(true);
          break;
        case 'Tab':
          close();
          return; // Tab sigue su curso normal.
        default:
          return;
      }
      e.preventDefault();
    });

    const wrap = document.createElement('div');
    wrap.className = 'menu-wrap';
    wrap.setAttribute('role', 'none');
    wrap.append(top, panel);
    bar.append(wrap);
    tops.push(top);
    panels.push(panel);
  });

  // Recordar a dónde volver cuando se entra a la barra con el teclado.
  bar.addEventListener('focusin', (e) => {
    const from = e.relatedTarget as HTMLElement | null;
    if (from && !bar.contains(from)) returnFocus = from;
  });
  document.addEventListener('pointerdown', (e) => {
    if (open >= 0 && !bar.contains(e.target as Node)) close();
  });
  bar.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (open >= 0 && to && !bar.contains(to)) close();
  });

  return { close };
}
