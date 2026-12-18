/**
 * Notas personales, pasajes resaltados (M193), marcadores (M194) y exportación
 * a Markdown (M198) del panel Apunte. Las operaciones de datos son puras para
 * probarse en Node (`test/apunte-study.test.ts`).
 */

export interface ApunteNota {
  id: string;
  slug: string;
  titulo: string;
  seccion: string;
  pasaje: string;
  nota: string;
  fecha: number;
}

export interface ApunteMarcador {
  id: string;
  slug: string;
  titulo: string;
  ancla: string;
  seccion: string;
  fecha: number;
}

export function isApunteNota(v: unknown): v is ApunteNota {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.slug === 'string' &&
    typeof o.titulo === 'string' &&
    typeof o.seccion === 'string' &&
    typeof o.pasaje === 'string' &&
    typeof o.nota === 'string' &&
    typeof o.fecha === 'number'
  );
}

export function isApunteMarcador(v: unknown): v is ApunteMarcador {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.slug === 'string' &&
    typeof o.titulo === 'string' &&
    typeof o.ancla === 'string' &&
    typeof o.seccion === 'string' &&
    typeof o.fecha === 'number'
  );
}

export function addNota(list: readonly ApunteNota[], n: ApunteNota): ApunteNota[] {
  return [...list, n];
}

export function removeNota(list: readonly ApunteNota[], id: string): ApunteNota[] {
  return list.filter((x) => x.id !== id);
}

export function toggleMarcador(
  list: readonly ApunteMarcador[],
  m: Omit<ApunteMarcador, 'id' | 'fecha'>,
  now = Date.now(),
): { list: ApunteMarcador[]; added: boolean } {
  const existing = list.find((x) => x.slug === m.slug && x.ancla === m.ancla);
  if (existing) return { list: list.filter((x) => x.id !== existing.id), added: false };
  const id = `${m.slug}#${m.ancla}`;
  return { list: [...list, { ...m, id, fecha: now }], added: true };
}

export function removeMarcador(list: readonly ApunteMarcador[], id: string): ApunteMarcador[] {
  return list.filter((x) => x.id !== id);
}

/**
 * Envuelve en `<mark class="apunte-hl">` la primera aparición de cada pasaje
 * resaltado dentro de `root`, evitando código, botones y marcas previas.
 */
export function applyHighlights(root: HTMLElement, notas: readonly ApunteNota[], doc: Document = document): void {
  // Limpiar marcas previas si se re-aplica sobre el mismo DOM.
  for (const prev of [...root.querySelectorAll('mark.apunte-hl')]) {
    const parent = prev.parentNode;
    if (!parent) continue;
    parent.replaceChild(doc.createTextNode(prev.textContent ?? ''), prev);
    parent.normalize();
  }
  const withPassage = notas.filter((n) => n.pasaje.trim().length > 0);
  if (!withPassage.length) return;

  for (const n of withPassage) {
    const needle = n.pasaje.trim();
    const wrapSegment = (textNode: Text, start: number, end: number) => {
      const val = textNode.nodeValue ?? '';
      const before = val.slice(0, start);
      const match = val.slice(start, end);
      const after = val.slice(end);
      const mark = doc.createElement('mark');
      mark.className = 'apunte-hl';
      mark.dataset.notaId = n.id;
      mark.textContent = match;
      if (n.nota.trim()) mark.title = n.nota.trim();
      const frag = doc.createDocumentFragment();
      if (before) frag.append(doc.createTextNode(before));
      frag.append(mark);
      if (after) frag.append(doc.createTextNode(after));
      textNode.parentNode?.replaceChild(frag, textNode);
    };

    // Buscar primero en un bloque textual (`p`, `li`, `dd`, `blockquote`) permitiendo nodos inline (p. ej. glosario).
    const blocks = [...root.querySelectorAll<HTMLElement>('p, li, dd, blockquote')].filter(
      (b) => !b.closest('pre, code, button, .apunte-code-actions'),
    );
    let highlighted = false;
    for (const block of blocks) {
      const full = block.textContent ?? '';
      const idx = full.indexOf(needle);
      if (idx < 0) continue;
      const targetStart = idx;
      const targetEnd = idx + needle.length;
      const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const segments: { node: Text; start: number; end: number }[] = [];
      let offset = 0;
      let cur = walker.nextNode() as Text | null;
      while (cur) {
        const len = cur.nodeValue?.length ?? 0;
        const nodeStart = offset;
        const nodeEnd = offset + len;
        offset = nodeEnd;
        const p = cur.parentElement;
        if (len > 0 && p && !p.closest('pre, code, button, mark.apunte-hl')) {
          const s = Math.max(targetStart, nodeStart);
          const e = Math.min(targetEnd, nodeEnd);
          if (s < e) segments.push({ node: cur, start: s - nodeStart, end: e - nodeStart });
        }
        cur = walker.nextNode() as Text | null;
      }
      if (segments.length) {
        for (const seg of segments) wrapSegment(seg.node, seg.start, seg.end);
        highlighted = true;
        break;
      }
    }
    if (highlighted) continue;

    // Respaldo: cualquier nodo de texto fuera de código/botones.
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p || p.closest('pre, code, button, mark.apunte-hl, .apunte-code-actions')) return NodeFilter.FILTER_REJECT;
        return (node.nodeValue ?? '').includes(needle) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    const textNode = walker.nextNode() as Text | null;
    if (!textNode?.nodeValue) continue;
    const idx = textNode.nodeValue.indexOf(needle);
    if (idx < 0) continue;
    wrapSegment(textNode, idx, idx + needle.length);
  }
}

/** Exporta notas y pasajes resaltados del Apunte como Markdown ordenado por capítulo (M198). */
export function exportApunteNotasMarkdown(notas: readonly ApunteNota[], chapterOrder: readonly string[] = []): string {
  const lines: string[] = ['# Notas y resaltados del Apunte', ''];
  if (!notas.length) {
    lines.push('Todavía no guardaste notas ni pasajes resaltados.', '');
    return lines.join('\n');
  }
  const bySlug = new Map<string, { titulo: string; items: ApunteNota[] }>();
  for (const n of notas) {
    const g = bySlug.get(n.slug) ?? { titulo: n.titulo || n.slug, items: [] };
    g.items.push(n);
    bySlug.set(n.slug, g);
  }
  const orderIndex = (slug: string) => {
    const i = chapterOrder.indexOf(slug);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const groups = [...bySlug.entries()].sort(([a], [b]) => orderIndex(a) - orderIndex(b) || a.localeCompare(b));
  for (const [, g] of groups) {
    lines.push(`## ${g.titulo}`, '');
    const items = [...g.items].sort((a, b) => a.fecha - b.fecha);
    for (const item of items) {
      if (item.seccion) lines.push(`### ${item.seccion}`, '');
      if (item.pasaje.trim()) {
        for (const l of item.pasaje.trim().split('\n')) lines.push(`> ${l}`);
        lines.push('');
      }
      if (item.nota.trim()) {
        lines.push(item.nota.trim(), '');
      }
    }
  }
  return lines.join('\n');
}
