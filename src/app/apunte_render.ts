/**
 * Renderizador del contrato `apunte-v1` (SPEC §5.1).
 *
 * Construye exclusivamente nodos del DOM (nunca `innerHTML`) y muestra todas
 * las figuras SVG como `<img>`, siguiendo la misma disciplina que `markdown.ts`.
 */
import { tokenizeLine } from '../blocks/pytokens.js';
import type {
  ApunteBancoRef,
  ApunteBloque,
  ApunteIndice,
  ApunteInline,
  ApuntePagina,
} from './apunte_types.js';

export type ApunteExerciseState = 'nuevo' | 'empezado';

export interface ApunteCallbacks {
  onNavigate: (pagina: string, ancla: string) => void;
  onOpenBank: (ref: ApunteBancoRef) => void;
  onRunCode: (code: string, entrada: string[] | undefined, opts: { mode: 'run' | 'debug'; memory?: boolean; label?: string }) => void;
  onToEditor: (slug: string, id: string, code: string) => void;
  onViewBlocks: (code: string) => void;
  onSolveExercise: (slug: string, ejId: string, enunciado: string) => void;
  onCompareSolution: (slug: string, ejId: string, solCode: string) => void;
  getExerciseState: (slug: string, ejId: string) => ApunteExerciseState;
}

const AVISO_TITULOS: Record<string, string> = {
  note: 'Nota',
  tip: 'Consejo',
  important: 'Importante',
  warning: 'Atención',
  danger: 'Cuidado',
  caution: 'Precaución',
  error: 'Error',
  attention: 'Atención',
  seealso: 'Ver también',
};

function safeHref(href: string): string | null {
  if (!href) return null;
  for (let i = 0; i < href.length; i++) {
    if (href.charCodeAt(i) <= 0x20) return null;
  }
  if (/^(https?:|mailto:)/i.test(href)) return href;
  return null;
}

function appendPythonCode(pre: HTMLElement, valor: string, lang: string, doc: Document) {
  const code = doc.createElement('code');
  const isPy = lang === 'python' || lang === 'py' || lang === 'python3';
  if (!isPy) {
    code.textContent = valor;
    pre.append(code);
    return;
  }
  const lines = valor.split('\n');
  let open: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) code.append('\n');
    const res = tokenizeLine(lines[i]!, open);
    open = res.open;
    for (const [kind, text] of res.tokens) {
      if (kind === 'txt') {
        code.append(doc.createTextNode(text));
      } else {
        const span = doc.createElement('span');
        span.className = `py-${kind}`;
        span.textContent = text;
        code.append(span);
      }
    }
  }
  pre.append(code);
}

