/** Mensajes de Blockly en español (M43). */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { MSG_ES } from '../src/blocks/msg-es.js';

const require = createRequire(import.meta.url);
const load = (m: string) => {
  const x = require(m);
  return (x.default ?? x) as Record<string, unknown>;
};
const en = load('blockly/msg/en');
const es = load('blockly/msg/es');

/** Mensajes de los bloques estándar de Blockly, que hijitus no usa (set propio), y nombres propios. */
const UNUSED =
  /^(LOGIC|MATH|TEXT|LISTS|COLOUR|PROCEDURES|CONTROLS|VARIABLES|PROCEDURE|INPUT_LABEL_(LISTS|LOOP|MATH|TEXT|PROCEDURE|COLOUR|VARIABLE|NUMBER)|FIELD_BITMAP|ARIA_TYPE_FIELD_(BITMAP|GRID|DATE|COLOUR|ANGLE)|ARIA_LABEL_FIELD_ANGLE|.*BACKPACK|CHROME_OS|LINUX|MAC_OS|WINDOWS|ORDINAL_NUMBER_SUFFIX|.*_HUE)/;

describe('mensajes de Blockly en español', () => {
  it('todo mensaje que usa hijitus está traducido', () => {
    const missing = Object.keys(en).filter(
      (k) => typeof en[k] === 'string' && (es[k] === undefined || es[k] === en[k]) && !UNUSED.test(k) && !(k in MSG_ES),
    );
    expect(missing).toEqual([]);
  });

  it('cada traducción existe en Blockly y conserva sus %n', () => {
    for (const [k, v] of Object.entries(MSG_ES)) {
      expect(typeof en[k], k).toBe('string');
      const ph = (s: string) => (s.match(/%\d/g) ?? []).sort();
      expect(ph(v), k).toEqual(ph(en[k] as string));
    }
  });
});
