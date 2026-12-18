/**
 * Probar casos (M17; §4.4) y las pruebas propias en YAML (deckard-python §3.5).
 */
import { setInsignia } from './actividad.js';
import { view } from './ctx.js';
import { fetchText, MAX_DECODED } from './share.js';
import { siteUrl } from './catalog.js';
import { casosDeFicha, MODOS, type Caso, type Modo, type ResultadoCaso } from './casos.js';
import { renderCasos } from './casosui.js';
import { aCasos, cargar, EJEMPLO_PRUEBAS, filasDesdeYaml, pruebasDeFicha, resumenPruebas, yamlDesdeFilas, type FilaPrueba } from './pruebas.js';
import { PruebasEditor } from './pruebasui.js';
import { sha256 } from './sha.js';
import { activeFile, MAX_PRUEBAS, updateFile, type Ejercicio, type FileEntry } from './project.js';
import { onThemeChange, themeExtension } from './theme.js';
import { fileMeta, fileText, updateWorkspace, workspace } from './files.js';
import { buttons, r } from './ejecucion.js';
import { ensureCatalog, refreshGuide } from './guias.js';

const casosEl = document.getElementById('casos')!;
export let pruebasEditor: PruebasEditor | null = null;
let pruebasEditing = false;
/** El archivo cuyo YAML está en el editor. */
let pruebasClave = '';
let pruebasTimer: ReturnType<typeof setTimeout> | undefined;
/** El guardado pendiente del YAML (se hace ya si se cambia de archivo). */
let pruebasPendiente: (() => void) | null = null;
/** Los resultados del último «Probar casos» de cada archivo, en esta sesión (por clave). */
export const casosResults = new Map<string, ResultadoCaso[]>();

// ------------------------------------------------------------------ Probar casos (§4.4)

/** ¿El código con ese sha256 es el que pasó todos los casos en el último «Probar casos»? */
export function pasaConSha(e: Ejercicio, sha: string): boolean {
  const p = e.probado;
  return !!p && p.total > 0 && p.bien === p.total && p.sha256 === sha;
}

/**
 * La ficha `<id>.json` del ejercicio: la del catálogo del banco del proyecto, o
 * si no la hay, la que deckard publica al lado del `.hijitus.md` de la consigna.
 */
async function fichaUrl(f: FileEntry): Promise<string | null> {
  const e = f.ejercicio!;
  if (workspace.banco?.id === e.banco) {
    try {
      const cat = await ensureCatalog(workspace.banco.raiz);
      const ce = cat.ejercicios.find((x) => x.id === e.id);
      if (ce?.ficha) return siteUrl(cat.raiz, ce.ficha);
    } catch {
      // Sin catálogo: se prueba con la dirección de la consigna.
    }
  }
  const url = fileMeta.get(f.clave)?.consignaUrl;
  return url && /\.hijitus\.md$/.test(url) ? url.replace(/\.hijitus\.md$/, '.json') : null;
}

/**
 * Los casos del ejercicio, de la ficha (al día con el banco). Se guardan en el
 * archivo, y sin conexión se usan los guardados.
 */
async function loadCasos(f: FileEntry): Promise<{ comparar: Modo; lista: Caso[] } | string> {
  const e = f.ejercicio!;
  const url = await fichaUrl(f);
  if (!url) return e.casos ?? 'No se sabe de dónde bajar los casos de este ejercicio: abrilo de nuevo desde el sitio del banco.';
  try {
    const json = JSON.parse(await fetchText(url, location.href, { accept: 'application/json', max: MAX_DECODED, what: 'los casos del ejercicio' })) as unknown;
    const ficha = casosDeFicha(json);
    const c = (json as { comparar?: unknown } | null)?.comparar;
    const comparar = ficha?.comparar ?? (MODOS.includes(c as Modo) ? (c as Modo) : 'lineas');
    // Las de pruebas.yaml del ejercicio (deckard-python §3.5), después de los casos.
    let extra: Caso[];
    try {
      extra = aCasos(pruebasDeFicha(json, comparar));
    } catch (err) {
      return `La ficha del ejercicio trae pruebas que no son válidas (${(err as Error).message}).`;
    }
    if (!ficha && !extra.length) return 'La ficha del ejercicio no trae casos.';
    const casos = { comparar, lista: [...(ficha?.casos ?? []), ...extra] };
    if (JSON.stringify(casos) !== JSON.stringify(e.casos)) updateEjercicio(f.clave, { casos });
    return casos;
  } catch (err) {
    return e.casos ?? `No se pudieron bajar los casos: ${(err as Error).message}.`;
  }
}

