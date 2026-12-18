/**
 * La pestaña «Pruebas» (docs/banco-ejercicios.md §4.4): cada caso de ejemplo
 * con su veredicto, la entrada y la salida esperada al lado de la obtenida; y
 * los de verificación, solo con el veredicto (deckard-python §3.4). Solo arma
 * el DOM, siempre con `textContent` (la salida es del programa del alumno).
 */
import { diffSalida, esOpaca, TEXTO_VEREDICTO, visibles, type Caso, type ResultadoCaso } from "./casos.js";

export interface CasosView {
  /** Mensaje en lugar de la lista (descargando, sin casos, un error). */
  message?: { text: string; error?: boolean };
  resultados?: ResultadoCaso[];
  /** El código cambió desde la prueba. */
  desactualizado?: boolean;
  /** M186: correr un único caso visible. */
  onRunOne?: (caso: Caso) => void;
  /** M186: depurar un caso visible con su entrada/llamada precargada. */
  onDebugOne?: (caso: Caso) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  cls?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

/**
 * `texto` dentro de `into`. Con `invisibles` (M92), los espacios, las
 * tabulaciones y los fines de línea se ven (`·`, `→`, `↵`), atenuados.
 */
function pintar(into: HTMLElement, texto: string, invisibles: boolean): void {
  if (!invisibles) {
    into.append(document.createTextNode(texto));
    return;
  }
  for (const t of visibles(texto)) {
    into.append(t.tipo === "texto" ? document.createTextNode(t.texto) : el("span", t.texto, `inv inv-${t.tipo}`));
  }
}

/**
 * Un bloque de texto que muestra el final de línea y la salida vacía. Desde
 * `diffDesde`, marcado; el primer carácter distinto, más fuerte (M92).
 */
function salida(titulo: string, texto: string, diffDesde?: number, invisibles = false): HTMLElement {
  const fig = el("figure", undefined, "caso-salida");
  fig.append(el("figcaption", titulo));
  const pre = document.createElement("pre");
  if (invisibles) pre.classList.add("con-invisibles");
  if (texto === "") {
    pre.classList.add("vacia");
    if (diffDesde !== undefined && diffDesde >= 0) {
      pre.append(el("mark", "(nada)", "diff-desde"));
    } else {
      pre.textContent = "(nada)";
    }
  } else if (diffDesde !== undefined && diffDesde >= 0) {
    pintar(pre, texto.slice(0, diffDesde), invisibles);
    if (diffDesde < texto.length) {
      const m = el("mark", undefined, "diff-desde");
      // El primer carácter (un par sustituto cuenta como uno).
      const primero = String.fromCodePoint(texto.codePointAt(diffDesde)!);
      const p = el("span", undefined, "diff-primero");
      pintar(p, primero, invisibles);
      m.append(p);
      pintar(m, texto.slice(diffDesde + primero.length), invisibles);
      pre.append(m);
    } else {
      pre.append(el("mark", " (fin)", "diff-desde diff-fin"));
    }
  } else {
    pintar(pre, texto, invisibles);
  }
  fig.append(pre);
  return fig;
}

/** Las dos salidas lado a lado; si el caso falló, con la diferencia y los invisibles a la vista (M92). */
function comparacion(r: ResultadoCaso, esperada: [string, string], obtenida: [string, string], modo = r.modo ?? "lineas"): HTMLElement {
  const cmp = el("div", undefined, "caso-comparacion");
  if (r.veredicto !== "distinto") {
    cmp.append(salida(esperada[0], esperada[1]), salida(obtenida[0], obtenida[1]));
    return cmp;
  }
  const d = diffSalida(esperada[1], obtenida[1], modo);
  cmp.append(salida(esperada[0], esperada[1], d.desde, true), salida(obtenida[0], obtenida[1], d.desdeObtenido, true));
  return cmp;
}

function marca(r: ResultadoCaso): HTMLElement {
  const m = el("span", r.veredicto === "ok" ? "✔" : "✘", "marca");
  m.setAttribute("aria-hidden", "true");
  return m;
}

/** El mensaje de la prueba para este veredicto (`mensajes.bien` o `mensajes.mal`), como texto. */
function mensaje(r: ResultadoCaso): HTMLElement | null {
  const t = r.caso.mensajes?.[r.veredicto === "ok" ? "bien" : "mal"];
  return t ? el("p", t, "caso-mensaje") : null;
}

/** Una prueba con sus datos: entrada y salida, o la llamada y los valores. */
function lista(
  rs: ResultadoCaso[],
  palabra: string,
  primeroFallido?: ResultadoCaso,
  onRunOne?: (caso: Caso) => void,
  onDebugOne?: (caso: Caso) => void,
): HTMLElement {
  const ul = el("ul", undefined, "casos-lista");
  rs.forEach((r, i) => {
    const esPrimero = r === primeroFallido;
    const li = el(
      "li",
      undefined,
      `caso caso-${r.veredicto}${esPrimero ? " caso-primero-fallido" : ""}`,
    );
    const d = el("details");
    // Abiertos los que fallan, para ver enseguida la diferencia.
    d.open = r.veredicto !== "ok";
    const s = el("summary");
    s.append(
      marca(r),
      el("span", `${palabra} ${i + 1}: ${r.caso.nombre}`, "nombre"),
      el("span", ` — ${TEXTO_VEREDICTO[r.veredicto]}`, "veredicto"),
    );
    if (esPrimero) s.append(el("span", "Primer fallo", "caso-badge-primero"));
    d.append(s);
    if ((onRunOne || onDebugOne) && !esOpaca(r.caso)) {
      const bar = el("div", undefined, "caso-acciones");
      if (onRunOne) {
        const bRun = el("button", "Correr solo este", "caso-run-one");
        bRun.type = "button";
        bRun.addEventListener("click", () => onRunOne(r.caso));
        bar.append(bRun);
      }
      if (onDebugOne) {
        const bDbg = el("button", r.veredicto === "ok" ? "Depurar este caso" : "Depurar este caso fallido", "caso-debug-one");
        bDbg.type = "button";
        bDbg.addEventListener("click", () => onDebugOne(r.caso));
        bar.append(bDbg);
      }
      d.append(bar);
    }
    if (r.error) d.append(el("p", r.error, "caso-error"));
    if (r.cortada)
      d.append(el("p", "La salida era muy larga y se cortó.", "caso-error"));
    const cuerpo = el("div", undefined, "caso-cuerpo");
    const f = r.caso.funcion;
    if (f) {
      cuerpo.append(salida("Llamada", f.texto));
      if (r.caso.entrada) cuerpo.append(salida("Entrada", r.caso.entrada));
      if (r.esperado !== undefined || r.obtenido !== undefined) {
        // Los valores son `repr`: se comparan tal cual. Sin esperado, no hay diferencia que marcar.
        const sin = r.esperado === undefined ? { ...r, veredicto: "ok" as const } : r;
        cuerpo.append(
          comparacion(sin, ["Resultado esperado", r.esperado ?? "(no se compara)"], ["Resultado de tu función", r.obtenido ?? ""], "exacto"),
        );
      }
      if (r.caso.imprime) {
        cuerpo.append(comparacion(r, ["Lo que tiene que imprimir", r.caso.salida], ["Lo que imprimió", r.impresa ?? ""]));
      }
    } else {
      cuerpo.append(salida("Entrada", r.caso.entrada));
      cuerpo.append(comparacion(r, ["Salida esperada", r.caso.salida], ["Salida de tu programa", r.obtenida]));
    }
    d.append(cuerpo);
    li.append(d);
    const m = mensaje(r);
    if (m) li.append(m);
    ul.append(li);
  });
  return ul;
}

export function renderCasos(root: HTMLElement, v: CasosView): void {
  if (v.message || !v.resultados) {
    root.replaceChildren(
      el(
        "p",
        v.message?.text ?? "Probá el programa con «Probar casos».",
        v.message?.error ? "casos-error" : "casos-vacio",
      ),
    );
    return;
  }
  const rs = v.resultados;
  const bien = rs.filter((r) => r.veredicto === "ok").length;
  const head = el(
    "p",
    `${bien} de ${rs.length} ${rs.length === 1 ? "prueba bien" : "pruebas bien"}`,
    bien === rs.length ? "casos-resumen todos" : "casos-resumen",
  );
  const parts: HTMLElement[] = [head];
  if (v.desactualizado)
    parts.push(
      el(
        "p",
        "Cambiaste el programa desde esta prueba: volvé a probarlo.",
        "casos-aviso",
      ),
    );
  parts.push(
    el(
      "p",
      "Los mensajes de input() no cuentan: se compara solo lo que el programa imprime, sin los espacios del final de cada línea.",
      "casos-nota",
    ),
  );
  if (rs.some((r) => r.veredicto === "distinto" && !esOpaca(r.caso)))
    parts.push(
      el(
        "p",
        "En las salidas distintas, · es un espacio, → una tabulación y ↵ un fin de línea. Lo marcado es desde la primera diferencia.",
        "casos-nota casos-leyenda",
      ),
    );
  const ejemplos = rs.filter((r) => !esOpaca(r.caso) && !r.caso.propia);
  const propias = rs.filter((r) => !esOpaca(r.caso) && r.caso.propia);
  const opacas = rs.filter((r) => esOpaca(r.caso));
  const primeroFallido = [...ejemplos, ...propias].find((r) => r.veredicto !== "ok");
  const grupos = [ejemplos, propias, opacas].filter((g) => g.length).length;
  if (ejemplos.length) {
    if (grupos > 1) parts.push(el("h3", "Casos de ejemplo"));
    parts.push(lista(ejemplos, "Caso", primeroFallido, v.onRunOne, v.onDebugOne));
  }
  if (propias.length) {
    if (grupos > 1) parts.push(el("h3", "Tus pruebas"));
    parts.push(lista(propias, "Prueba", primeroFallido, v.onRunOne, v.onDebugOne));
  }
  if (opacas.length) {
    parts.push(
      el("h3", "Verificación"),
      el(
        "p",
        "Estas pruebas dicen si el programa pasa, pero no muestran los datos ni lo esperado: pensá qué casos de la consigna te faltan.",
        "casos-nota",
      ),
    );
    const vl = el("ul", undefined, "casos-lista verificacion");
    for (const r of opacas) {
      const li = el("li", undefined, `caso caso-${r.veredicto}`);
      const extra = r.error && r.veredicto === "error" ? ` (${r.error})` : "";
      li.append(
        marca(r),
        el("span", r.caso.nombre, "nombre"),
        el("span", ` — ${TEXTO_VEREDICTO[r.veredicto]}${extra}`, "veredicto"),
      );
      const m = mensaje(r);
      if (m) li.append(m);
      vl.append(li);
    }
    parts.push(vl);
  }
  root.replaceChildren(...parts);
}
