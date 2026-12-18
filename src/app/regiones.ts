/**
 * Navegación por regiones con F6 / Shift+F6 (M114).
 * Recorre las regiones visibles de la página (menús, barra de herramientas,
 * barra de actividad, explorador, cada grupo de paneles y barra de estado)
 * recordando dónde estaba el foco en cada una.
 */

const lastFocus = new WeakMap<HTMLElement, HTMLElement>();

function isVisible(el: HTMLElement | null): el is HTMLElement {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function isFocusable(el: HTMLElement): boolean {
  if (!isVisible(el)) return false;
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return el.tabIndex >= 0 || el.isContentEditable;
}

function visibleRegions(): HTMLElement[] {
  const candidates: (HTMLElement | null)[] = [
    document.getElementById('menubar'),
    document.querySelector<HTMLElement>('.toolbar'),
    document.getElementById('activity-bar'),
    document.getElementById('explorer'),
    ...document.querySelectorAll<HTMLElement>('#dock .dock-group'),
    document.querySelector<HTMLElement>('footer'),
  ];
  return candidates.filter((el): el is HTMLElement => isVisible(el) && defaultTarget(el) !== null);
}

function defaultTarget(region: HTMLElement): HTMLElement | null {
  if (region.classList.contains('dock-group')) {
    return region.querySelector<HTMLElement>(':scope > .dock-head > .dock-tabs > .dock-tab[aria-selected="true"]');
  }
  if (region.id === 'menubar') {
    return region.querySelector<HTMLElement>('[tabindex="0"], [role="menuitem"]');
  }
  if (region.id === 'activity-bar') {
    return region.querySelector<HTMLElement>('.ab-btn[tabindex="0"]') ?? region.querySelector<HTMLElement>('.ab-btn:not([hidden])');
  }
  if (region.id === 'explorer') {
    return (
      region.querySelector<HTMLElement>('.efile[aria-current="true"]') ??
      region.querySelector<HTMLElement>('.efile') ??
      region.querySelector<HTMLElement>('button:not(:disabled)')
    );
  }
  for (const el of region.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')) {
    if (isFocusable(el)) return el;
  }
  return null;
}

function regionOf(el: Element | null, regions: readonly HTMLElement[]): number {
  if (!el) return -1;
  return regions.findIndex((r) => r.contains(el));
}

function focusRegion(region: HTMLElement) {
  const saved = lastFocus.get(region);
  const target = saved && region.contains(saved) && isFocusable(saved) ? saved : defaultTarget(region);
  target?.focus();
}

export function initRegiones() {
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    const regions = visibleRegions();
    const idx = regionOf(t, regions);
    if (idx >= 0) lastFocus.set(regions[idx]!, t);
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (document.querySelector('dialog[open]')) return;
      const regions = visibleRegions();
      if (!regions.length) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = regionOf(document.activeElement, regions);
      const step = e.shiftKey ? -1 : 1;
      const next = cur < 0 ? (e.shiftKey ? regions.length - 1 : 0) : (cur + step + regions.length) % regions.length;
      focusRegion(regions[next]!);
    },
    { capture: true },
  );
}