/** Cambia el ejercicio de un archivo y lo guarda. */
function updateEjercicio(clave: string, cambios: Partial<Ejercicio>) {
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f?.ejercicio) return;
  updateWorkspace(updateFile(workspace, clave, (e) => ({ ...e, ejercicio: { ...e.ejercicio!, ...cambios } })));
}

/** sha256 del código de la última prueba de cada archivo (en esta sesión), para avisar si cambió. */
const probadoSha = new Map<string, string>();

const resumenPie = document.getElementById('casos-resumen') as HTMLButtonElement;

/**
 * M93: «4/5 casos» en el pie, con lo mismo que la pestaña Pruebas: los
 * resultados de este archivo en esta sesión. Sin resultados, no se muestra.
 */
function showResumenPie(rs: ResultadoCaso[] | undefined, desactualizado = false) {
  resumenPie.hidden = !rs;
  if (!rs) {
    setInsignia('casos', null);
    return;
  }
  const bien = rs.filter((x) => x.veredicto === 'ok').length;
  const huboError = rs.some((x) => x.veredicto === 'error' || x.veredicto === 'tiempo');
  setInsignia(
    'casos',
    huboError ? '✖' : `${bien}/${rs.length}`,
    huboError ? `error en las pruebas, ${bien} de ${rs.length} bien` : `${bien} de ${rs.length} pruebas bien`,
  );
  resumenPie.textContent = `${bien === rs.length ? '✔' : '✘'} ${bien}/${rs.length} ${rs.length === 1 ? 'caso' : 'casos'}${desactualizado ? ' (cambiaste el programa)' : ''}`;
  resumenPie.classList.toggle('todos', bien === rs.length);
  resumenPie.classList.toggle('desactualizado', desactualizado);
  resumenPie.setAttribute('aria-label', `${bien} de ${rs.length} pruebas bien${desactualizado ? ', de antes del último cambio' : ''}. Ver el detalle en la pestaña Pruebas`);
}

/** El botón: en un archivo que resuelve un ejercicio del banco o que tiene pruebas propias. */
export async function refreshCasos() {
  const f = activeFile(workspace);
  const e = f.ejercicio;
  syncPruebasEditor(f);
  const propias = (f.pruebas ?? '').trim() !== '';
  buttons.casos.hidden = !e && !propias;
  const rs = casosResults.get(f.clave);
  if (!rs) showResumenPie(undefined);
  if (!rs) {
    const p = e?.probado;
    if (!p && !e && !propias) {
      const empty = document.createElement('div');
      empty.className = 'panel-empty';
      const txt = document.createElement('p');
      txt.textContent = 'Las pruebas verifican automáticamente si tu programa da las salidas esperadas. Vienen incluidas con los ejercicios de las guías y consignas, o podés escribir las tuyas.';
      const actions = document.createElement('div');
      actions.className = 'panel-empty-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Escribir pruebas propias';
      btn.addEventListener('click', () => setPruebasEditing(true));
      actions.append(btn);
      empty.append(txt, actions);
      casosEl.replaceChildren(empty);
      return;
    }
    renderCasos(casosEl, {
      message: {
        text: p
          ? `Última prueba: ${p.bien} de ${p.total} casos bien (${new Date(p.fecha).toLocaleString('es-AR')}). Volvé a probar para ver el detalle.`
          : 'Probá el programa con «Probar casos»: corre cada prueba y compara lo que hace el programa con lo esperado.',
      },
    });
    return;
  }
  const clave = f.clave;
  const sha = probadoSha.get(clave) ?? e?.probado?.sha256;
  const desactualizado = sha !== (await sha256(await fileText(f)));
  if (activeFile(workspace).clave === clave) {
    renderCasos(casosEl, {
      resultados: rs,
      desactualizado,
      onRunOne: (caso) => void probarUnCaso(caso),
      onDebugOne: (caso) => {
        r.debugCaso(caso);
      },
    });
    showResumenPie(rs, desactualizado);
  }
}

