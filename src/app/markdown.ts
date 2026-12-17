/**
 * Visor de consignas en Markdown.
 *
 * La consigna puede venir de un enlace, así que no es confiable: el texto
 * nunca se interpreta como HTML. `parseMarkdown` arma un árbol (puro, se
 * prueba en Node) y `renderMarkdown` lo convierte en nodos del DOM con
 * `textContent`; un HTML escrito en la consigna se ve como texto.
 *
 * Subconjunto: títulos `#`, párrafos, `**negrita**`, `*cursiva*`,
 * `~~tachado~~`, `código`, bloques con ``` (los de Python se colorean; los
 * ` ```entrada ` llevan el botón «Usar como entrada precargada», M94),
 * listas con viñetas y numeradas (anidadas por sangría), citas `>`, línea
 * horizontal, tablas estilo GitHub y enlaces. Un enlace solo se activa con
 * http, https o mailto.
 *
 * Además (docs/banco-ejercicios.md §4.3):
 * - Front matter de líneas `clave: valor` entre `---` (`splitFrontMatter`).
 * - `<details>`/`<summary>`, la única etiqueta HTML que se acepta, en líneas
 *   propias. Los `<details>` cuyo resumen es «Pista N» son pistas progresivas.
 * - Imágenes `https` o del mismo origen, resueltas contra la dirección de la
 *   consigna y cargadas con `crossorigin` (la página está aislada con COEP).
 *   Las demás se muestran como su texto alternativo.
 */
import { tokenizeLine } from '../blocks/pytokens.js';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'em' | 'strong' | 'del'; children: Inline[] }
  | { t: 'link'; href: string | null; children: Inline[] }
  | { t: 'img'; alt: string; src: string }
  | { t: 'br' };

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { t: 'h'; level: number; children: Inline[] }
  | { t: 'p'; children: Inline[] }
  | { t: 'code'; lang: string; text: string }
  | { t: 'hr' }
  | { t: 'quote'; children: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'details'; open: boolean; summary: Inline[]; children: Block[] };

// ---------------------------------------------------------------- front matter

const FRONT_KEY = /^([A-Za-z_][\w-]*):[ \t]*(.*?)[ \t]*$/;

/**
 * Separa el front matter (`---` en la primera línea, `clave: valor` por línea,
 * `---` al final). No es YAML: las comillas que envuelven el valor se sacan y
 * un `#` precedido de espacio empieza un comentario. Sin un cierre, no hay
 * front matter.
 */
