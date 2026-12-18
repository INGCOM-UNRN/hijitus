/**
 * Paneles reorganizables: la vista de `docklayout.ts`.
 *
 * Cada panel es un elemento que ya existe en la página (el editor, los
 * bloques, la terminal…). La vista nunca lo recrea: lo mueve dentro de un
 * envoltorio propio (`.dock-panel`, `role="tabpanel"`), así CodeMirror,
 * Blockly y el lienzo conservan su estado. Las pestañas también son
 * persistentes (`#tab-<panel>`), y se mueven entre las barras de los grupos.
 *
 * - Arrastrar una pestaña la suelta como pestaña de otro grupo (centro), a un
 *   lado de un grupo (lo divide) o en un borde de toda la disposición.
 * - Teclado: ←/→ entre las pestañas de un grupo, Alt+Mayús+flecha mueve el
 *   panel al grupo vecino (o abre uno nuevo a ese lado), y los divisores se
 *   mueven con las flechas.
 * - Un panel se cierra con la × de su grupo o con Supr en su pestaña: queda
 *   en su lugar, oculto, y `show` (la barra de actividad, o quien lo necesite)
 *   lo vuelve a abrir ahí.
 * - Maximizar (M109: doble clic en la pestaña, el botón ⤢ de su grupo o
 *   Ctrl+Alt+M) muestra el grupo del panel en todo el lugar. Es un estado de
 *   la vista: con clases (`.dock-max`, `.max-path`), sin tocar la disposición
 *   ni lo guardado.
 * - La disposición y los paneles cerrados se guardan en `localStorage`.
 */
import {
  activate,
  groupOf,
  groupsOf,
  movePanel,
  movePanelToEdge,
  moveToward,
  parseLayout,
  resize,
  type Group,
  type Node,
  type PanelId,
  type Side,
  type Split,
  type Zone,
} from "./docklayout.js";

export interface PanelSpec {
  id: PanelId;
  title: string;
  el: HTMLElement;
  /** Si arranca disponible (un panel no disponible no muestra su pestaña). */
  available?: boolean;
}

/** Distancia (px) al borde de la disposición para soltar ahí. */
const EDGE_PX = 14;
/** Movimiento (px) desde el que un clic en una pestaña es un arrastre. */
const DRAG_PX = 6;
const KEY_STEP = 0.03;

const key = (g: Group) => g.panels.join("\0");

type Target =
  | { kind: "group"; panel: PanelId; zone: Zone; rect: DOMRect }
  | { kind: "edge"; side: Side; rect: DOMRect };

/**
 * El lugar de cada hijo de una división: su fracción entre los que se ven.
 * Con `flex-grow`, si los que se ven suman menos de 1 el navegador deja libre
 * el resto, así que un grupo oculto (p. ej. con solo paneles no disponibles)
 * dejaba un hueco en lugar de cederle el lugar a sus vecinos.
 */
function setFlex(kids: HTMLElement[], sizes: readonly number[]) {
  const total = kids.reduce((a, k, i) => a + (k.hidden ? 0 : (sizes[i] ?? 0)), 0) || 1;
  kids.forEach((k, i) => {
    k.style.flex = `${(sizes[i] ?? 0) / total} 1 0`;
  });
}

function scrollTabIntoView(bar: HTMLElement, tab: HTMLElement) {
  const br = bar.getBoundingClientRect();
  const tr = tab.getBoundingClientRect();
  if (br.width === 0 || tr.width === 0) return;
  if (tr.left < br.left) bar.scrollLeft += tr.left - br.left;
  else if (tr.right > br.right) bar.scrollLeft += tr.right - br.right;
}

