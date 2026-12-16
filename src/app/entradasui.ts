/**
 * Entradas guardadas (M76): una lista de entradas con nombre por archivo
 * para la entrada precargada. Se guardan en el `FileEntry` del proyecto y
 * viajan en su zip (`<programa>.entradas.json`).
 */
import { activeFile, MAX_ENTRADA_NOMBRE, removeEntrada, saveEntrada, updateFile } from './project.js';
import { askText } from './dialogs.js';
import { updateWorkspace, workspace } from './files.js';

const select = document.getElementById('preload-saved') as HTMLSelectElement;
const saveBtn = document.getElementById('preload-save') as HTMLButtonElement;
const deleteBtn = document.getElementById('preload-delete') as HTMLButtonElement;
const area = document.getElementById('preload') as HTMLTextAreaElement;

/** Vuelve a armar la lista con las entradas del archivo que se ve; `pick`, la que queda elegida. */
export function refreshEntradas(pick = '') {
  const list = activeFile(workspace).entradas ?? [];
  const first = document.createElement('option');
  first.value = '';
  first.textContent = list.length ? 'Entradas guardadas…' : 'Sin entradas guardadas';
  select.replaceChildren(
    first,
    ...list.map((e) => {
      const o = document.createElement('option');
      o.value = e.nombre;
      o.textContent = e.nombre;
      return o;
    }),
  );
  select.value = list.some((e) => e.nombre === pick) ? pick : '';
  select.disabled = !list.length;
  deleteBtn.disabled = !select.value;
}

async function saveCurrent() {
  const f = activeFile(workspace);
  const n = (f.entradas?.length ?? 0) + 1;
  const nombre = await askText('Guardar la entrada precargada', 'Nombre', select.value || `entrada ${n}`, (v) =>
    !v ? 'Escribí un nombre.' : v.length > MAX_ENTRADA_NOMBRE ? `El nombre puede tener hasta ${MAX_ENTRADA_NOMBRE} caracteres.` : null, true);
  if (nombre === null) return;
  updateWorkspace(updateFile(workspace, f.clave, (x) => saveEntrada(x, nombre, area.value)));
  refreshEntradas(nombre);
}

export function initEntradas() {
  select.addEventListener('change', () => {
    const e = activeFile(workspace).entradas?.find((x) => x.nombre === select.value);
    if (e) area.value = e.texto;
    deleteBtn.disabled = !select.value;
  });
  saveBtn.addEventListener('click', () => void saveCurrent());
  deleteBtn.addEventListener('click', () => {
    const nombre = select.value;
    if (!nombre) return;
    updateWorkspace(updateFile(workspace, workspace.activo, (x) => removeEntrada(x, nombre)));
    refreshEntradas();
  });
  refreshEntradas();
}
