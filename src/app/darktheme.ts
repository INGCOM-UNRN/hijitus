/**
 * Tema oscuro del editor (SPEC §6.2: contraste WCAG AA). Parte de One Dark,
 * cuyos comentarios, números de línea (#7d8799), nombres (#e06c75) y
 * palabras clave (#c678dd) no llegan a 4,5:1 sobre su fondo o sobre la
 * línea activa; acá esos colores están aclarados (lo verifica axe-core en
 * test/e2e/a11y.e2e.test.ts).
 */
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { oneDarkTheme } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { Prec, type Extension } from '@codemirror/state';

const c = {
  chalky: '#e5c07b',
  coral: '#ec8e95',
  cyan: '#56b6c2',
  ivory: '#abb2bf',
  stone: '#a0aabb',
  malibu: '#61afef',
  sage: '#98c379',
  whiskey: '#d19a66',
  violet: '#d396e6',
  invalid: '#ffffff',
};

const highlight = HighlightStyle.define([
  { tag: t.keyword, color: c.violet },
  { tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName], color: c.coral },
  { tag: [t.function(t.variableName), t.labelName], color: c.malibu },
  { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: c.whiskey },
  { tag: [t.definition(t.name), t.separator], color: c.ivory },
  { tag: [t.typeName, t.className, t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace], color: c.chalky },
  { tag: [t.operator, t.operatorKeyword, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: c.cyan },
  { tag: [t.meta, t.comment], color: c.stone },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: c.stone, textDecoration: 'underline' },
  { tag: [t.atom, t.bool, t.special(t.variableName)], color: c.whiskey },
  { tag: [t.processingInstruction, t.string, t.inserted], color: c.sage },
  { tag: t.invalid, color: c.invalid },
]);

const gutters = EditorView.theme(
  {
    '.cm-gutters': { color: c.stone },
    '.cm-activeLineGutter': { color: '#d7dae0' },
  },
  { dark: true },
);

// Prec.highest: si no, la regla de márgenes de One Dark gana.
export const accessibleDark: Extension = [oneDarkTheme, Prec.highest(gutters), syntaxHighlighting(highlight)];
