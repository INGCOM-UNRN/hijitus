/**
 * Ver › Configuración… (M99): toda la configuración del entorno en un diálogo,
 * por secciones (Apariencia, Editor, Ejecución), con exportar e importar. Lo
 * que antes estaba suelto en la barra de herramientas (el tema, el límite de
 * tiempo) está acá; el modo de ejecución se ve también en la barra de estado.
 * La lectura y la validación están en `prefs.ts`.
 */
import { ask, el } from './dialogs.js';
import { exportPrefs, importPrefs, TAMANOS, unitOf, type Prefs } from './prefs.js';
import { onPrefsChange, prefs, setPrefs } from './prefstore.js';
import { setDefaultIndent } from '../sync/generate.js';
import { refreshIndentUnit } from './editor.js';
import { downloadBlob } from './files.js';
import { LIMITES, limite, setLimite } from './limite.js';
import { MODE_TEXT, runner } from './ejecucion.js';
import { proyectorActivo, toggleProyector } from './vista.js';


function select<T extends string>(options: [T, string][], value: T): HTMLSelectElement {
  const s = el('select');
  for (const [v, label] of options) s.append(new Option(label, v, v === value, v === value));
  return s;
}

function checkbox(checked: boolean): HTMLInputElement {
  const c = el('input');
  c.type = 'checkbox';
  c.checked = checked;
  return c;
}

/** Una fila del formulario: el control con su etiqueta (y una aclaración, si hace falta). */
function row(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const l = el('label', undefined, control instanceof HTMLInputElement ? 'pref pref-check' : 'pref');
  const text = el('span', label);
  if (control instanceof HTMLInputElement) l.append(control, text);
  else l.append(text, control);
  if (hint) l.append(el('small', hint));
  return l;
}