function renderInline(
  nodos: ApunteInline[],
  doc: Document,
  indice: ApunteIndice,
  cb: ApunteCallbacks,
): DocumentFragment {
  const frag = doc.createDocumentFragment();
  for (const n of nodos) {
    switch (n.tipo) {
      case 'texto':
        frag.append(doc.createTextNode(n.valor));
        break;
      case 'negrita': {
        const el = doc.createElement('strong');
        el.append(renderInline(n.hijos, doc, indice, cb));
        frag.append(el);
        break;
      }
      case 'cursiva': {
        const el = doc.createElement('em');
        el.append(renderInline(n.hijos, doc, indice, cb));
        frag.append(el);
        break;
      }
      case 'codigoInline': {
        const el = doc.createElement('code');
        el.textContent = n.valor;
        frag.append(el);
        break;
      }
      case 'mateInline': {
        const el = doc.createElement('code');
        el.className = 'apunte-math';
        el.textContent = n.valor;
        frag.append(el);
        break;
      }
      case 'salto':
        frag.append(doc.createElement('br'));
        break;
      case 'notaRef': {
        const sup = doc.createElement('sup');
        const a = doc.createElement('a');
        a.href = `#fn-${n.id}`;
        a.textContent = `[${n.id}]`;
        a.addEventListener('click', (e) => {
          e.preventDefault();
          const target = doc.getElementById(`apunte-fn-${n.id}`);
          target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        sup.append(a);
        frag.append(sup);
        break;
      }
      case 'enlace': {
        const safe = safeHref(n.href);
        if (!safe) {
          frag.append(renderInline(n.hijos, doc, indice, cb));
          break;
        }
        const a = doc.createElement('a');
        a.href = safe;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.append(renderInline(n.hijos, doc, indice, cb));
        if (n.banco) {
          const ref = n.banco;
          a.className = 'apunte-bank-link';
          a.title = ref.clase === 'ejercicio' ? 'Abrir ejercicio directo en Hijitus' : 'Abrir guía en Hijitus';
          a.addEventListener('click', (e) => {
            e.preventDefault();
            cb.onOpenBank(ref);
          });
        }
        frag.append(a);
        break;
      }
      case 'referencia': {
        const a = doc.createElement('a');
        a.href = `#apunte=${encodeURIComponent(n.pagina)}${n.ancla ? `&seccion=${encodeURIComponent(n.ancla)}` : ''}`;
        a.className = n.termino ? 'apunte-term' : 'apunte-ref';
        a.append(renderInline(n.hijos, doc, indice, cb));
        if (n.termino) {
          const entrada = indice.glosario[n.termino];
          if (entrada) {
            a.title = `${entrada.termino}: ${entrada.definicion}`;
            a.dataset.term = n.termino;
            a.dataset.def = entrada.definicion;
          }
        }
        a.addEventListener('click', (e) => {
          e.preventDefault();
          cb.onNavigate(n.pagina, n.ancla);
        });
        frag.append(a);
        break;
      }
    }
  }
  return frag;
}

function renderBloques(
  bloques: ApunteBloque[],
  doc: Document,
  slug: string,
  indice: ApunteIndice,
  baseUrl: string,
  cb: ApunteCallbacks,
): DocumentFragment {
  const frag = doc.createDocumentFragment();
  let tabCounter = 0;

  for (const b of bloques) {
    switch (b.tipo) {
      case 'encabezado': {
        const level = Math.min(6, Math.max(1, b.profundidad));
        const h = doc.createElement(`h${level}`);
        if (b.id) {
          h.dataset.ancla = b.id;
          h.tabIndex = -1;
        }
        h.append(renderInline(b.hijos, doc, indice, cb));
        frag.append(h);
        break;
      }
      case 'parrafo': {
        const p = doc.createElement('p');
        p.append(renderInline(b.hijos, doc, indice, cb));
        frag.append(p);
        break;
      }
      case 'codigo': {
        const wrap = doc.createElement('div');
        wrap.className = `apunte-code ${b.modo === 'ejecutable' ? 'apunte-code-run' : 'apunte-code-frag'}`;
        const pre = doc.createElement('pre');
        appendPythonCode(pre, b.valor, b.lang, doc);
        wrap.append(pre);

        if (b.modo === 'ejecutable') {
          const bar = doc.createElement('div');
          bar.className = 'apunte-code-actions';
          const codeId = b.id ?? 'ejemplo';
          const label = `${slug}/${codeId}.py`;

          const addBtn = (texto: string, titulo: string, fn: () => void) => {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'apunte-act-btn';
            btn.textContent = texto;
            btn.title = titulo;
            btn.addEventListener('click', fn);
            bar.append(btn);
          };

          addBtn('Ejecutar', 'Ejecutar este ejemplo sin modificar tus archivos', () =>
            cb.onRunCode(b.valor, b.entrada, { mode: 'run', label }),
          );
          addBtn('Paso a paso', 'Depurar paso a paso desde la primera línea (F10 avanza)', () =>
            cb.onRunCode(b.valor, b.entrada, { mode: 'debug', label }),
          );
          addBtn('Al editor', 'Copiar al proyecto «Apunte» para editarlo', () =>
            cb.onToEditor(slug, codeId, b.valor),
          );
          addBtn('Ver en bloques', 'Ver este ejemplo como bloques de solo lectura', () =>
            cb.onViewBlocks(b.valor),
          );
          addBtn('Memoria', 'Ejecutar y mostrar la vista de memoria', () =>
            cb.onRunCode(b.valor, b.entrada, { mode: 'run', memory: true, label }),
          );

          if (b.entrada && b.entrada.length > 0) {
            const hint = doc.createElement('span');
            hint.className = 'apunte-code-input-hint';
            hint.textContent = `Entrada: ${b.entrada.join(' · ')}`;
            bar.append(hint);
          }
          wrap.append(bar);
        }
        frag.append(wrap);
        break;
      }
      case 'imagen': {
        const fig = doc.createElement('figure');
        fig.className = 'apunte-fig';
        if (b.id) fig.dataset.ancla = b.id;
        const img = doc.createElement('img');
        img.src = new URL(b.src, baseUrl).href;
        img.alt = b.alt;
        img.loading = 'lazy';
        fig.append(img);
        if (b.pie && b.pie.length > 0) {
          const cap = doc.createElement('figcaption');
          cap.append(renderBloques(b.pie, doc, slug, indice, baseUrl, cb));
          fig.append(cap);
        }
        frag.append(fig);
        break;
      }
      case 'lista': {
        const list = doc.createElement(b.ordenada ? 'ol' : 'ul');
        if (b.ordenada && b.inicio !== undefined) list.setAttribute('start', String(b.inicio));
        if (b.id) list.dataset.ancla = b.id;
        for (const itemBloques of b.items) {
          const li = doc.createElement('li');
          li.append(renderBloques(itemBloques, doc, slug, indice, baseUrl, cb));
          list.append(li);
        }
        frag.append(list);
        break;
      }
      case 'cita': {
        const bq = doc.createElement('blockquote');
        bq.append(renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));
        frag.append(bq);
        break;
      }
      case 'separador': {
        const hr = doc.createElement('hr');
        if (b.id) hr.dataset.ancla = b.id;
        frag.append(hr);
        break;
      }
      case 'tabla': {
        const wrap = doc.createElement('div');
        wrap.className = 'apunte-table-wrap';
        const table = doc.createElement('table');
        if (b.id) table.dataset.ancla = b.id;
        for (const fila of b.filas) {
          const tr = doc.createElement('tr');
          for (const celda of fila) {
            const cell = doc.createElement(celda.cabecera ? 'th' : 'td');
            if (celda.alineacion) cell.style.textAlign = celda.alineacion;
            cell.append(renderInline(celda.hijos, doc, indice, cb));
            tr.append(cell);
          }
          table.append(tr);
        }
        wrap.append(table);
        frag.append(wrap);
        break;
      }
      case 'aviso': {
        const det = doc.createElement('details');
        det.className = `apunte-aviso apunte-aviso-${b.clase}`;
        if (!b.desplegable) det.open = true;
        const sum = doc.createElement('summary');
        if (b.titulo && b.titulo.length > 0) {
          sum.append(renderInline(b.titulo, doc, indice, cb));
        } else {
          sum.textContent = AVISO_TITULOS[b.clase] ?? 'Nota';
        }
        det.append(sum);
        const body = doc.createElement('div');
        body.className = 'apunte-aviso-body';
        body.append(renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));
        det.append(body);
        frag.append(det);
        break;
      }
      case 'desplegable': {
        const det = doc.createElement('details');
        det.className = 'apunte-desplegable';
        const sum = doc.createElement('summary');
        sum.append(renderInline(b.resumen, doc, indice, cb));
        det.append(sum);
        const body = doc.createElement('div');
        body.className = 'apunte-aviso-body';
        body.append(renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));
        det.append(body);
        frag.append(det);
        break;
      }
      case 'ejercicio': {
        const box = doc.createElement('section');
        box.className = 'apunte-ejercicio';
        box.dataset.ancla = b.id;
        box.dataset.ejercicioId = b.id;

        const hdr = doc.createElement('div');
        hdr.className = 'apunte-ej-hdr';

        const state = cb.getExerciseState(slug, b.id);
        const badge = doc.createElement('span');
        badge.className = `apunte-ej-estado apunte-ej-${state}`;
        badge.dataset.ejBadge = b.id;
        badge.textContent = state === 'empezado' ? '◐' : '○';
        badge.title = state === 'empezado' ? 'Con código guardado' : 'Sin empezar';
        badge.setAttribute('aria-label', badge.title);
        hdr.append(badge);

        const title = doc.createElement('strong');
        title.className = 'apunte-ej-title';
        if (b.titulo && b.titulo.length > 0) {
          title.append(renderInline(b.titulo, doc, indice, cb));
        } else {
          title.textContent = b.numero ? `Ejercicio ${b.numero}` : 'Ejercicio';
        }
        hdr.append(title);

        const solveBtn = doc.createElement('button');
        solveBtn.type = 'button';
        solveBtn.className = 'apunte-act-btn apunte-solve-btn';
        solveBtn.textContent = 'Resolver';
        solveBtn.title = 'Abrir en el proyecto «Apunte» con el enunciado en Consigna';
        solveBtn.addEventListener('click', () =>
          cb.onSolveExercise(slug, b.id, b.enunciadoTexto ?? ''),
        );
        hdr.append(solveBtn);

        box.append(hdr);
        const body = doc.createElement('div');
        body.className = 'apunte-ej-body';
        body.append(renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));
        box.append(body);
        frag.append(box);
        break;
      }
      case 'solucion': {
        const wrap = doc.createElement('div');
        wrap.className = 'apunte-sol-wrap';
        wrap.dataset.solEjercicio = b.ejercicioId;

        const state = cb.getExerciseState(slug, b.ejercicioId);
        const locked = doc.createElement('div');
        locked.className = 'apunte-sol-locked';
        locked.hidden = state === 'empezado';
        const lockMsg = doc.createElement('span');
        lockMsg.textContent = 'Intentá resolver el ejercicio primero (botón «Resolver» y escribí tu intento) para desbloquear la solución.';
        locked.append(lockMsg);

        const det = doc.createElement('details');
        det.className = 'apunte-solucion';
        det.hidden = state !== 'empezado';
        const sum = doc.createElement('summary');
        if (b.titulo && b.titulo.length > 0) {
          sum.append(renderInline(b.titulo, doc, indice, cb));
        } else {
          sum.textContent = 'Ver solución';
        }
        det.append(sum);

        const body = doc.createElement('div');
        body.className = 'apunte-aviso-body';
        body.append(renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));

        if (b.codigoPrincipal) {
          const solCode = b.codigoPrincipal;
          const bar = doc.createElement('div');
          bar.className = 'apunte-code-actions';
          const runBtn = doc.createElement('button');
          runBtn.type = 'button';
          runBtn.className = 'apunte-act-btn';
          runBtn.textContent = 'Ejecutar solución';
          runBtn.addEventListener('click', () =>
            cb.onRunCode(solCode, undefined, { mode: 'run', label: `${slug}/sol_${b.ejercicioId}.py` }),
          );
          const cmpBtn = doc.createElement('button');
          cmpBtn.type = 'button';
          cmpBtn.className = 'apunte-act-btn';
          cmpBtn.textContent = 'Comparar con mi solución';
          cmpBtn.addEventListener('click', () => cb.onCompareSolution(slug, b.ejercicioId, solCode));
          bar.append(runBtn, cmpBtn);
          body.append(bar);
        }
        det.append(body);

        wrap.append(locked, det);
        frag.append(wrap);
        break;
      }
      case 'pestanas': {
        tabCounter++;
        const group = doc.createElement('div');
        group.className = 'apunte-tabs';
        const bar = doc.createElement('div');
        bar.className = 'apunte-tablist';
        bar.setAttribute('role', 'tablist');

        const panels: HTMLElement[] = [];
        const buttons: HTMLButtonElement[] = [];

        const activateTab = (idx: number) => {
          for (let i = 0; i < buttons.length; i++) {
            const on = i === idx;
            buttons[i]!.setAttribute('aria-selected', String(on));
            buttons[i]!.tabIndex = on ? 0 : -1;
            panels[i]!.hidden = !on;
          }
        };

        b.pestanas.forEach((p, idx) => {
          const tid = `apunte-tab-${slug}-${tabCounter}-${idx}`;
          const pid = `apunte-tabpanel-${slug}-${tabCounter}-${idx}`;
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.id = tid;
          btn.className = 'apunte-tab';
          btn.setAttribute('role', 'tab');
          btn.setAttribute('aria-controls', pid);
          btn.textContent = p.titulo;
          btn.addEventListener('click', () => activateTab(idx));
          btn.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              const next = (idx + 1) % buttons.length;
              activateTab(next);
              buttons[next]!.focus();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prev = (idx - 1 + buttons.length) % buttons.length;
              activateTab(prev);
              buttons[prev]!.focus();
            }
          });
          bar.append(btn);
          buttons.push(btn);

          const panel = doc.createElement('div');
          panel.id = pid;
          panel.className = 'apunte-tabpanel';
          panel.setAttribute('role', 'tabpanel');
          panel.setAttribute('aria-labelledby', tid);
          panel.append(renderBloques(p.hijos, doc, slug, indice, baseUrl, cb));
          panels.push(panel);
        });

        group.append(bar, ...panels);
        if (buttons.length > 0) activateTab(0);
        frag.append(group);
        break;
      }
      case 'grilla': {
        const grid = doc.createElement('div');
        grid.className = 'apunte-grid';
        for (const tar of b.tarjetas) {
          const card = doc.createElement('div');
          card.className = 'apunte-card';
          if (tar.titulo && tar.titulo.length > 0) {
            const ch = doc.createElement('div');
            ch.className = 'apunte-card-title';
            ch.append(renderInline(tar.titulo, doc, indice, cb));
            card.append(ch);
          }
          card.append(renderBloques(tar.hijos, doc, slug, indice, baseUrl, cb));
          grid.append(card);
        }
        frag.append(grid);
        break;
      }
      case 'definiciones': {
        const dl = doc.createElement('dl');
        dl.className = 'apunte-defs';
        for (const ent of b.entradas) {
          const dt = doc.createElement('dt');
          if (ent.id) dt.dataset.ancla = ent.id;
          dt.append(renderInline(ent.termino, doc, indice, cb));
          const dd = doc.createElement('dd');
          dd.append(renderBloques(ent.descripcion, doc, slug, indice, baseUrl, cb));
          dl.append(dt, dd);
        }
        frag.append(dl);
        break;
      }
      case 'notaDef': {
        const div = doc.createElement('aside');
        div.id = `apunte-fn-${b.id}`;
        div.className = 'apunte-footnote';
        const sup = doc.createElement('strong');
        sup.textContent = `[${b.id}] `;
        div.append(sup, renderBloques(b.hijos, doc, slug, indice, baseUrl, cb));
        frag.append(div);
        break;
      }
    }
  }
  return frag;
}

/** Renderiza una página completa del apunte como nodos DOM (sin `innerHTML`). */
export function renderApuntePagina(
  pagina: ApuntePagina,
  indice: ApunteIndice,
  baseUrl: string,
  doc: Document,
  cb: ApunteCallbacks,
): DocumentFragment {
  return renderBloques(pagina.cuerpo, doc, pagina.slug, indice, baseUrl, cb);
}
