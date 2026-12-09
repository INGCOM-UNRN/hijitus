/**
 * La pestaña «Pruebas» (docs/banco-ejercicios.md §4.4): cada caso de ejemplo
 * con su veredicto, la entrada y la salida esperada al lado de la obtenida; y
 * los de verificación, solo con el veredicto (deckard-python §3.4). Solo arma
 * el DOM, siempre con `textContent` (la salida es del programa del alumno).
 */
import { TEXTO_VEREDICTO, type ResultadoCaso } from "./casos.js";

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
function salida(titulo: string, texto: string): HTMLElement {
  const fig = el("figure", undefined, "caso-salida");
  fig.append(el("figcaption", titulo));
  const pre = el("pre", texto === "" ? "(nada)" : texto);
  if (texto === "") pre.classList.add("vacia");
  fig.append(pre);
  return fig;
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
    `${bien} de ${rs.length} ${rs.length === 1 ? "caso bien" : "casos bien"}`,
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
  const ejemplos = rs.filter((r) => r.caso.huella === undefined);
  const verif = rs.filter((r) => r.caso.huella !== undefined);
  if (ejemplos.length && verif.length) parts.push(el("h3", "Casos de ejemplo"));
  const ul = el("ul", undefined, "casos-lista");
  ejemplos.forEach((r, i) => {
    const li = el("li", undefined, `caso caso-${r.veredicto}`);
    const d = el("details");
    // Abiertos los que fallan, para ver enseguida la diferencia.
    d.open = r.veredicto !== "ok";
    const s = el("summary");
    const marca = el("span", r.veredicto === "ok" ? "✔" : "✘", "marca");
    marca.setAttribute("aria-hidden", "true");
    s.append(
      marca,
      el("span", `Caso ${i + 1}: ${r.caso.nombre}`, "nombre"),
      el("span", ` — ${TEXTO_VEREDICTO[r.veredicto]}`, "veredicto"),
    );
    d.append(s);
    if (r.error) d.append(el("p", r.error, "caso-error"));
    if (r.cortada)
      d.append(el("p", "La salida era muy larga y se cortó.", "caso-error"));
    const cuerpo = el("div", undefined, "caso-cuerpo");
    cuerpo.append(salida("Entrada", r.caso.entrada));
    const cmp = el("div", undefined, "caso-comparacion");
    cmp.append(
      salida("Salida esperada", r.caso.salida),
      salida("Salida de tu programa", r.obtenida),
    );
    cuerpo.append(cmp);
    d.append(cuerpo);
    li.append(d);
    ul.append(li);
  });
  if (ejemplos.length) parts.push(ul);
  if (verif.length) {
    parts.push(
      el("h3", "Verificación"),
      el(
        "p",
        "Estas pruebas dicen si el programa pasa, pero no muestran los datos ni la salida esperada: pensá qué casos de la consigna te faltan.",
        "casos-nota",
      ),
    );
    const vl = el("ul", undefined, "casos-lista verificacion");
    for (const r of verif) {
      const li = el("li", undefined, `caso caso-${r.veredicto}`);
      const marca = el("span", r.veredicto === "ok" ? "✔" : "✘", "marca");
      marca.setAttribute("aria-hidden", "true");
      const extra = r.error && r.veredicto === "error" ? ` (${r.error})` : "";
      li.append(
        marca,
        el("span", r.caso.nombre, "nombre"),
        el("span", ` — ${TEXTO_VEREDICTO[r.veredicto]}${extra}`, "veredicto"),
      );
      vl.append(li);
    }
    parts.push(vl);
  }
  root.replaceChildren(...parts);
}
