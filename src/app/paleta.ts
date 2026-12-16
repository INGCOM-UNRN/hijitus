/**
 * La paleta de bloques: buscador (M61) y categoría «Recientes» (M62).
 *
 * Cada bloque de la paleta se identifica por su estado serializado sin IDs ni
 * coordenadas (`paletteKey`): así un bloque preparado (M63) cuenta como él
 * mismo y no como su tipo pelado, y un bloque recién soltado se reconoce por
 * el evento de creación de Blockly. La parte pura (normalizar, buscar,
 * recordar) se prueba en Node; la que usa Blockly arma el índice con un
 * workspace sin dibujo.
 */
import * as Blockly from 'blockly/core';

/** Estado serializado de un bloque (lo que va en la caja de herramientas sin `kind`). */
export type BlockState = Record<string, unknown>;

export interface PaletteEntry {
  state: BlockState;
  key: string;
  /** Texto del bloque y su tipo (lo que se ve). */
  own: string;
  /** Palabras de búsqueda del tipo y la categoría. */
  words: string;
  /** El tooltip. */
  tip: string;
}

/** Minúsculas y sin tildes, para buscar «número» con «numero». */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Clave de un estado: sin IDs ni coordenadas, con las claves ordenadas. */
export function paletteKey(state: unknown): string {
  return JSON.stringify(state, (k, v) => {
    if (k === 'id' || k === 'x' || k === 'y') return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)));
    return v;
  });
}

/**
 * Los bloques que coinciden con `query`: todas sus palabras tienen que estar.
 * Primero los que coinciden por lo que se ve (texto o tipo), después por sus
 * palabras de búsqueda o su categoría, y al final por el tooltip; dentro de
 * cada grupo, en el orden de la paleta.
 */
export function searchPalette(entries: readonly PaletteEntry[], query: string): PaletteEntry[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const tiers: PaletteEntry[][] = [[], [], []];
  for (const e of entries) {
    let tier = 0;
    for (const w of words) {
      const t = e.own.includes(w) ? 0 : e.words.includes(w) ? 1 : e.tip.includes(w) ? 2 : -1;
      if (t < 0) {
        tier = -1;
        break;
      }
      tier = Math.max(tier, t);
    }
    if (tier >= 0) tiers[tier]!.push(e);
  }
  return tiers.flat();
}

/** La lista de recientes con `state` al principio, sin repetidos y con a lo sumo `max`. */
export function pushRecent(list: readonly BlockState[], state: BlockState, max = 8): BlockState[] {
  const key = paletteKey(state);
  return [state, ...list.filter((s) => paletteKey(s) !== key)].slice(0, max);
}

// ------------------------------------------------------------------ con Blockly

/**
 * Palabras con las que se busca cada tipo, además de su texto, su tooltip y su
 * categoría: cómo lo llamaría alguien que no sabe cómo se escribe en Python.
 */
export const SEARCH_WORDS: Record<string, string> = {
  py_expr: 'sentencia expresion llamar',
  py_assign: 'asignar asignacion guardar variable',
  py_aug_assign: 'sumar acumular incrementar contador +=',
  py_if: 'si condicion elif else sino',
  py_main: 'principal punto de entrada main',
  py_try: 'excepcion error except finally intentar',
  py_while: 'mientras repetir bucle ciclo',
  py_for: 'para repetir bucle ciclo recorrer range',
  py_def: 'funcion definir parametros metodo',
  py_class: 'clase objeto metodos self atributos herencia',
  py_return: 'devolver retornar resultado',
  py_break: 'cortar salir bucle',
  py_continue: 'seguir siguiente vuelta bucle',
  py_pass: 'nada vacio',
  py_import: 'importar modulo',
  py_comment: 'comentario nota #',
  py_number: 'numero entero decimal',
  py_string: 'texto cadena string comillas',
  py_fstring: 'texto formato cadena',
  py_const: 'true false none verdadero falso booleano',
  py_name: 'variable nombre',
  py_binop: 'suma resta multiplicacion division cuenta operacion + - * /',
  py_unary: 'negativo signo menos',
  py_compare: 'comparar igual distinto mayor menor == < >',
  py_boolop: 'and or y o logico',
  py_not: 'no negar logico',
  py_ifexp: 'si condicional ternario',
  py_attribute: 'atributo punto',
  py_getattr: 'atributo punto objeto self campo',
  py_list: 'lista arreglo elementos',
  py_listcomp: 'lista comprension',
  py_dict: 'diccionario clave valor mapa',
  py_subscript: 'lista indice elemento posicion acceder',
  py_slice: 'lista porcion rebanada subcadena',
  py_method: 'lista metodo append agregar',
  py_tuple: 'tupla par',
  py_call: 'llamar funcion print input',
};

interface ToolboxDef {
  contents: { kind: string; name?: string; custom?: string; contents?: { kind: string }[] }[];
}

function tooltipOf(b: Blockly.Block): string {
  const t = (b as unknown as { tooltip: unknown }).tooltip;
  const v = typeof t === 'function' ? (t as (this: Blockly.Block) => unknown).call(b) : t;
  return typeof v === 'string' ? v : '';
}