export class Dock {
  private root: Node;
  private readonly specs = new Map<PanelId, PanelSpec>();
  private readonly tabs = new Map<PanelId, HTMLButtonElement>();
  private readonly wrappers = new Map<PanelId, HTMLElement>();
  private readonly available = new Set<PanelId>();
  private only: ReadonlySet<PanelId> | null = null;
  private headObservers: ResizeObserver[] = [];
  private moreMenu: { el: HTMLElement; btn: HTMLButtonElement; close: (refocus?: boolean) => void } | null = null;
  private prevLayout: { root: Node; closed: PanelId[]; max: PanelId | null } | null = null;
  private undoToast: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
  /** El elemento de cada grupo, por sus paneles (activar o cambiar tamaños crea grupos nuevos, con los mismos paneles). */
  private readonly groupEls = new Map<string, HTMLElement>();
  /** Se llama después de cada cambio de la disposición (para que los paneles se acomoden). */
  onChange: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  /** Los paneles cerrados: siguen en la disposición, ocultos, hasta que se abren. */
  private readonly closed = new Set<PanelId>();
  /** El panel cuyo grupo ocupa todo el lugar (M109), o ninguno. No se guarda. */
  private max: PanelId | null = null;
  /** Pantalla angosta (M111): siempre hay uno maximizado, y mostrar un panel es maximizarlo. */
  private compact = false;

  constructor(
    private readonly container: HTMLElement,
    specs: PanelSpec[],
    private readonly defaults: () => Node,
    private readonly storageKey: string,
  ) {
    container.classList.add("dock");
    for (const s of specs) {
      this.specs.set(s.id, s);
      if (s.available !== false) this.available.add(s.id);
      const tab = document.createElement("button");
      tab.type = "button";
      tab.id = `tab-${s.id}`;
      tab.className = "dock-tab";
      tab.setAttribute("role", "tab");
      tab.textContent = s.title;
      tab.title = `${s.title} (arrastrá la pestaña para mover el panel; Alt+Mayús+flecha lo mueve con el teclado; doble clic lo maximiza; Supr lo cierra)`;
      const wrap = document.createElement("div");
      wrap.id = `panel-${s.id}`;
      wrap.className = "dock-panel";
      wrap.dataset.panel = s.id;
      wrap.setAttribute("role", "tabpanel");
      wrap.setAttribute("aria-labelledby", tab.id);
      tab.setAttribute("aria-controls", wrap.id);
      wrap.append(s.el);
      this.tabs.set(s.id, tab);
      this.wrappers.set(s.id, wrap);
      this.wireTab(s.id, tab);
    }
    this.root = this.load() ?? defaults();
    this.loadClosed();
    this.render();
  }

  /** Avisa de cada cambio de la disposición, de lo que se ve o de lo cerrado (la barra de actividad). */
  subscribe(f: () => void) {
    this.listeners.add(f);
  }

  private changed() {
    this.onChange?.();
    for (const f of this.listeners) f();
  }

  /** Los paneles, en el orden en que se registraron. */
  panels(): { id: PanelId; title: string }[] {
    return [...this.specs.values()].map((s) => ({ id: s.id, title: s.title }));
  }

  /** Tiene sentido ahora (la guía, las pruebas) y, en el modo proyector, está entre los que se ven. */
  isAvailable(id: PanelId): boolean {
    return this.available.has(id) && (!this.only || this.only.has(id));
  }

  isOpen(id: PanelId): boolean {
    return !this.closed.has(id);
  }

  /** Cierra el panel (queda en su lugar, oculto). El foco pasa a la pestaña que queda al frente. */
  close(id: PanelId) {
    if (!this.specs.has(id) || this.closed.has(id)) return;
    const snap = this.snapshot();
    const hadFocus = this.wrappers.get(id)?.contains(document.activeElement) || this.tabs.get(id) === document.activeElement;
    this.closed.add(id);
    this.saveClosed();
    this.render();
    if (hadFocus) {
      const g = groupOf(this.root, id);
      const front = g && this.groupShown(g) ? this.shownPanel(g) : undefined;
      if (front) this.tabs.get(front)!.focus();
    }
    this.offerUndo(`Se cerró ${this.specs.get(id)!.title}`, snap);
  }

  // ------------------------------------------------------------------ API

  /** Pone el panel al frente de su grupo. */
  show(id: PanelId) {
    if (!this.specs.has(id)) return;
    // En pantalla angosta (M111), mostrar un panel es pasar a él.
    if (this.compact) this.max = id;
    this.root = activate(this.root, id);
    // Uno cerrado se vuelve a abrir donde estaba.
    if (this.closed.delete(id)) {
      this.saveClosed();
      this.render();
    } else this.update();
    this.save();
  }

