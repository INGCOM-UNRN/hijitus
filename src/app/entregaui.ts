/**
 * Entregar la guía (M17; docs/banco-ejercicios.md §6): el diálogo y el zip
 * para la tarea del campus. El formato del zip está en `entrega.ts`.
 */
import { ask, el, showDialog } from './dialogs.js';
import { safeHref, splitFrontMatter } from './markdown.js';
import { findGuide, guideExercises, MARCAS, type Catalogo } from './catalog.js';
import {
  armarEntrega,
  avisos,
  errorAlumno,
  importados,
  limpio,
  nombreZip,
  resumen,
  type Alumno,
  type DatosEntrega,
  type EjercicioEntrega,
} from './entrega.js';
import { findExercise } from './project.js';
import { makeZip } from './zip.js';
import { busy, downloadBlob, fileMeta, fileText, updateWorkspace, workspace } from './files.js';
import { consigna } from './consignaui.js';
import { ensureCatalog, refreshGuide } from './guias.js';

// ------------------------------------------------------------------ entregar la guía (§6)

/** El nombre y el legajo se recuerdan en este navegador (solo viajan en el zip). */
const ALUMNO_KEY = 'hijitus-alumno';

function savedAlumno(): Alumno {
  try {
    const o = JSON.parse(localStorage.getItem(ALUMNO_KEY) ?? '{}') as Record<string, unknown>;
    return { nombre: typeof o.nombre === 'string' ? o.nombre : '', legajo: typeof o.legajo === 'string' ? o.legajo : '' };
  } catch {
    return { nombre: '', legajo: '' };
  }
}

/** La dirección de la entrega: el `entrega:` de la consigna (§4.3), primero la del archivo abierto. */
function entregaUrl(): string | null {
  // La del archivo abierto está en `consigna`; las demás, en `fileMeta`.
  const textos = [consigna, ...workspace.archivos.map((f) => fileMeta.get(f.clave)?.consigna)];
  for (const md of textos) {
    const u = md ? splitFrontMatter(md).meta.entrega : undefined;
    const href = u ? safeHref(u) : null;
    if (href) return href;
  }
  return null;
}

function entregaLink(href: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.id = 'ir-a-la-entrega';
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = 'Ir a la entrega';
  return a;
}

/** Los ejercicios de la guía (los que se resuelven en hijitus) con el código del proyecto. */
async function datosEntrega(alumno: Alumno): Promise<DatosEntrega | string> {
  const b = workspace.banco;
  const gi = workspace.guia;
  if (!b || !gi) return 'Este proyecto no es el de una guía: abrí una desde Archivo › Guías….';
  let cat: Catalogo;
  try {
    cat = await ensureCatalog(b.raiz);
  } catch (e) {
    return `No se pudo cargar el catálogo del banco: ${(e as Error).message}.`;
  }
  const g = findGuide(cat, gi.id);
  if (!g) return 'La guía ya no está en el catálogo del banco.';
  const ejercicios: EjercicioEntrega[] = [];
  // M22: el texto de cada .py del proyecto, para sumar los que importa cada ejercicio.
  const proyecto = new Map<string, string>();
  for (const f of workspace.archivos) if (f.nombre.endsWith('.py')) proyecto.set(f.nombre, await fileText(f));
  for (const e of guideExercises(cat, g)) {
    if (!e.hijitus) continue;
    const f = findExercise(workspace, cat.banco, e.id);
    const ej = f?.ejercicio;
    const codigo = f ? await fileText(f) : null;
    const importa = codigo === null || !f ? [] : importados(codigo, proyecto, f.nombre);
    ejercicios.push({
      id: e.id,
      titulo: e.titulo,
      codigo,
      ...(importa.length ? { importa } : {}),
      inicial: ej?.inicial ?? '',
      pistas: ej?.pistas ?? 0,
      ...(ej?.probado ? { probado: ej.probado } : {}),
    });
  }
  return { banco: cat.banco, guia: { id: g.id, nombre: g.nombre }, alumno, fecha: new Date(), ejercicios };
}