export async function showPrefs() {
  const tema = select<Prefs['tema']>(
    [
      ['sistema', 'Como el sistema'],
      ['claro', 'Claro'],
      ['oscuro', 'Oscuro'],
    ],
    prefs().tema,
  );
  tema.id = 'pref-tema';
  const sangria = select<Prefs['sangria']>(
    [
      ['4', '4 espacios'],
      ['2', '2 espacios'],
      ['tab', 'Tabulación'],
    ],
    prefs().sangria,
  );
  sangria.id = 'pref-sangria';
  const precargada = checkbox(prefs().entradaPrecargada);
  precargada.id = 'pref-precargada';
  const memoria = checkbox(prefs().vistaMemoria);
  memoria.id = 'pref-memoria';
  const limpiar = checkbox(prefs().limpiarConsola);
  limpiar.id = 'pref-limpiar';
  const avisos = checkbox(prefs().avisosEstaticos);
  avisos.id = 'pref-avisos-estaticos';
  const tamano = el('select');
  tamano.id = 'pref-tamano';
  const tamanos: number[] = [...TAMANOS];
  if (!tamanos.includes(prefs().tamanoLetra)) tamanos.push(prefs().tamanoLetra);
  for (const t of tamanos.sort((a, b) => a - b)) tamano.append(new Option(`${t} %${t === 100 ? ' (normal)' : ''}`, String(t), false, t === prefs().tamanoLetra));
  const limiteSel = el('select');
  limiteSel.id = 'pref-limite';
  for (const [s, texto] of LIMITES) limiteSel.append(new Option(texto, String(s), false, s === limite()));
  const proyector = checkbox(proyectorActivo());
  proyector.id = 'pref-proyector';

  const form = (): Prefs => ({
    tema: tema.value as Prefs['tema'],
    sangria: sangria.value as Prefs['sangria'],
    entradaPrecargada: precargada.checked,
    vistaMemoria: memoria.checked,
    limpiarConsola: limpiar.checked,
    tamanoLetra: Number(tamano.value),
    avisosEstaticos: avisos.checked,
  });
  const fill = (p: Prefs) => {
    tema.value = p.tema;
    sangria.value = p.sangria;
    precargada.checked = p.entradaPrecargada;
    memoria.checked = p.vistaMemoria;
    limpiar.checked = p.limpiarConsola;
    avisos.checked = p.avisosEstaticos;
    if (![...tamano.options].some((o) => o.value === String(p.tamanoLetra))) tamano.append(new Option(`${p.tamanoLetra} %`, String(p.tamanoLetra)));
    tamano.value = String(p.tamanoLetra);
  };

  const message = el('p', '', 'pref-msg');
  message.setAttribute('role', 'status');
  const exportBtn = el('button', 'Exportar…');
  exportBtn.type = 'button';
  exportBtn.id = 'pref-exportar';
  exportBtn.addEventListener('click', () => {
    downloadBlob(new Blob([exportPrefs(form())], { type: 'application/json' }), 'hijitus-preferencias.json');
  });
  const importInput = el('input');
  importInput.type = 'file';
  importInput.accept = '.json,application/json';
  importInput.hidden = true;
  importInput.id = 'pref-importar-archivo';
  const importBtn = el('button', 'Importar…');
  importBtn.type = 'button';
  importBtn.id = 'pref-importar';
  importBtn.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const f = importInput.files?.[0];
    importInput.value = '';
    if (!f) return;
    // Un archivo inválido no toca nada: ni el formulario ni lo guardado.
    const r = importPrefs(await f.text(), form());
    message.classList.toggle('error', !r.ok);
    if (!r.ok) {
      message.textContent = `No se importó ${f.name}: ${r.error}`;
      return;
    }
    fill(r.prefs);
    message.textContent = `Se cargaron las preferencias de ${f.name}. Se aplican al guardar.`;
  });
  const files = el('div', undefined, 'pref-files');
  files.append(exportBtn, importBtn, importInput);

  const modo = el('p', runner?.env ? MODE_TEXT[runner.env] : 'Python todavía está cargando.', 'pref-modo');
  modo.id = 'pref-modo';

  const body = [
    section('Apariencia', [
      row('Tema', tema),
      row('Tamaño de letra', tamano, 'Del código, los bloques, la terminal y las variables. También con Ctrl+= y Ctrl+-; el zoom del navegador va aparte.'),
      row('Modo proyector', proyector, 'Solo código, bloques y terminal, con alto contraste. Vale hasta que lo saques; no se exporta.'),
    ]),
    section('Editor', [
      row('Sangría de los archivos nuevos', sangria, 'Un archivo que ya tiene bloques sangrados conserva la suya.'),
      row('Avisos estáticos suaves', avisos, 'Subraya variables sin usar, código inalcanzable y nombres que ocultan funciones de Python.'),
    ]),
    section('Ejecución', [
      row('Límite de tiempo', limiteSel, 'Corta un programa que corre sin parar (no cuenta la espera de input() ni las pausas). Vale para esta sesión; no se exporta.'),
      row('Entrada precargada', precargada),
      row('Limpiar la terminal al ejecutar', limpiar),
      row('Vista de memoria en Variables', memoria),
      modo,
    ]),
    files,
    message,
  ];
  if (!(await ask('Configuración', body, 'Guardar'))) return;
  setPrefs(form());
  setLimite(Number(limiteSel.value));
  if (proyector.checked !== proyectorActivo()) toggleProyector();
}

/** Una sección del diálogo, con su título. */
function section(title: string, rows: HTMLElement[]): HTMLElement {
  const f = el('fieldset', undefined, 'pref-section');
  f.append(el('legend', title), ...rows);
  return f;
}

/** La sangría preferida rige el texto que generan los bloques y el editor. */
export function initPrefs() {
  setDefaultIndent(unitOf(prefs().sangria));
  onPrefsChange((p, prev) => {
    if (p.sangria === prev.sangria) return;
    setDefaultIndent(unitOf(p.sangria));
    refreshIndentUnit();
  });
}