  /** ¿El panel está al frente (y su grupo se ve, sin que lo tape uno maximizado)? */
  isShown(id: PanelId): boolean {
    const g = groupOf(this.root, id)!;
    return (
      this.wrappers.get(id)?.hidden === false &&
      this.groupEls.get(key(g))?.hidden === false &&
      (this.max === null || groupOf(this.root, this.max) === g)
    );
  }

  /** El panel maximizado (su grupo ocupa todo el lugar), o null. */
  maximized(): PanelId | null {
    return this.max;
  }

  /** Muestra el grupo del panel en todo el lugar, con el panel al frente. */
  maximize(id: PanelId) {
    if (!this.specs.has(id)) return;
    this.max = id;
    this.show(id);
    this.applyMax();
    this.changed();
  }

  /**
   * Pantalla angosta (M111): un panel por vez. Al entrar se maximiza el que se
   * ve (o el código); al salir, todo vuelve a la disposición de siempre.
   */
  setCompact(on: boolean) {
    if (this.compact === on) return;
    this.compact = on;
    this.container.classList.toggle('dock-compact', on);
    this.max = null;
    this.applyMax();
    this.changed();
  }

  isCompact(): boolean {
    return this.compact;
  }

  /** Vuelve a la disposición de siempre, con los tamaños de antes (en pantalla angosta, no). */
  restore() {
    if (this.max === null || this.compact) return;
    this.max = null;
    this.applyMax();
    this.changed();
  }

  toggleMaximize(id: PanelId) {
    if (this.max !== null && groupOf(this.root, this.max) === groupOf(this.root, id)) this.restore();
    else this.maximize(id);
  }

  /** Marca el grupo maximizado y sus antecesores; lo demás lo oculta el CSS. */
  private applyMax() {
    let g = this.max === null ? null : groupOf(this.root, this.max);
    // Un maximizado que ya no se ve (se cerró o dejó de estar disponible) se suelta.
    if (g && !this.groupShown(g)) this.max = null;
    // En pantalla angosta siempre hay uno: el código si se ve, si no el primero que se vea.
    if (this.compact && this.max === null) {
      const groups = groupsOf(this.root).filter((x) => this.groupShown(x));
      const first = groups.find((x) => x.panels.includes('editor')) ?? groups[0];
      this.max = first ? (this.shownPanel(first) ?? null) : null;
      g = first ?? null;
    }
    for (const el of this.container.querySelectorAll('.max-path')) el.classList.remove('max-path');
    this.container.classList.toggle('dock-max', this.max !== null);
    if (this.max !== null) {
      let el: HTMLElement | null = this.groupEls.get(key(g!)) ?? null;
      while (el && el !== this.container) {
        el.classList.add('max-path');
        el = el.parentElement;
      }
    }
    for (const [k, el] of this.groupEls) {
      const b = el.querySelector<HTMLButtonElement>(':scope > .dock-head > .dock-max-btn');
      if (!b) continue;
      const on = this.max !== null && key(groupOf(this.root, this.max)!) === k;
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? '⤡' : '⤢';
      const front = this.shownPanel(groupOf(this.root, k.split('\0')[0]!)!);
      const title = front ? this.specs.get(front)!.title : '';
      b.setAttribute('aria-label', on ? `Restaurar ${title}` : `Maximizar ${title}`);
      b.title = on ? 'Volver a la disposición (doble clic en la pestaña, Ctrl+Alt+M)' : `Maximizar ${title} (doble clic en la pestaña, Ctrl+Alt+M)`;
    }
  }

  /** Muestra u oculta la pestaña de un panel que no siempre tiene sentido (la guía, las pruebas). */
  setAvailable(id: PanelId, on: boolean) {
    if (this.available.has(id) === on) return;
    const before = this.groupShown(groupOf(this.root, id)!);
    if (on) this.available.add(id);
    else this.available.delete(id);
    if (this.groupShown(groupOf(this.root, id)!) !== before) this.render();
    else this.update();
  }

  /**
   * M98 (modo proyector): solo se ven estos paneles; los demás quedan como no
   * disponibles hasta `setOnly(null)`. No se guarda: lo recuerda quien lo pide.
   */
  setOnly(ids: readonly PanelId[] | null) {
    this.only = ids ? new Set(ids) : null;
    this.render();
  }

  /** Disponible, abierto y, en el modo proyector, entre los que se ven. */
  private usable(id: PanelId): boolean {
    return this.isAvailable(id) && !this.closed.has(id);
  }

