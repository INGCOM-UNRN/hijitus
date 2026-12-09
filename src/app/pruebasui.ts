/**
 * El editor del YAML de pruebas de un programa (deckard-python §3.5), en el
 * panel Pruebas. Es un CodeMirror aparte del editor de Python: no sincroniza
 * con los bloques ni entra en el historial del programa. El texto se guarda
 * en el archivo del proyecto (`FileEntry.pruebas`).
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { yaml } from '@codemirror/lang-yaml';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { EJEMPLO_PRUEBAS } from './pruebas.js';

export class PruebasEditor {
  readonly view: EditorView;
  private readonly theme = new Compartment();
  /** Cambios hechos por `setText` (otro archivo): no se avisan. */
  private quiet = false;

  constructor(parent: HTMLElement, onChange: (texto: string) => void, theme: Extension) {
    this.view = new EditorView({
      parent,
      state: this.state('', theme),
      dispatch: (tr) => {
        this.view.update([tr]);
        if (tr.docChanged && !this.quiet) onChange(this.view.state.doc.toString());
      },
    });
  }

  private state(doc: string, theme: Extension): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        yaml(),
        placeholder(EJEMPLO_PRUEBAS),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Pruebas de este programa, en YAML' }),
        this.theme.of(theme),
      ],
    });
  }

  /** El texto de otro archivo: historial nuevo, sin avisar el cambio. */
  setText(texto: string, theme: Extension) {
    this.quiet = true;
    try {
      this.view.setState(this.state(texto, theme));
    } finally {
      this.quiet = false;
    }
  }

  /** Reemplaza el texto como una edición (se puede deshacer). */
  replace(texto: string) {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: texto } });
  }

  setTheme(theme: Extension) {
    this.view.dispatch({ effects: this.theme.reconfigure(theme) });
  }
}
