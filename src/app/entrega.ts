/**
 * Entregar la guía (docs/banco-ejercicios.md §6): el zip que el alumno sube a
 * la tarea del campus, con un `<id>.py` por ejercicio (con una cabecera de
 * comentario), `resumen.md` y `entrega.json`. Lo lee dredd (§6.1).
 *
 * Es puro (sin DOM): se prueba en Node.
 *
 * La cabecera va entre dos líneas fijas (`INICIO` y `FIN`) al principio del
 * archivo. El código del alumno sigue byte a byte, y su `sha256` es el de ese
 * código sin la cabecera: `separarCabecera` lo recupera para verificarlo.
 */
import { MARCAS, type Estado } from "./catalog.js";
import type { Veredicto } from "./casos.js";
import { sha256 } from "./sha.js";

export const FORMATO = 1;
export const INICIO = "# --- hijitus: entrega ---";
export const FIN = "# --- fin de la cabecera ---";

export interface Alumno {
  nombre: string;
  legajo: string;
}

export interface EjercicioEntrega {
  id: string;
  titulo: string;
  /** El código del alumno, o null si no tiene archivo en el proyecto. */
  codigo: string | null;
  /** El código inicial del ejercicio (sin cambios: «sin empezar»). */
  inicial: string;
  /** M22: los archivos del proyecto que importa (también los que importan esos), con su texto. */
  importa?: { nombre: string; texto: string }[];
  pistas: number;
  /** El último «Probar casos». */
  probado?: {
    sha256: string;
    bien: number;
    total: number;
    fecha: number;
    veredictos: {
      nombre: string;
      veredicto: Veredicto;
      verificacion?: boolean;
    }[];
  };
}

export interface DatosEntrega {
  banco: string;
  guia: { id: string; nombre: string };
  alumno: Alumno;
  fecha: Date;
  ejercicios: EjercicioEntrega[];
}

export interface EjercicioJson {
  id: string;
  titulo: string;
  archivo: string | null;
  estado: Estado;
  sha256: string | null;
  pistas: number;
  /**
   * M22: los archivos del proyecto que importa, que van en la raíz del zip con
   * ese nombre y sin cabecera. Solo si importa alguno (el campo es opcional).
   */
  importa?: string[];
  /** El último «Probar casos»; `al_dia`: se probó este mismo código. */
  pruebas: {
    bien: number;
    total: number;
    fecha: string;
    al_dia: boolean;
    veredictos: {
      nombre: string;
      veredicto: Veredicto;
      verificacion?: boolean;
    }[];
  } | null;
}

export interface EntregaJson {
  formato: number;
  generador: "hijitus";
  banco: string;
  guia: { id: string; nombre: string };
  alumno: Alumno;
  fecha: string;
  ejercicios: EjercicioJson[];
}

/** Sin saltos de línea ni caracteres de control (van en un comentario de una línea). */
export const limpio = (s: string) =>
  s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: justamente los saca.
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .trim()
    .slice(0, 120);

/** Nombre de archivo seguro: letras, números, guiones (sin tildes ni espacios). */
export function slug(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "entrega"
  );
}

export function nombreZip(guia: string, legajo: string): string {
  return `${slug(guia)}-${slug(legajo)}.zip`;
}

/** ¿Faltan el nombre o el legajo? Devuelve el aviso, o null. */
export function errorAlumno(a: Alumno): string | null {
  if (!limpio(a.nombre)) return "Escribí tu nombre y apellido.";
  if (!limpio(a.legajo)) return "Escribí tu legajo.";
  if (!/[\p{L}\p{N}]/u.test(a.legajo))
    return "El legajo tiene que tener letras o números.";
  return null;
}

export function cabecera(
  d: DatosEntrega,
  e: EjercicioEntrega,
  sha: string,
): string {
  return [
    INICIO,
    `# guía: ${limpio(d.guia.nombre)} (${limpio(d.banco)}/${limpio(d.guia.id)})`,
    `# ejercicio: ${limpio(e.titulo)} (${limpio(e.id)})`,
    `# alumno: ${limpio(d.alumno.nombre)} · legajo: ${limpio(d.alumno.legajo)}`,
    `# fecha: ${d.fecha.toISOString()}`,
    `# sha256: ${sha}`,
    FIN,
    "",
  ].join("\n");
}