  /** Vuelve a la disposición por omisión. */
  reset() {
    this.setLayout(this.defaults(), { undoLabel: "Se restablecieron los paneles" });
  }

  /** Aplica una disposición completa (p. ej. un perfil de ventanas) y la guarda. */
  setLayout(node: Node, opts?: { undoLabel?: string }) {
    const snap = this.snapshot();
    this.root = node;
    // Una disposición completa (un perfil, la de siempre) se ve entera, sin maximizado.
    this.closed.clear();
    this.max = null;
    this.saveClosed();
    this.save();
    this.render();
    if (opts?.undoLabel !== "") this.offerUndo(opts?.undoLabel ?? "Se cambió la disposición", snap);
  }

  /** M121: deshace el último cambio de disposición (cerrar, mover, perfil o restablecer). */
  undoLayout(): boolean {
    if (!this.prevLayout) return false;
    const snap = this.prevLayout;
    this.prevLayout = null;
    this.clearUndoToast();
    this.root = snap.root;
    this.closed.clear();
    for (const id of snap.closed) this.closed.add(id);
    this.max = snap.max;
    this.saveClosed();
    this.save();
    this.render();
    return true;
  }

  private snapshot() {
    return { root: structuredClone(this.root), closed: [...this.closed], max: this.max };
  }

  private clearUndoToast() {
    if (!this.undoToast) return;
    clearTimeout(this.undoToast.timer);
    this.undoToast.el.remove();
    this.undoToast = null;
  }