/** El índice de la paleta: un bloque por entrada distinta, armado en un workspace sin dibujo. */
export function buildPaletteIndex(toolbox: ToolboxDef): PaletteEntry[] {
  const ws = new Blockly.Workspace();
  const out: PaletteEntry[] = [];
  const seen = new Set<string>();
  try {
    for (const cat of toolbox.contents) {
      if (cat.custom) continue;
      for (const item of cat.contents ?? []) {
        if (item.kind !== 'block') continue;
        const { kind: _kind, ...state } = item as BlockState;
        const b = Blockly.serialization.blocks.append(state as never, ws, { recordUndo: false });
        const saved = Blockly.serialization.blocks.save(b, { addCoordinates: false, addNextBlocks: false }) as unknown as BlockState;
        const key = paletteKey(saved);
        if (!seen.has(key)) {
          seen.add(key);
          out.push({
            state: saved,
            key,
            own: normalize(`${b.type.replace(/^py_/, '')} ${b.toString()}`),
            words: normalize(`${SEARCH_WORDS[b.type] ?? ''} ${cat.name ?? ''}`),
            tip: normalize(tooltipOf(b)),
          });
        }
        b.dispose(false);
      }
    }
  } finally {
    ws.dispose();
  }
  return out;
}

const RECENT_KEY = 'hijitus-recientes';

function loadRecent(): BlockState[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is BlockState => !!x && typeof x === 'object') : [];
  } catch {
    return [];
  }
}

export interface PaletteOptions {
  ws: Blockly.WorkspaceSvg;
  toolbox: ToolboxDef;
  /** ¿El lienzo lo está cambiando la sincronización? (esos bloques no los usó el alumno). */
  applying: () => boolean;
}

/**
 * Conecta el buscador y la categoría «Recientes» (`custom: 'RECIENTES'` en la
 * caja de herramientas) al lienzo.
 */
export function setupPalette({ ws, toolbox, applying }: PaletteOptions) {
  // El índice se arma la primera vez que hace falta, no al arrancar: crear los bloques de la
  // paleta lleva su tiempo, y la carga de la página tiene que estar lista en menos de 4 s (§6.1).
  let built: { index: PaletteEntry[]; known: Map<string, BlockState> } | null = null;
  const lazy = () => {
    if (!built) {
      const index = buildPaletteIndex(toolbox);
      built = { index, known: new Map(index.map((e) => [e.key, e.state])) };
    }
    return built;
  };
  let recent = loadRecent();
  /** Los recientes que siguen en la paleta (uno guardado por una versión anterior puede no estar). */
  const current = () => (recent = recent.filter((s) => lazy().known.has(paletteKey(s))));

  ws.registerToolboxCategoryCallback('RECIENTES', () =>
    current().length
      ? recent.map((s) => ({ kind: 'block', ...s }))
      : [{ kind: 'label', text: 'Acá aparecen los últimos bloques que uses.' }],
  );

  // Un bloque de la paleta que aparece en el lienzo (soltado, buscado o pegado) cuenta como usado.
  ws.addChangeListener((e: Blockly.Events.Abstract) => {
    if (e.type !== Blockly.Events.BLOCK_CREATE || applying()) return;
    const state = lazy().known.get(paletteKey((e as Blockly.Events.BlockCreate).json));
    if (!state) return;
    recent = pushRecent(recent, state);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
    } catch {
      // Sin espacio: valen para esta sesión.
    }
  });

  const tb = ws.getToolbox() as Blockly.Toolbox | null;
  const host = tb?.HtmlDiv;
  if (!tb || !host) return;
  const input = document.createElement('input');
  input.type = 'search';
  input.id = 'palette-search';
  input.className = 'palette-search';
  input.placeholder = 'Buscar bloques';
  input.setAttribute('aria-label', 'Buscar bloques (Enter agrega el primero)');
  input.autocomplete = 'off';
  input.spellcheck = false;
  // Fuera del árbol del toolbox: si estuviera adentro, al enfocarlo Blockly le pasaría el foco
  // a una categoría. Va encima, en el lugar que le deja el `padding-top` del toolbox.
  host.classList.add('con-buscador');
  const box = document.createElement('div');
  box.className = 'palette-search-box';
  box.append(input);
  ws.getInjectionDiv().append(box);
  const fit = () => {
    box.style.width = `${host.offsetWidth}px`;
    box.hidden = host.offsetWidth === 0;
  };
  new ResizeObserver(fit).observe(host);
  fit();

  const flyout = () => tb.getFlyout();
  let matches: PaletteEntry[] = [];
  const show = () => {
    matches = searchPalette(lazy().index, input.value);
    if (!input.value.trim()) {
      flyout()?.hide();
      return;
    }
    tb.clearSelection();
    flyout()?.show(
      matches.length
        ? (matches.slice(0, 40).map((m) => ({ kind: 'block', ...m.state })) as Blockly.utils.toolbox.FlyoutItemInfoArray)
        : [{ kind: 'label', text: 'Ningún bloque coincide.' }],
    );
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => input.value.trim() && show());
  input.addEventListener('keydown', (e) => {
    // Las teclas son del campo, no de la navegación de la caja de herramientas.
    e.stopPropagation();
    if (e.key === 'Escape') {
      input.value = '';
      flyout()?.hide();
    } else if (e.key === 'Enter' && matches[0]) {
      e.preventDefault();
      addToWorkspace(ws, matches[0].state);
      input.value = '';
      flyout()?.hide();
    } else if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault();
      const fw = flyout()?.getWorkspace();
      if (fw) Blockly.getFocusManager().focusTree(fw);
    }
  });
}

/** Agrega `state` al lienzo, arriba a la izquierda de lo que se ve, y le da el foco. */
function addToWorkspace(ws: Blockly.WorkspaceSvg, state: BlockState) {
  const v = ws.getMetricsManager().getViewMetrics(true);
  const b = Blockly.serialization.blocks.append({ ...state, x: v.left + 40, y: v.top + 40 } as never, ws) as Blockly.BlockSvg;
  Blockly.getFocusManager().focusNode(b);
}