/** La cabecera y el código de un `.py` entregado (sin cabecera: null y el texto entero). */
export function separarCabecera(texto: string): {
  cabecera: Record<string, string> | null;
  codigo: string;
} {
  if (!texto.startsWith(INICIO + "\n"))
    return { cabecera: null, codigo: texto };
  const fin = texto.indexOf("\n" + FIN + "\n");
  if (fin < 0) return { cabecera: null, codigo: texto };
  const campos: Record<string, string> = {};
  for (const l of texto.slice(INICIO.length + 1, fin).split("\n")) {
    const m = /^# ([^:]+): (.*)$/.exec(l);
    if (m) campos[m[1]!] = m[2]!;
  }
  return { cabecera: campos, codigo: texto.slice(fin + FIN.length + 2) };
}

/** El estado de un ejercicio en la entrega (las marcas de la guía, sin ✉). */
function estadoDe(e: EjercicioEntrega, sha: string | null): Estado {
  if (e.codigo === null || e.codigo === e.inicial) return "nuevo";
  const p = e.probado;
  return p && p.total > 0 && p.bien === p.total && p.sha256 === sha
    ? "bien"
    : "empezado";
}

/** Los módulos que importa un código Python, por nombre (sin mirar si existen). */
export function modulosImportados(codigo: string): string[] {
  const out = new Set<string>();
  for (const m of codigo.matchAll(/^[ \t]*(?:from[ \t]+([A-Za-z_]\w*)[ \t]+import\b|import[ \t]+([^#\n;]+))/gm)) {
    if (m[1]) out.add(m[1]);
    // `import a, b.c as d`: la raíz de cada uno.
    else for (const parte of m[2]!.split(",")) {
      const raiz = /^\s*([A-Za-z_]\w*)/.exec(parte)?.[1];
      if (raiz) out.add(raiz);
    }
  }
  return [...out];
}

/**
 * M22: los archivos del proyecto que importa `codigo`, también los que
 * importan esos, en el orden en que aparecen. `proyecto` va del nombre del
 * archivo a su texto; `propio` es el del ejercicio, que no se cuenta.
 */
export function importados(
  codigo: string,
  proyecto: ReadonlyMap<string, string>,
  propio?: string,
): { nombre: string; texto: string }[] {
  const out: { nombre: string; texto: string }[] = [];
  const vistos = new Set(propio ? [propio] : []);
  const pendientes = [codigo];
  while (pendientes.length) {
    for (const mod of modulosImportados(pendientes.shift()!)) {
      const nombre = `${mod}.py`;
      const texto = proyecto.get(nombre);
      if (texto === undefined || vistos.has(nombre)) continue;
      vistos.add(nombre);
      out.push({ nombre, texto });
      pendientes.push(texto);
    }
  }
  return out;
}

/** Lo que va en `entrega.json`, y el texto de cada `.py`. */
export async function armarEntrega(
  d: DatosEntrega,
): Promise<{
  json: EntregaJson;
  archivos: { nombre: string; texto: string }[];
}> {
  const archivos: { nombre: string; texto: string }[] = [];
  const ejercicios: EjercicioJson[] = [];
  // M22: los nombres de los ejercicios mandan: un archivo importado con el mismo nombre no entra.
  const deEjercicios = new Set(
    d.ejercicios.flatMap((e) => (e.codigo === null ? [] : [`${slug(e.id)}.py`])),
  );
  const importadosEnZip = new Set<string>();
  for (const e of d.ejercicios) {
    const sha = e.codigo === null ? null : await sha256(e.codigo);
    const archivo = e.codigo === null ? null : `${slug(e.id)}.py`;
    if (archivo && sha !== null)
      archivos.push({ nombre: archivo, texto: cabecera(d, e, sha) + e.codigo });
    const importa = archivo
      ? (e.importa ?? []).filter((f) => !deEjercicios.has(f.nombre))
      : [];
    for (const f of importa)
      if (!importadosEnZip.has(f.nombre)) {
        importadosEnZip.add(f.nombre);
        archivos.push(f);
      }
    const p = e.probado;
    ejercicios.push({
      id: e.id,
      titulo: e.titulo,
      archivo,
      estado: estadoDe(e, sha),
      sha256: sha,
      pistas: e.pistas,
      ...(importa.length ? { importa: importa.map((f) => f.nombre) } : {}),
      pruebas: p
        ? {
            bien: p.bien,
            total: p.total,
            fecha: new Date(p.fecha).toISOString(),
            al_dia: p.sha256 === sha,
            veredictos: p.veredictos,
          }
        : null,
    });
  }
  const json: EntregaJson = {
    formato: FORMATO,
    generador: "hijitus",
    banco: d.banco,
    guia: d.guia,
    alumno: {
      nombre: limpio(d.alumno.nombre),
      legajo: limpio(d.alumno.legajo),
    },
    fecha: d.fecha.toISOString(),
    ejercicios,
  };
  return { json, archivos };
}

/** Avisos antes de entregar (se puede entregar igual). */
export function avisos(j: EntregaJson): string[] {
  const out: string[] = [];
  const sin = j.ejercicios.filter((e) => e.estado === "nuevo");
  if (sin.length)
    out.push(
      `${sin.length === 1 ? "Un ejercicio no tiene" : `${sin.length} ejercicios no tienen`} código tuyo: ${sin.map((e) => e.titulo).join(", ")}.`,
    );
  const rojos = j.ejercicios.filter(
    (e) =>
      e.estado !== "nuevo" &&
      e.pruebas?.al_dia &&
      e.pruebas.bien < e.pruebas.total,
  );
  if (rojos.length)
    out.push(
      `${rojos.length === 1 ? "Un ejercicio no pasa" : `${rojos.length} ejercicios no pasan`} todas las pruebas: ${rojos.map((e) => e.titulo).join(", ")}.`,
    );
  const sinProbar = j.ejercicios.filter(
    (e) => e.estado === "empezado" && !e.pruebas?.al_dia,
  );
  if (sinProbar.length)
    out.push(
      `${sinProbar.length === 1 ? "Un ejercicio no se probó" : `${sinProbar.length} ejercicios no se probaron`} con su código de ahora: ${sinProbar.map((e) => e.titulo).join(", ")}.`,
    );
  return out;
}

const celda = (s: string) => s.replace(/\|/g, "\\|");

export function resumen(j: EntregaJson): string {
  const filas = j.ejercicios.map((e) => {
    const pr = e.pruebas
      ? `${e.pruebas.bien}/${e.pruebas.total}${e.pruebas.al_dia ? "" : " (de otra versión)"}`
      : "—";
    return `| ${MARCAS[e.estado].marca} | ${celda(e.titulo)} | ${e.archivo ?? "(sin código)"} | ${pr} | ${e.pistas} |`;
  });
  const n = (k: Estado) => j.ejercicios.filter((e) => e.estado === k).length;
  return [
    `# Entrega: ${j.guia.nombre}`,
    "",
    `- **Alumno:** ${j.alumno.nombre}`,
    `- **Legajo:** ${j.alumno.legajo}`,
    `- **Fecha:** ${j.fecha}`,
    `- **Banco:** ${j.banco} · guía \`${j.guia.id}\``,
    `- **Ejercicios:** ${j.ejercicios.length} (${n("bien")} pasan todas las pruebas, ${n("empezado")} con código, ${n("nuevo")} sin empezar)`,
    "",
    "| | Ejercicio | Archivo | Pruebas | Pistas vistas |",
    "|:-:|:--|:--|:-:|:-:|",
    ...filas,
    "",
    "Cada `.py` empieza con una cabecera de comentario con el `sha256` del código que le sigue.",
    "",
  ].join("\n");
}
