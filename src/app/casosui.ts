/**
 * La pestaña «Pruebas» (docs/banco-ejercicios.md §4.4): cada caso de ejemplo
 * con su veredicto, la entrada y la salida esperada al lado de la obtenida; y
 * los de verificación, solo con el veredicto (deckard-python §3.4). Solo arma
 * el DOM, siempre con `textContent` (la salida es del programa del alumno).
 */
import { diffSalida, esOpaca, TEXTO_VEREDICTO, type ResultadoCaso } from "./casos.js";

export interface CasosView {
  /** Mensaje en lugar de la lista (descargando, sin casos, un error). */
  message?: { text: string; error?: boolean };
  resultados?: ResultadoCaso[];
  /** El código cambió desde la prueba. */
  desactualizado?: boolean;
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

/** Un bloque de texto que muestra el final de línea y la salida vacía. */
function salida(titulo: string, texto: string, diffDesde?: number): HTMLElement {
  const fig = el("figure", undefined, "caso-salida");
  fig.append(el("figcaption", titulo));
  const pre = document.createElement("pre");
  if (texto === "") {
    pre.classList.add("vacia");
    if (diffDesde !== undefined && diffDesde >= 0) {
      pre.append(el("mark", "(nada)", "diff-desde"));
    } else {
      pre.textContent = "(nada)";
    }
  } else if (diffDesde !== undefined && diffDesde >= 0) {
    pre.append(document.createTextNode(texto.slice(0, diffDesde)));
    if (diffDesde < texto.length) {
      pre.append(el("mark", texto.slice(diffDesde), "diff-desde"));
    } else {
      pre.append(el("mark", " (fin)", "diff-desde diff-fin"));
    }
  } else {
    pre.textContent = texto;
  }
  fig.append(pre);
  return fig;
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
function lista(rs: ResultadoCaso[], palabra: string, primeroFallido?: ResultadoCaso): HTMLElement {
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
    if (r.error) d.append(el("p", r.error, "caso-error"));
    if (r.cortada)
      d.append(el("p", "La salida era muy larga y se cortó.", "caso-error"));
    const cuerpo = el("div", undefined, "caso-cuerpo");
    const f = r.caso.funcion;
    if (f) {
      cuerpo.append(salida("Llamada", f.texto));
      if (r.caso.entrada) cuerpo.append(salida("Entrada", r.caso.entrada));
      if (r.esperado !== undefined || r.obtenido !== undefined) {
        const esp = r.esperado ?? "(no se compara)";
        const obt = r.obtenido ?? "";
        const desde =
          r.veredicto === "distinto" && r.esperado !== undefined
            ? diffSalida(esp, obt).desde
            : undefined;
        const cmp = el("div", undefined, "caso-comparacion");
        cmp.append(
          salida("Resultado esperado", esp, desde),
          salida("Resultado de tu función", obt, desde),
        );
        cuerpo.append(cmp);
      }
      if (r.caso.imprime) {
        const imp = r.impresa ?? "";
        const desde =
          r.veredicto === "distinto"
            ? diffSalida(r.caso.salida, imp).desde
            : undefined;
        const cmp = el("div", undefined, "caso-comparacion");
        cmp.append(
          salida("Lo que tiene que imprimir", r.caso.salida, desde),
          salida("Lo que imprimió", imp, desde),
        );
        cuerpo.append(cmp);
      }
    } else {
      cuerpo.append(salida("Entrada", r.caso.entrada));
      const desde =
        r.veredicto === "distinto"
          ? diffSalida(r.caso.salida, r.obtenida).desde
          : undefined;
      const cmp = el("div", undefined, "caso-comparacion");
      cmp.append(
        salida("Salida esperada", r.caso.salida, desde),
        salida("Salida de tu programa", r.obtenida, desde),
      );
      cuerpo.append(cmp);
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
  const ejemplos = rs.filter((r) => !esOpaca(r.caso) && !r.caso.propia);
  const propias = rs.filter((r) => !esOpaca(r.caso) && r.caso.propia);
  const opacas = rs.filter((r) => esOpaca(r.caso));
  const primeroFallido = [...ejemplos, ...propias].find((r) => r.veredicto !== "ok");
  const grupos = [ejemplos, propias, opacas].filter((g) => g.length).length;
  if (ejemplos.length) {
    if (grupos > 1) parts.push(el("h3", "Casos de ejemplo"));
    parts.push(lista(ejemplos, "Caso", primeroFallido));
  }
  if (propias.length) {
    if (grupos > 1) parts.push(el("h3", "Tus pruebas"));
    parts.push(lista(propias, "Prueba", primeroFallido));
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