export function splitFrontMatter(src: string): { meta: Record<string, string>; body: string } {
  const text = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  if (lines[0]?.trim() !== '---') return { meta: {}, body: src };
  const end = lines.findIndex((l, k) => k > 0 && /^(---|\.\.\.)\s*$/.test(l));
  if (end < 0) return { meta: {}, body: src };
  const meta: Record<string, string> = {};
  for (const l of lines.slice(1, end)) {
    // `#` sin espacio antes queda en el valor (las URL pueden tener #).
    const m = FRONT_KEY.exec(l.replace(/\s#.*$/, ''));
    if (!m) continue;
    let v = m[2]!;
    if (/^(["']).*\1$/.test(v) && v.length >= 2) v = v.slice(1, -1);
    meta[m[1]!.toLowerCase()] = v;
  }
  return { meta, body: lines.slice(end + 1).join('\n') };
}

// ---------------------------------------------------------------- bloques

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?: +|$)/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function isTableRow(line: string): boolean {
  return line.includes('|');
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

const DETAILS_OPEN = /^ {0,3}<details(\s+open)?\s*>\s*$/i;
const DETAILS_CLOSE = /^ {0,3}<\/details\s*>\s*$/i;
const SUMMARY = /^ {0,3}<summary>(.*?)<\/summary>\s*$/i;

/** ¿La línea empieza un bloque que corta un párrafo? */
function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || ITEM.test(line) || DETAILS_OPEN.test(line) || DETAILS_CLOSE.test(line);
}

/** `<details>` desde la línea `i` hasta su `</details>` (pueden anidarse); devuelve la línea siguiente. */
function parseDetails(lines: string[], i: number, open: boolean, out: Block[]): number {
  i++;
  while (i < lines.length && lines[i]!.trim() === '') i++;
  const s = i < lines.length ? SUMMARY.exec(lines[i]!) : null;
  const summary = s ? parseInline(s[1]!) : [{ t: 'text' as const, v: 'Detalles' }];
  if (s) i++;
  const inner: string[] = [];
  let depth = 0;
  let inFence: string | null = null;
  for (; i < lines.length; i++) {
    const l = lines[i]!;
    const f = FENCE.exec(l);
    if (inFence) {
      if (new RegExp(`^ {0,3}${inFence[0]}{${inFence.length},}\\s*$`).test(l)) inFence = null;
    } else if (f) inFence = f[1]!;
    else if (DETAILS_OPEN.test(l)) depth++;
    else if (DETAILS_CLOSE.test(l)) {
      if (depth === 0) break;
      depth--;
    }
    inner.push(l);
  }
  out.push({ t: 'details', open, summary, children: parseBlocks(inner) });
  return i + 1;
}

export function parseMarkdown(src: string): Block[] {
  return parseBlocks(src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}

function parseBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      i++;
      continue;
    }
    const det = DETAILS_OPEN.exec(line);
    if (det) {
      i = parseDetails(lines, i, det[1] !== undefined, out);
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`).test(lines[i]!)) body.push(lines[i++]!);
      i++; // la valla de cierre (o el final)
      out.push({ t: 'code', lang: fence[2]!.toLowerCase(), text: body.join('\n') });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      out.push({ t: 'h', level: h[1]!.length, children: parseInline(h[2] ?? '') });
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && lines[i]!.trim() !== '' && (QUOTE.test(lines[i]!) || inner.length > 0)) {
        inner.push(lines[i]!.replace(QUOTE, ''));
        i++;
      }
      out.push({ t: 'quote', children: parseBlocks(inner) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      i = parseList(lines, i, out);
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!) && lines[i + 1]!.includes('-')) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]!).map((c): Align => {
        const l = c.startsWith(':');
        const r = c.endsWith(':');
        return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
      });
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i]!.trim() !== '' && isTableRow(lines[i]!)) {
        const cells = splitRow(lines[i++]!);
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')));
      }
      out.push({ t: 'table', align: head.map((_, k) => align[k] ?? null), head: head.map((c) => parseInline(c)), rows });
      continue;
    }
    // Párrafo: hasta una línea en blanco o un bloque nuevo.
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== '' && (para.length === 0 || !startsBlock(lines[i]!))) para.push(lines[i++]!);
    out.push({ t: 'p', children: parseParagraph(para) });
  }
  return out;
}

/** Lista desde la línea `i`; devuelve la primera línea después de ella. */
function parseList(lines: string[], i: number, out: Block[]): number {
  const first = ITEM.exec(lines[i]!)!;
  const indent = first[1]!.length;
  const ordered = /\d/.test(first[2]!);
  const items: Block[][] = [];
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]!);
    if (!m || m[1]!.length !== indent || /\d/.test(m[2]!) !== ordered) break;
    // El contenido del ítem: su primera línea y las que siguen con más sangría.
    const content = m[0].length;
    const body = [lines[i]!.slice(content)];
    i++;
    while (i < lines.length) {
      const l = lines[i]!;
      if (l.trim() === '') {
        // Una línea en blanco sigue dentro del ítem si lo que viene está sangrado.
        const next = lines[i + 1];
        if (next !== undefined && next.trim() !== '' && next.length - next.trimStart().length > indent) {
          body.push('');
          i++;
          continue;
        }
        break;
      }
      const lead = l.length - l.trimStart().length;
      if (lead <= indent && (ITEM.test(l) || startsBlock(l))) break;
      body.push(lead > indent ? l.slice(Math.min(lead, content)) : l.trimStart());
      i++;
    }
    items.push(parseBlocks(body));
    // Una línea en blanco entre ítems no corta la lista.
    if (i < lines.length && lines[i]!.trim() === '') {
      const next = lines[i + 1];
      const nm = next !== undefined ? ITEM.exec(next) : null;
      if (nm && nm[1]!.length === indent && /\d/.test(nm[2]!) === ordered) i++;
    }
  }
  out.push({ t: 'list', ordered, start: ordered ? parseInt(first[2]!, 10) : 1, items });
  return i;
}

/** Líneas de un párrafo: dos espacios o `\` al final es un salto de línea. */
function parseParagraph(lines: string[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((raw, k) => {
    const last = k === lines.length - 1;
    const hard = !last && (/ {2,}$/.test(raw) || /\\$/.test(raw));
    const line = raw.trim().replace(/\\$/, '');
    out.push(...parseInline(line));
    if (!last) out.push(hard ? { t: 'br' } : { t: 'text', v: ' ' });
  });
  return merge(out);
}

// ---------------------------------------------------------------- en línea

const ESCAPABLE = '\\`*_{}[]()#+-.!|~<>"\'';
const LINK = /^!?\[((?:[^[\]\\]|\\.)*)\]\(\s*(<[^>]*>|[^\s)]*)(?:\s+"([^"]*)")?\s*\)/;
const AUTOLINK = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/;

/** Solo http, https y mailto: nada de `javascript:` ni `data:`. */
export function safeHref(url: string): string | null {
  const u = url.trim();
  // biome-ignore lint/suspicious/noControlCharactersInRegex: un enlace con caracteres de control se rechaza.
  return /^(https?:\/\/|mailto:)/i.test(u) && !/[\u0000-\u001f\s]/.test(u) ? u : null;
}

function merge(xs: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const x of xs) {
    const last = out[out.length - 1];
    if (x.t === 'text' && last?.t === 'text') last.v += x.v;
    else if (x.t !== 'text' || x.v !== '') out.push(x);
  }
  return out;
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    const rest = s.slice(i);
    if (c === '\\' && i + 1 < s.length && ESCAPABLE.includes(s[i + 1]!)) {
      text += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      const run = /^`+/.exec(rest)![0];
      const end = s.indexOf(run, i + run.length);
      if (end >= 0) {
        flush();
        let v = s.slice(i + run.length, end);
        if (v.startsWith(' ') && v.endsWith(' ') && v.trim() !== '') v = v.slice(1, -1);
        out.push({ t: 'code', v });
        i = end + run.length;
        continue;
      }
      text += run;
      i += run.length;
      continue;
    }
    if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      const m = LINK.exec(rest);
      if (m) {
        flush();
        const label = m[1]!;
        if (c === '!') out.push({ t: 'img', alt: label.replace(/\\(.)/g, '$1'), src: m[2]!.replace(/^<|>$/g, '') });
        else out.push({ t: 'link', href: safeHref(m[2]!.replace(/^<|>$/g, '')), children: parseInline(label) });
        i += m[0].length;
        continue;
      }
    }
    if (c === '<') {
      const m = AUTOLINK.exec(rest);
      if (m) {
        flush();
        out.push({ t: 'link', href: safeHref(m[1]!), children: [{ t: 'text', v: m[1]! }] });
        i += m[0].length;
        continue;
      }
    }
    if (c === '*' || c === '_' || c === '~') {
      const em = emphasis(s, i);
      if (em) {
        flush();
        out.push(em.node);
        i = em.end;
        continue;
      }
    }
    text += c;
    i++;
  }
  flush();
  return merge(out);
}

/** `**x**`, `__x__`, `*x*`, `_x_` o `~~x~~` desde `i`, si cierra. */
function emphasis(s: string, i: number): { node: Inline; end: number } | null {
  const c = s[i]!;
  const double = s[i + 1] === c;
  if (c === '~' && !double) return null;
  const delim = double ? c + c : c;
  const from = i + delim.length;
  // No abre si lo que sigue es un espacio; `_` no abre dentro de una palabra.
  if (from >= s.length || /\s/.test(s[from]!)) return null;
  if (c === '_' && i > 0 && /[\p{L}\p{N}]/u.test(s[i - 1]!)) return null;
  for (let j = from + 1; j <= s.length - delim.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s[j] === '`') {
      // Un código adentro no se mira.
      const run = /^`+/.exec(s.slice(j))![0];
      const end = s.indexOf(run, j + run.length);
      if (end >= 0) j = end + run.length - 1;
      continue;
    }
    if (s.startsWith(delim, j) && !/\s/.test(s[j - 1]!)) {
      // Para `*x*`, no cerrar con la mitad de un `**`.
      if (!double && s[j + 1] === c) {
        j++;
        continue;
      }
      if (c === '_' && j + delim.length < s.length && /[\p{L}\p{N}]/u.test(s[j + delim.length]!)) continue;
      const t = c === '~' ? 'del' : double ? 'strong' : 'em';
      return { node: { t, children: parseInline(s.slice(from, j)) }, end: j + delim.length };
    }
  }
  return null;
}

// ---------------------------------------------------------------- DOM

/**
 * Dirección de una imagen de la consigna, resuelta contra `base` (la dirección
 * de la consigna, o la página): solo `https`, el mismo origen que `page` o
 * `localhost`. null si no se puede cargar.
 */
export function imageSrc(src: string, base: string, page: string): string | null {
  let u: URL;
  try {
    u = new URL(src.trim(), new URL(base, page));
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  const same = u.origin === new URL(page).origin;
  const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  return same || local || u.protocol === 'https:' ? u.href : null;
}

/** Número de pista de un `<details>` cuyo resumen es «Pista N»; null si no es una pista. */
export function pistaNumber(summary: Inline[]): number | null {
  const text = summary.map((x) => (x.t === 'text' || x.t === 'code' ? x.v : '')).join('');
  const m = /^\s*Pista\s+(\d+)\b/i.exec(text);
  return m ? Number(m[1]) : null;
}

export interface RenderOptions {
  /** Dirección contra la que se resuelven las imágenes (la de la consigna). */
  base?: string;
  /**
   * M94: un bloque ` ```entrada ` (la entrada de un ejemplo) lleva el botón
   * «Usar como entrada precargada», que llama a esto con su texto.
   */
  onEntrada?: (texto: string) => void;
}

/** Convierte la consigna en nodos del DOM (nunca con innerHTML). */
export function renderMarkdown(src: string, doc: Document = document, opts: RenderOptions = {}): DocumentFragment {
  const frag = doc.createDocumentFragment();
  const ctx: Ctx = { doc, page: doc.location?.href ?? 'about:blank', base: opts.base ?? doc.location?.href ?? 'about:blank' };
  if (opts.onEntrada) ctx.onEntrada = opts.onEntrada;
  for (const b of parseMarkdown(src)) frag.append(block(b, ctx));
  return frag;
}

interface Ctx {
  doc: Document;
  page: string;
  base: string;
  onEntrada?: (texto: string) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  e.append(...children);
  return e;
}

function inlines(xs: Inline[], ctx: Ctx): Node[] {
  const doc = ctx.doc;
  return xs.map((x): Node => {
    switch (x.t) {
      case 'text':
        return doc.createTextNode(x.v);
      case 'code':
        return el(doc, 'code', [x.v]);
      case 'em':
        return el(doc, 'em', inlines(x.children, ctx));
      case 'strong':
        return el(doc, 'strong', inlines(x.children, ctx));
      case 'del':
        return el(doc, 'del', inlines(x.children, ctx));
      case 'br':
        return doc.createElement('br');
      case 'img': {
        const src = imageSrc(x.src, ctx.base, ctx.page);
        if (!src) return el(doc, 'span', [`[imagen: ${x.alt}]`]);
        const img = doc.createElement('img');
        // Bajo COEP, una imagen de otro origen necesita CORS.
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
        img.loading = 'lazy';
        img.alt = x.alt;
        img.src = src;
        return img;
      }
      case 'link': {
        if (!x.href) return el(doc, 'span', inlines(x.children, ctx));
        const a = el(doc, 'a', inlines(x.children, ctx));
        a.href = x.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
      }
    }
  });
}

function block(b: Block, ctx: Ctx): Node {
  const doc = ctx.doc;
  switch (b.t) {
    case 'h':
      // h1 de la consigna → h2: la consigna es una sección de la página.
      return el(doc, `h${Math.min(6, b.level + 1)}` as 'h2', inlines(b.children, ctx));
    case 'p':
      return el(doc, 'p', inlines(b.children, ctx));
    case 'hr':
      return doc.createElement('hr');
    case 'quote':
      return el(doc, 'blockquote', b.children.map((c) => block(c, ctx)));
    case 'list': {
      const l = el(doc, b.ordered ? 'ol' : 'ul', b.items.map((it) => el(doc, 'li', it.map((c) => block(c, ctx)))));
      if (b.ordered && b.start !== 1) (l as HTMLOListElement).start = b.start;
      return l;
    }
    case 'code': {
      const code = el(doc, 'code');
      if (b.lang === 'python' || b.lang === 'py' || b.lang === 'python3') {
        let open: string | null = null;
        b.text.split('\n').forEach((line, k) => {
          if (k > 0) code.append('\n');
          const r = tokenizeLine(line, open);
          open = r.open;
          for (const [kind, v] of r.tokens) {
            if (kind === 'txt') code.append(v);
            else {
              const span = el(doc, 'span', [v]);
              span.className = `hz-${kind}`;
              code.append(span);
            }
          }
        });
      } else code.textContent = b.text;
      const pre = el(doc, 'pre', [code]);
      if (b.lang !== 'entrada') return pre;
      // M94: la entrada de un ejemplo, con el botón que la precarga.
      pre.className = 'md-entrada';
      const fig = el(doc, 'figure', [el(doc, 'figcaption', ['Entrada del ejemplo']), pre]);
      fig.className = 'md-entrada-fig';
      const usar = ctx.onEntrada;
      if (usar) {
        const btn = el(doc, 'button', ['Usar como entrada precargada']);
        btn.type = 'button';
        btn.className = 'md-entrada-usar';
        btn.title = 'Que los input() lean estas líneas al ejecutar';
        btn.addEventListener('click', () => usar(b.text));
        fig.append(btn);
      }
      return fig;
    }
    case 'table': {
      const cell = (tag: 'th' | 'td', xs: Inline[], k: number) => {
        const c = el(doc, tag, inlines(xs, ctx));
        const a = b.align[k];
        if (a) c.style.textAlign = a;
        return c;
      };
      const head = el(doc, 'thead', [el(doc, 'tr', b.head.map((h, k) => cell('th', h, k)))]);
      const body = el(doc, 'tbody', b.rows.map((r) => el(doc, 'tr', r.map((c, k) => cell('td', c, k)))));
      return el(doc, 'table', [head, body]);
    }
    case 'details': {
      const d = el(doc, 'details', [el(doc, 'summary', inlines(b.summary, ctx)), ...b.children.map((c) => block(c, ctx))]);
      d.open = b.open;
      const n = pistaNumber(b.summary);
      if (n !== null) {
        d.classList.add('pista');
        d.dataset.pista = String(n);
      }
      return d;
    }
  }
}