/** M186: corre un único caso visible y actualiza su resultado en el panel. */
async function probarUnCaso(caso: Caso) {
  const f = activeFile(workspace);
  if (buttons.casos.disabled) return;
  const modo = caso.comparar ?? 'lineas';
  const res = await r.probarCasos([caso], modo);
  if (!res?.length) return;
  const nuevo = res[0]!;
  nuevo.modo ??= modo;
  const prev = casosResults.get(f.clave) ?? [];
  const idx = prev.findIndex((x) => x.caso === caso || (x.caso.nombre === caso.nombre && !!x.caso.propia === !!caso.propia));
  const next = idx >= 0 ? prev.map((x, i) => (i === idx ? nuevo : x)) : [...prev, nuevo];
  casosResults.set(f.clave, next);
  probadoSha.set(f.clave, await sha256(view.state.doc.toString()));
  if (activeFile(workspace).clave === f.clave) {
    r.showTab('casos');
    void refreshCasos();
  }
}

async function probarCasos() {
  const f = activeFile(workspace);
  const propias = (f.pruebas ?? '').trim();
  if ((!f.ejercicio && !propias) || buttons.casos.disabled) return;
  r.showTab('casos');
  let lista: Caso[] = [];
  let comparar: Modo = 'lineas';
  if (f.ejercicio) {
    renderCasos(casosEl, { message: { text: 'Bajando los casos…' } });
    const casos = await loadCasos(f);
    if (typeof casos === 'string') {
      renderCasos(casosEl, { message: { text: casos, error: true } });
      return;
    }
    lista = casos.lista;
    comparar = casos.comparar;
  }
  if (propias) {
    try {
      // Sin `comparar`, las propias usan el del ejercicio (deckard-python §3.5).
      lista = [...lista, ...aCasos(cargar(propias, comparar)).map((c) => ({ ...c, propia: true }))];
    } catch (err) {
      renderCasos(casosEl, { message: { text: `Tus pruebas tienen un error: ${(err as Error).message}. Corregilo con «Editar pruebas».`, error: true } });
      return;
    }
  }
  if (!lista.length) {
    renderCasos(casosEl, { message: { text: 'No hay pruebas para correr.' } });
    return;
  }
  const texto = view.state.doc.toString();
  renderCasos(casosEl, { message: { text: `Probando ${lista.length} ${lista.length === 1 ? 'prueba' : 'pruebas'}…` } });
  const rs = await r.probarCasos(lista, comparar);
  if (!rs) {
    void refreshCasos();
    return;
  }
  for (const x of rs) x.modo ??= x.caso.comparar ?? comparar;
  casosResults.set(f.clave, rs);
  const sha = await sha256(texto);
  probadoSha.set(f.clave, sha);
  // La marca ✔ de la guía es por las pruebas del ejercicio, no por las propias.
  const delEjercicio = rs.filter((x) => !x.caso.propia);
  if (f.ejercicio && delEjercicio.length) {
    updateEjercicio(f.clave, {
      probado: {
        sha256: sha,
        bien: delEjercicio.filter((x) => x.veredicto === 'ok').length,
        total: delEjercicio.length,
        fecha: Date.now(),
        veredictos: delEjercicio.map((x) => ({ nombre: x.caso.nombre, veredicto: x.veredicto, ...(x.caso.huella !== undefined ? { verificacion: true } : {}) })),
      },
    });
  }
  if (activeFile(workspace).clave === f.clave) {
    r.showTab('casos');
    void refreshCasos();
  }
  void refreshGuide();
}

// ------------------------------------------------------------------ pruebas propias (deckard-python §3.5)

const pruebasBtn = document.getElementById('pruebas-editar') as HTMLButtonElement;

const pruebasEstado = document.getElementById('pruebas-estado')!;

const pruebasEjemplo = document.getElementById('pruebas-ejemplo') as HTMLButtonElement;