  private offerUndo(label: string, snap: { root: Node; closed: PanelId[]; max: PanelId | null }) {
    this.prevLayout = snap;
    this.clearUndoToast();
    const el = document.createElement("div");
    el.id = "dock-undo";
    el.className = "dock-undo";
    el.setAttribute("role", "status");
    const txt = document.createElement("span");
    txt.textContent = `${label} · `;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dock-undo-btn";
    btn.textContent = "Deshacer";
    btn.addEventListener("click", () => this.undoLayout());
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "dock-undo-close";
    closeBtn.setAttribute("aria-label", "Cerrar aviso");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => this.clearUndoToast());
    el.append(txt, btn, closeBtn);
    document.body.append(el);
    const schedule = () =>
      setTimeout(() => {
        if (el.contains(document.activeElement)) {
          el.addEventListener("focusout", () => this.clearUndoToast(), { once: true });
        } else {
          this.clearUndoToast();
        }
      }, 8000);
    this.undoToast = { el, timer: schedule() };
  }

  layout(): Node {
    return structuredClone(this.root);
  }

  /** Marca o desmarca una pestaña como esperando entrada del alumno (M77). */
  setWaiting(id: PanelId, on: boolean) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    tab.classList.toggle('waiting', on);
    if (on) tab.setAttribute('data-waiting', 'true');
    else tab.removeAttribute('data-waiting');
  }

  // ------------------------------------------------------------------ guardado

  private load(): Node | null {
    try {
      const raw = localStorage.getItem(this.storageKey);
      return raw ? parseLayout(JSON.parse(raw), [...this.specs.keys()]) : null;
    } catch {
      return null;
    }
  }

  private loadClosed() {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(`${this.storageKey}-cerrados`) ?? '[]');
      if (Array.isArray(raw)) for (const id of raw) if (this.specs.has(id as PanelId)) this.closed.add(id as PanelId);
    } catch {
      // Lo guardado no vale: todos abiertos.
    }
  }

  private saveClosed() {
    try {
      if (this.closed.size) localStorage.setItem(`${this.storageKey}-cerrados`, JSON.stringify([...this.closed]));
      else localStorage.removeItem(`${this.storageKey}-cerrados`);
    } catch {
      // Sin espacio: vale solo en esta sesión.
    }
  }

  private save() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.root));
    } catch {
      // Sin espacio: la disposición vale solo en esta sesión.
    }
  }

  // ------------------------------------------------------------------ dibujo

  private groupShown(g: Group): boolean {
    return g.panels.some((p) => this.usable(p));
  }

  private nodeShown(n: Node): boolean {
    return n.kind === "group"
      ? this.groupShown(n)
      : n.children.some((c) => this.nodeShown(c));
  }

  /** El panel que se ve en el grupo: el activo, o el primero disponible. */
  private shownPanel(g: Group): PanelId | undefined {
    return this.usable(g.active)
      ? g.active
      : g.panels.find((p) => this.usable(p));
  }

  /** Arma la estructura de nuevo (después de mover un panel). Los paneles se mueven, no se recrean. */
  private render() {
    this.closeMoreMenu();
    for (const ro of this.headObservers) ro.disconnect();
    this.headObservers = [];
    const focused = document.activeElement as HTMLElement | null;
    this.groupEls.clear();
    const el = this.build(this.root, []);
    this.container.replaceChildren(el);
    this.update();
    if (
      focused &&
      focused !== document.activeElement &&
      document.contains(focused)
    )
      focused.focus({ preventScroll: true });
    this.changed();
  }

  private build(n: Node, path: number[]): HTMLElement {
    if (n.kind === "group") {
      const g = document.createElement("div");
      g.className = "dock-group";
      const bar = document.createElement("div");
      bar.className = "dock-tabs";
      bar.setAttribute("role", "tablist");
      bar.setAttribute("aria-label", "Paneles");
      const body = document.createElement("div");
      body.className = "dock-body";
      for (const p of n.panels) {
        bar.append(this.tabs.get(p)!);
        body.append(this.wrappers.get(p)!);
      }
      // La × cierra el panel que se ve (afuera de la lista de pestañas, que solo tiene pestañas).
      const head = document.createElement("div");
      head.className = "dock-head";
      const x = document.createElement("button");
      x.type = "button";
      x.className = "dock-close";
      x.textContent = "×";
      x.addEventListener("click", () => {
        const front = this.shownPanel(groupOf(this.root, n.panels[0]!)!);
        if (front) this.close(front);
      });
      // ⌄ muestra las pestañas que no entran en la cabecera (M110).
      const more = document.createElement("button");
      more.type = "button";
      more.className = "dock-more-btn";
      more.textContent = "⌄";
      more.setAttribute("aria-label", "Más paneles");
      more.title = "Mostrar pestañas ocultas";
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", "false");
      more.hidden = true;
      more.addEventListener("click", () => {
        if (this.moreMenu?.btn === more) this.closeMoreMenu(true);
        else this.openMoreMenu(bar, more, n.panels);
      });
      more.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          this.openMoreMenu(bar, more, n.panels, e.key === "ArrowUp");
        }
      });
      const checkOverflow = () => {
        more.hidden = bar.scrollWidth <= bar.clientWidth + 1;
      };
      const ro = new ResizeObserver(checkOverflow);
      ro.observe(head);
      ro.observe(bar);
      this.headObservers.push(ro);
      bar.addEventListener("scroll", checkOverflow, { passive: true });
      // ⤢ maximiza el grupo (M109).
      const m = document.createElement("button");
      m.type = "button";
      m.className = "dock-max-btn";
      m.addEventListener("click", () => {
        const front = this.shownPanel(groupOf(this.root, n.panels[0]!)!);
        if (front) this.toggleMaximize(front);
      });
      head.append(bar, more, m, x);
      g.append(head, body);
      this.groupEls.set(key(n), g);
      return g;
    }
    const s = document.createElement("div");
    s.className = "dock-split";
    s.dataset.dir = n.dir;
    const kids = n.children.map((c, i) => {
      const k = this.build(c, [...path, i]);
      k.hidden = !this.nodeShown(c);
      return k;
    });
    setFlex(kids, n.sizes);
    const shown = n.children.map((_, i) => i).filter((i) => !kids[i]!.hidden);
    kids.forEach((k, i) => {
      const at = shown.indexOf(i);
      if (at > 0) s.append(this.splitter(n, path, shown[at - 1]!, i, kids));
      s.append(k);
    });
    return s;
  }

  /** Muestra el panel al frente de cada grupo y marca las pestañas, sin tocar la estructura. */
  private update() {
    for (const g of groupsOf(this.root)) {
      const el = this.groupEls.get(key(g));
      if (el) el.hidden = !this.groupShown(g);
      const front = this.shownPanel(g);
      const x = el?.querySelector<HTMLButtonElement>(":scope > .dock-head > .dock-close");
      if (x && front) {
        const title = this.specs.get(front)!.title;
        x.setAttribute("aria-label", `Cerrar ${title}`);
        x.title = `Cerrar ${title} (se vuelve a abrir desde la barra de la izquierda)`;
      }
      for (const p of g.panels) {
        const tab = this.tabs.get(p)!;
        const on = p === front;
        tab.hidden = !this.usable(p);
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        this.wrappers.get(p)!.hidden = !on;
      }
      if (front && el && !el.hidden) {
        const bar = el.querySelector<HTMLElement>(":scope > .dock-head > .dock-tabs");
        if (bar) scrollTabIntoView(bar, this.tabs.get(front)!);
      }
    }
    this.applyMax();
    this.refreshOverflow();
    this.changed();
  }

  /** Actualiza la visibilidad del botón ⌄ de cada grupo (M110). */
  private refreshOverflow() {
    const run = () => {
      for (const el of this.groupEls.values()) {
        if (el.hidden) continue;
        const bar = el.querySelector<HTMLElement>(":scope > .dock-head > .dock-tabs");
        const more = el.querySelector<HTMLButtonElement>(":scope > .dock-head > .dock-more-btn");
        if (bar && more) more.hidden = bar.scrollWidth <= bar.clientWidth + 1;
      }
    };
    run();
    requestAnimationFrame(run);
  }

  private closeMoreMenu(refocus = false) {
    if (!this.moreMenu) return;
    const { close } = this.moreMenu;
    this.moreMenu = null;
    close(refocus);
  }

  /** Menú ARIA `menu` con las pestañas ocultas (o cortadas) del grupo (M110). */
  private openMoreMenu(bar: HTMLElement, btn: HTMLButtonElement, panels: readonly PanelId[], last = false) {
    this.closeMoreMenu();
    const br = bar.getBoundingClientRect();
    const visibles = panels.filter((p) => this.usable(p));
    const ocultas = visibles.filter((p) => {
      const tr = this.tabs.get(p)!.getBoundingClientRect();
      return tr.left < br.left - 1 || tr.right > br.right + 1;
    });
    const list = ocultas.length ? ocultas : visibles;
    if (!list.length) return;

    const menu = document.createElement("div");
    menu.className = "dock-more-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Más paneles");
    const items: HTMLButtonElement[] = [];

    const close = (refocus = false) => {
      menu.remove();
      btn.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", onDoc, true);
      window.removeEventListener("resize", onResize);
      if (refocus && document.contains(btn)) btn.focus();
    };
    const onDoc = (e: PointerEvent) => {
      const t = e.target as globalThis.Node | null;
      if (t && (menu.contains(t) || btn.contains(t))) return;
      this.closeMoreMenu();
    };
    const onResize = () => this.closeMoreMenu();

    for (const p of list) {
      const spec = this.specs.get(p)!;
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.tabIndex = -1;
      item.textContent = spec.title;
      item.addEventListener("click", () => {
        this.closeMoreMenu();
        this.show(p);
        this.tabs.get(p)!.focus();
      });
      items.push(item);
      menu.append(item);
    }

    menu.addEventListener("keydown", (e) => {
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") {
        e.preventDefault();
        this.closeMoreMenu(true);
      } else if (e.key === "Tab") {
        this.closeMoreMenu();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        items[(i + 1) % items.length]!.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        items[(i - 1 + items.length) % items.length]!.focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0]!.focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1]!.focus();
      }
    });

    document.body.append(menu);
    const r = btn.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const left = Math.max(4, Math.min(r.right - mw, window.innerWidth - mw - 4));
    const top = r.bottom + mh + 4 <= window.innerHeight ? r.bottom + 2 : Math.max(4, r.top - mh - 2);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    btn.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onDoc, true);
    window.addEventListener("resize", onResize);
    this.moreMenu = { el: menu, btn, close };
    (last ? items[items.length - 1] : items[0])!.focus();
  }

  // ------------------------------------------------------------------ divisores

  private splitter(
    n: Split,
    path: number[],
    i: number,
    j: number,
    kids: HTMLElement[],
  ): HTMLElement {
    const sep = document.createElement("div");
    sep.className = "dock-splitter";
    sep.tabIndex = 0;
    sep.setAttribute("role", "separator");
    sep.setAttribute(
      "aria-orientation",
      n.dir === "row" ? "vertical" : "horizontal",
    );
    sep.setAttribute("aria-label", "Cambiar el tamaño de los paneles");
    sep.setAttribute("aria-valuemin", "0");
    sep.setAttribute("aria-valuemax", "100");
    const sizesNow = () => {
      const split = this.at(path) as Split;
      return split.sizes;
    };
    const apply = (root: Node) => {
      this.root = root;
      const sizes = sizesNow();
      setFlex(kids, sizes);
      sep.setAttribute(
        "aria-valuenow",
        String(Math.round((100 * sizes[i]!) / (sizes[i]! + sizes[j]!))),
      );
    };
    apply(this.root);
    sep.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      sep.setPointerCapture(e.pointerId);
      const start = this.root;
      const parent = sep.parentElement!.getBoundingClientRect();
      const length = n.dir === "row" ? parent.width : parent.height;
      const shownTotal = kids.reduce(
        (a, k, x) => a + (k.hidden ? 0 : (sizesNow()[x] ?? 0)),
        0,
      );
      const origin = n.dir === "row" ? e.clientX : e.clientY;
      document.body.classList.add("dock-resizing", `dock-resizing-${n.dir}`);
      const move = (ev: PointerEvent) => {
        const d =
          (((n.dir === "row" ? ev.clientX : ev.clientY) - origin) /
            Math.max(1, length)) *
          shownTotal;
        apply(resize(start, path, i, j, d));
        this.changed();
      };
      const end = () => {
        sep.removeEventListener("pointermove", move);
        sep.removeEventListener("pointerup", end);
        sep.removeEventListener("pointercancel", end);
        document.body.classList.remove(
          "dock-resizing",
          `dock-resizing-${n.dir}`,
        );
        this.save();
      };
      sep.addEventListener("pointermove", move);
      sep.addEventListener("pointerup", end);
      sep.addEventListener("pointercancel", end);
    });
    sep.addEventListener("keydown", (e) => {
      const less = n.dir === "row" ? "ArrowLeft" : "ArrowUp";
      const more = n.dir === "row" ? "ArrowRight" : "ArrowDown";
      if (e.key !== less && e.key !== more) return;
      e.preventDefault();
      apply(
        resize(this.root, path, i, j, e.key === more ? KEY_STEP : -KEY_STEP),
      );
      this.save();
      this.changed();
    });
    return sep;
  }

  private at(path: number[]): Node {
    let x: Node = this.root;
    for (const k of path) if (x.kind === "split") x = x.children[k]!;
    return x;
  }

  // ------------------------------------------------------------------ pestañas

  private wireTab(id: PanelId, tab: HTMLButtonElement) {
    let dragged = false;
    tab.addEventListener("click", () => {
      if (dragged) {
        dragged = false;
        return;
      }
      this.show(id);
    });
    tab.addEventListener("keydown", (e) => this.tabKey(id, e));
    tab.addEventListener("dblclick", () => this.toggleMaximize(id));
    tab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let target: Target | null = null;
      let ghost: HTMLElement | null = null;
      let drop: HTMLElement | null = null;
      const move = (ev: PointerEvent) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_PX) return;
          tab.setPointerCapture(ev.pointerId);
          dragged = true;
          document.body.classList.add("dock-dragging");
          ghost = document.createElement("div");
          ghost.className = "dock-ghost";
          ghost.textContent = tab.textContent;
          drop = document.createElement("div");
          drop.className = "dock-drop";
          drop.hidden = true;
          document.body.append(ghost, drop);
        }
        ghost.style.left = `${ev.clientX + 10}px`;
        ghost.style.top = `${ev.clientY + 8}px`;
        target = this.targetAt(ev.clientX, ev.clientY);
        drop!.hidden = !target;
        if (target) {
          const r = target.rect;
          Object.assign(drop!.style, {
            left: `${r.left}px`,
            top: `${r.top}px`,
            width: `${r.width}px`,
            height: `${r.height}px`,
          });
        }
      };
      const finish = (apply: boolean) => {
        tab.removeEventListener("pointermove", move);
        tab.removeEventListener("pointerup", up);
        tab.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", esc, true);
        ghost?.remove();
        drop?.remove();
        document.body.classList.remove("dock-dragging");
        if (!apply || !ghost || !target) return;
        const snap = this.snapshot();
        const t: Target = target;
        const next =
          t.kind === "edge"
            ? movePanelToEdge(this.root, id, t.side)
            : movePanel(this.root, id, t.panel, t.zone);
        if (next === this.root) return;
        this.root = next;
        this.save();
        this.render();
        tab.focus({ preventScroll: true });
        this.offerUndo(`Se movió ${this.specs.get(id)!.title}`, snap);
      };
      const up = () => finish(true);
      const cancel = () => finish(false);
      const esc = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      };
      tab.addEventListener("pointermove", move);
      tab.addEventListener("pointerup", up);
      tab.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", esc, true);
    });
  }

  /** Dónde caería un panel soltado en (x, y). */
  private targetAt(x: number, y: number): Target | null {
    const box = this.container.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom)
      return null;
    const edge: Side | null =
      x - box.left < EDGE_PX
        ? "left"
        : box.right - x < EDGE_PX
          ? "right"
          : y - box.top < EDGE_PX
            ? "top"
            : box.bottom - y < EDGE_PX
              ? "bottom"
              : null;
    if (edge) {
      const w = box.width * 0.3;
      const h = box.height * 0.3;
      const r =
        edge === "left"
          ? new DOMRect(box.left, box.top, w, box.height)
          : edge === "right"
            ? new DOMRect(box.right - w, box.top, w, box.height)
            : edge === "top"
              ? new DOMRect(box.left, box.top, box.width, h)
              : new DOMRect(box.left, box.bottom - h, box.width, h);
      return { kind: "edge", side: edge, rect: r };
    }
    const hit = document.elementFromPoint(x, y);
    const gEl = hit?.closest(".dock-group");
    if (!gEl || !this.container.contains(gEl)) return null;
    const k = [...this.groupEls].find(([, el]) => el === gEl)?.[0];
    if (k === undefined) return null;
    const r = gEl.getBoundingClientRect();
    const panel = k.split("\0")[0]!;
    if (hit!.closest(".dock-tabs"))
      return { kind: "group", panel, zone: "center", rect: r };
    const rx = (x - r.left) / r.width;
    const ry = (y - r.top) / r.height;
    const d = Math.min(rx, 1 - rx, ry, 1 - ry);
    if (d > 0.25) return { kind: "group", panel, zone: "center", rect: r };
    const zone: Side =
      d === rx ? "left" : d === 1 - rx ? "right" : d === ry ? "top" : "bottom";
    const half =
      zone === "left"
        ? new DOMRect(r.left, r.top, r.width / 2, r.height)
        : zone === "right"
          ? new DOMRect(r.left + r.width / 2, r.top, r.width / 2, r.height)
          : zone === "top"
            ? new DOMRect(r.left, r.top, r.width, r.height / 2)
            : new DOMRect(r.left, r.top + r.height / 2, r.width, r.height / 2);
    return { kind: "group", panel, zone, rect: half };
  }

  private tabKey(id: PanelId, e: KeyboardEvent) {
    const sides: Record<string, Side> = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "top",
      ArrowDown: "bottom",
    };
    const side = sides[e.key];
    if (side && e.altKey && e.shiftKey) {
      e.preventDefault();
      const next = moveToward(this.root, id, side, (g) => this.groupShown(g));
      if (next === this.root) return;
      const snap = this.snapshot();
      this.root = activate(next, id);
      this.save();
      this.render();
      this.tabs.get(id)!.focus();
      this.offerUndo(`Se movió ${this.specs.get(id)!.title}`, snap);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Delete") {
      e.preventDefault();
      this.close(id);
      return;
    }
    // M109: Escape en una pestaña vuelve de un maximizado.
    if (e.key === "Escape" && this.max !== null) {
      e.preventDefault();
      this.restore();
      return;
    }
    const g = groupOf(this.root, id)!;
    const list = g.panels.filter((p) => this.usable(p));
    const i = list.indexOf(id);
    const to =
      e.key === "ArrowRight"
        ? list[(i + 1) % list.length]
        : e.key === "ArrowLeft"
          ? list[(i - 1 + list.length) % list.length]
          : e.key === "Home"
            ? list[0]
            : e.key === "End"
              ? list[list.length - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    this.show(to);
    this.tabs.get(to)!.focus();
  }
}
