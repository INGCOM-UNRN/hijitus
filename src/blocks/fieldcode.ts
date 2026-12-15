/**
 * Campo de código para los bloques opacos (SPEC §1.3): el texto se ve con
 * resaltado de sintaxis dentro del bloque y se edita en un mini editor de
 * CodeMirror con Python. Si el texto editado entra en el subconjunto, la
 * sincronización lo convierte en bloques normales.
 */
import * as Blockly from 'blockly/core';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { python } from '../app/pylang';
import { basicSetup } from 'codemirror';
import { accessibleDark } from '../app/darktheme.js';
import { tokenizeLine } from './pytokens.js';

const LINE_HEIGHT = 16;
const PAD = 6;
const FONT = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(s: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return s.length * 7.2;
  measureCtx.font = FONT;
  return measureCtx.measureText(s).width;
}

export class FieldCode extends Blockly.Field<string> {
  override EDITABLE = true;
  override SERIALIZABLE = true;
  private editor: EditorView | null = null;
  private original = '';

  constructor(value = '') {
    super(value);
  }

  protected override doClassValidation_(v?: unknown): string | null {
    return typeof v === 'string' ? v : null;
  }

  protected override render_() {
    const text = this.textElement_;
    if (!text) return;
    while (text.firstChild) text.removeChild(text.firstChild);
    text.setAttribute('class', 'blocklyText hijitus-code');
    const lines = (this.getValue() ?? '').split('\n');
    let open: string | null = null;
    let width = 20;
    lines.forEach((line, n) => {
      const row = Blockly.utils.dom.createSvgElement('tspan', { x: PAD, y: PAD + LINE_HEIGHT * (n + 0.75) }, text);
      const r = tokenizeLine(line, open);
      open = r.open;
      for (const [kind, s] of r.tokens) {
        const t = Blockly.utils.dom.createSvgElement('tspan', { class: `hz-${kind}` }, row);
        t.textContent = s;
      }
      if (!line) row.textContent = ' ';
      width = Math.max(width, textWidth(line));
    });
    this.size_ = new Blockly.utils.Size(width + 2 * PAD, lines.length * LINE_HEIGHT + PAD * 1.5);
    if (this.borderRect_) {
      this.borderRect_.setAttribute('width', String(this.size_.width));
      this.borderRect_.setAttribute('height', String(this.size_.height));
    }
  }

  protected override updateSize_() {
    // El tamaño lo calcula render_ (multilínea).
  }

  protected override showEditor_() {
    const ws = (this.getSourceBlock() as Blockly.BlockSvg).workspace;
    const div = Blockly.WidgetDiv.getDiv();
    if (!div) return;
    this.original = this.getValue() ?? '';
    const host = document.createElement('div');
    host.className = 'hijitus-code-editor';
    div.appendChild(host);
    const dark = document.documentElement.dataset.theme === 'dark';
    const commit = () => Blockly.WidgetDiv.hide();
    this.editor = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: this.original,
        extensions: [
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                commit();
                return true;
              },
            },
            {
              key: 'Escape',
              run: () => {
                this.editor?.dispatch({ changes: { from: 0, to: this.editor.state.doc.length, insert: this.original } });
                commit();
                return true;
              },
            },
          ]),
          basicSetup,
          python(),
          dark ? accessibleDark : [],
          EditorView.domEventHandlers({ blur: () => void setTimeout(commit, 0) }),
        ],
      }),
    });
    Blockly.WidgetDiv.show(this, ws.RTL, () => this.closeEditor(), ws);
    const bbox = this.getScaledBBox();
    Blockly.WidgetDiv.positionWithAnchor(
      ws.getMetrics() as unknown as Blockly.utils.Rect,
      bbox,
      new Blockly.utils.Size(Math.max(360, bbox.right - bbox.left), 160),
      ws.RTL,
    );
    // Posición fija sobre el campo (positionWithAnchor usa coordenadas de página).
    div.style.left = `${bbox.left + window.scrollX}px`;
    div.style.top = `${bbox.top + window.scrollY}px`;
    this.editor.focus();
  }

  private closeEditor() {
    if (!this.editor) return;
    const value = this.editor.state.doc.toString();
    this.editor.destroy();
    this.editor = null;
    if (value !== this.original) this.setValue(value);
  }
}