const pruebasWrap = document.getElementById('pruebas-editor-wrap')!;
const pruebasTablaBtn = document.getElementById('pruebas-modo-tabla') as HTMLButtonElement;
const pruebasTablaWrap = document.getElementById('pruebas-tabla-wrap')!;
let pruebasModoTabla = false;
let pruebasFilas: FilaPrueba[] = [];

function renderPruebasTabla() {
  pruebasTablaWrap.replaceChildren();
  const parsed = filasDesdeYaml(pruebasEditor!.view.state.doc.toString());
  if (parsed === null) {
    const p = document.createElement('p');
    p.className = 'casos-nota';
    p.textContent = 'Estas pruebas usan opciones avanzadas o tienen un error de YAML. Editalas en modo YAML.';
    pruebasTablaWrap.append(p);
    return;
  }
  pruebasFilas = parsed;

  const commit = () => {
    const yaml = yamlDesdeFilas(pruebasFilas);
    pruebasEditor!.replace(yaml);
  };

  const table = document.createElement('table');
  table.className = 'pruebas-tabla';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const h of ['Nombre', 'Tipo', 'Entrada / Llamada', 'Salida / Resultado', '']) {
    const th = document.createElement('th');
    th.textContent = h;
    hr.append(th);
  }
  thead.append(hr);
  table.append(thead);

  const tbody = document.createElement('tbody');
  pruebasFilas.forEach((fila, idx) => {
    const tr = document.createElement('tr');
    const mkInput = (val: string, placeholder: string, ariaLabel: string, onChange: (v: string) => void) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = val;
      inp.placeholder = placeholder;
      inp.setAttribute('aria-label', ariaLabel);
      inp.addEventListener('change', () => {
        onChange(inp.value);
        commit();
      });
      return inp;
    };
    const mkArea = (val: string, placeholder: string, ariaLabel: string, onChange: (v: string) => void) => {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.value = val;
      ta.placeholder = placeholder;
      ta.setAttribute('aria-label', ariaLabel);
      ta.addEventListener('change', () => {
        onChange(ta.value);
        commit();
      });
      return ta;
    };

    const tdNombre = document.createElement('td');
    tdNombre.append(mkInput(fila.nombre, 'caso 1', `Nombre del caso ${idx + 1}`, (v) => (fila.nombre = v)));

    const tdTipo = document.createElement('td');
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `Tipo del caso ${idx + 1}`);
    sel.append(new Option('E/S', 'es', false, fila.tipo === 'es'), new Option('Función', 'funcion', false, fila.tipo === 'funcion'));
    sel.addEventListener('change', () => {
      fila.tipo = sel.value as 'es' | 'funcion';
      commit();
      renderPruebasTabla();
    });
    tdTipo.append(sel);

    const tdIn = document.createElement('td');
    const tdOut = document.createElement('td');
    if (fila.tipo === 'funcion') {
      tdIn.append(
        mkInput(fila.funcion, 'sumar', `Función del caso ${idx + 1}`, (v) => (fila.funcion = v)),
        mkInput(fila.argumentos, '[2, 3]', `Argumentos del caso ${idx + 1}`, (v) => (fila.argumentos = v)),
      );
      tdOut.append(mkInput(fila.resultado, '5', `Resultado esperado del caso ${idx + 1}`, (v) => (fila.resultado = v)));
    } else {
      tdIn.append(mkArea(fila.entrada, 'línea 1\nlínea 2', `Entrada del caso ${idx + 1}`, (v) => (fila.entrada = v)));
      tdOut.append(mkArea(fila.salida, 'salida esperada', `Salida esperada del caso ${idx + 1}`, (v) => (fila.salida = v)));
    }

    const tdDel = document.createElement('td');
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'pruebas-tabla-del';
    del.textContent = '✕';
    del.title = `Borrar caso ${idx + 1}`;
    del.setAttribute('aria-label', `Borrar caso ${idx + 1}`);
    del.addEventListener('click', () => {
      pruebasFilas.splice(idx, 1);
      commit();
      renderPruebasTabla();
    });
    tdDel.append(del);

    tr.append(tdNombre, tdTipo, tdIn, tdOut, tdDel);
    tbody.append(tr);
  });
  table.append(tbody);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.id = 'pruebas-tabla-add';
  addBtn.textContent = '+ Agregar caso';
  addBtn.addEventListener('click', () => {
    pruebasFilas.push({
      nombre: `caso ${pruebasFilas.length + 1}`,
      tipo: 'es',
      entrada: '',
      salida: '',
      funcion: '',
      argumentos: '[]',
      resultado: '',
    });
    commit();
    renderPruebasTabla();
  });

  pruebasTablaWrap.append(table, addBtn);
}