/** Archivo › Entregar la guía… (§6): el diálogo y el zip para la tarea del campus. */
export async function entregarGuia() {
  if (busy()) return;
  const pre = await datosEntrega(savedAlumno());
  if (typeof pre === 'string') {
    showDialog('Entregar la guía', [el('p', pre)]);
    return;
  }
  const { json } = await armarEntrega(pre);
  const lista = el('ul', undefined, 'entrega-lista');
  for (const e of json.ejercicios) {
    const li = el('li');
    const marca = el('span', MARCAS[e.estado].marca, 'marca');
    marca.setAttribute('aria-hidden', 'true');
    const pr = e.pruebas ? ` — pruebas: ${e.pruebas.bien} de ${e.pruebas.total}${e.pruebas.al_dia ? '' : ' (de otra versión del código)'}` : '';
    li.append(marca, el('span', `${e.titulo}`), el('span', ` (${MARCAS[e.estado].texto})${pr}`, 'entrega-detalle'));
    lista.append(li);
  }
  const body: Node[] = [el('p', `Se descarga un .zip con tu código de cada ejercicio, para subirlo a la tarea del campus.`), lista];
  const av = avisos(json);
  if (av.length) {
    const ul = el('ul', undefined, 'entrega-avisos');
    for (const a of av) ul.append(el('li', a));
    body.push(el('p', 'Podés entregar igual, pero fijate:', 'entrega-avisos-titulo'), ul);
  }
  const campo = (id: string, label: string, value: string, autocomplete: string) => {
    const l = el('label', label);
    const i = el('input');
    i.id = id;
    i.value = value;
    i.setAttribute('autocomplete', autocomplete);
    i.setAttribute('aria-required', 'true');
    l.append(i);
    return { l, i };
  };
  const nombre = campo('entrega-nombre', 'Nombre y apellido', pre.alumno.nombre, 'name');
  const legajo = campo('entrega-legajo', 'Legajo', pre.alumno.legajo, 'off');
  const campos = el('div', undefined, 'entrega-campos');
  campos.append(nombre.l, legajo.l);
  body.push(campos, el('p', 'El nombre y el legajo se recuerdan en este navegador y van solo dentro del zip.', 'entrega-nota'));
  setTimeout(() => (pre.alumno.nombre ? legajo.i : nombre.i).focus());
  const ok = await ask(`Entregar la guía «${pre.guia.nombre}»`, body, 'Descargar la entrega', () => errorAlumno({ nombre: nombre.i.value, legajo: legajo.i.value }));
  if (!ok) return;
  const alumno = { nombre: limpio(nombre.i.value), legajo: limpio(legajo.i.value) };
  try {
    localStorage.setItem(ALUMNO_KEY, JSON.stringify(alumno));
  } catch {
    // Sin espacio: se vuelve a pedir la próxima vez.
  }
  const fecha = new Date();
  const { json: j, archivos } = await armarEntrega({ ...pre, alumno, fecha });
  const enc = new TextEncoder();
  const zip = await makeZip([
    ...archivos.map((a) => ({ nombre: a.nombre, datos: enc.encode(a.texto), fecha })),
    { nombre: 'resumen.md', datos: enc.encode(resumen(j)), fecha },
    { nombre: 'entrega.json', datos: enc.encode(JSON.stringify(j, null, 2) + '\n'), fecha },
  ]);
  const name = nombreZip(j.guia.id, alumno.legajo);
  downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), name);
  updateWorkspace({ ...workspace, entrega: { fecha: fecha.getTime(), sha256: Object.fromEntries(j.ejercicios.flatMap((e) => (e.sha256 ? [[e.id, e.sha256]] : []))) } });
  void refreshGuide();
  const fin: Node[] = [el('p', `Se descargó ${name}. Subilo a la tarea del campus: la entrega es ese archivo.`)];
  const url = entregaUrl();
  if (url) {
    const p = el('p');
    p.append(entregaLink(url));
    fin.push(p);
  } else fin.push(el('p', 'La consigna no dice dónde se entrega: seguí el enlace que te dio la cátedra.'));
  showDialog('Entrega lista', fin);
}

/** Al pie de la guía: entregar, y cuándo fue la última entrega. */
export function entregaFooter(): HTMLElement {
  const p = el('p', undefined, 'guia-entrega');
  const btn = el('button', 'Entregar la guía…');
  btn.type = 'button';
  btn.id = 'entregar-guia';
  btn.addEventListener('click', () => void entregarGuia());
  p.append(btn);
  if (workspace.entrega) p.append(el('span', ` ✉ Última entrega: ${new Date(workspace.entrega.fecha).toLocaleString('es-AR')}.`, 'guia-entregada'));
  const url = entregaUrl();
  if (url) p.append(' ', entregaLink(url));
  return p;
}