function setPruebasTablaMode(on: boolean) {
  pruebasModoTabla = on;
  pruebasTablaBtn.setAttribute('aria-pressed', String(on));
  pruebasTablaBtn.textContent = on ? 'Vista YAML' : 'Vista tabla';
  pruebasTablaWrap.hidden = !pruebasEditing || !on;
  pruebasWrap.hidden = !pruebasEditing || on;
  if (pruebasEditing && on) renderPruebasTabla();
}

function showPruebasEstado(texto: string) {
  const r0 = resumenPruebas(texto);
  pruebasEstado.textContent = r0.ok ? r0.texto || (pruebasEditing ? 'Sin pruebas propias' : '') : r0.texto;
  pruebasEstado.classList.toggle('error', !r0.ok);
  pruebasEjemplo.hidden = !pruebasEditing || texto.trim() !== '';
}

/** El editor muestra el YAML del archivo activo (solo si cambió de archivo: no pisa lo que se escribe). */
function syncPruebasEditor(f: FileEntry) {
  if (!pruebasEditor || pruebasClave === f.clave) return;
  clearTimeout(pruebasTimer);
  pruebasPendiente?.();
  pruebasClave = f.clave;
  pruebasEditor.setText(f.pruebas ?? '', themeExtension());
  showPruebasEstado(f.pruebas ?? '');
}

function onPruebasChange(texto: string) {
  const clave = pruebasClave;
  clearTimeout(pruebasTimer);
  if (texto.length > MAX_PRUEBAS) {
    pruebasEstado.textContent = `Las pruebas son muy largas (más de ${MAX_PRUEBAS / 1024} KB): no se guardan.`;
    pruebasEstado.classList.add('error');
    return;
  }
  pruebasPendiente = () => {
    pruebasPendiente = null;
    updateWorkspace(updateFile(workspace, clave, (f) => {
      const { pruebas: _p, ...resto } = f;
      void _p;
      return texto.trim() ? { ...resto, pruebas: texto } : resto;
    }));
    if (pruebasClave === clave) showPruebasEstado(texto);
    // Los resultados eran de otras pruebas.
    casosResults.delete(clave);
    if (activeFile(workspace).clave === clave) void refreshCasos();
  };
  pruebasTimer = setTimeout(() => pruebasPendiente?.(), 300);
}

function setPruebasEditing(on: boolean) {
  pruebasEditing = on;
  pruebasBtn.setAttribute('aria-pressed', String(on));
  pruebasTablaBtn.hidden = !on;
  pruebasTablaWrap.hidden = !on || !pruebasModoTabla;
  pruebasWrap.hidden = !on || pruebasModoTabla;
  showPruebasEstado(pruebasEditor!.view.state.doc.toString());
  if (on && pruebasModoTabla) renderPruebasTabla();
  else if (on) pruebasEditor!.view.focus();
}

/** Crea el editor de las pruebas y conecta sus botones. */
export function initProbar() {
  pruebasEditor = new PruebasEditor(pruebasWrap, onPruebasChange, themeExtension());
  onThemeChange((ext) => pruebasEditor?.setTheme(ext));

  pruebasBtn.addEventListener('click', () => {
    r.showTab('casos');
    setPruebasEditing(!pruebasEditing);
  });

  pruebasTablaBtn.addEventListener('click', () => setPruebasTablaMode(!pruebasModoTabla));

  pruebasEjemplo.addEventListener('click', () => {
    pruebasEditor!.replace(EJEMPLO_PRUEBAS);
    pruebasEditor!.view.focus();
  });

  buttons.casos.addEventListener('click', () => void probarCasos());
  resumenPie.addEventListener('click', () => r.showTab('casos'));
}
