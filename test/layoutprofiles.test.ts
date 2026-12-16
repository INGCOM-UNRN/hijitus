import { describe, expect, it } from 'vitest';
import { movePanel, panelsOf, parseLayout, type Node } from '../src/app/docklayout.js';
import { ALL_PANELS, detectLayoutProfile, getLayoutProfile, LAYOUT_PROFILES } from '../src/app/layoutprofiles.js';

function sizesOk(n: Node): boolean {
  if (n.kind === 'group') return n.panels.length > 0 && n.panels.includes(n.active);
  const sum = n.sizes.reduce((a, b) => a + b, 0);
  return Math.abs(sum - 1) < 1e-9 && n.children.length === n.sizes.length && n.children.every(sizesOk);
}

describe('perfiles de layout de ventanas', () => {
  it('cada perfil incluye exactamente todos los paneles sin duplicados y con tamaños válidos', () => {
    const expected = [...ALL_PANELS].sort();
    for (const p of LAYOUT_PROFILES) {
      const tree = p.build();
      expect([...panelsOf(tree)].sort(), p.id).toEqual(expected);
      expect(sizesOk(tree), p.id).toBe(true);
      expect(parseLayout(JSON.parse(JSON.stringify(tree)), ALL_PANELS), p.id).not.toBeNull();
    }
  });

  it('detecta cada perfil por su estructura y devuelve null si el usuario lo personaliza', () => {
    for (const p of LAYOUT_PROFILES) {
      expect(detectLayoutProfile(p.build())).toBe(p.id);
    }
    const custom = movePanel(getLayoutProfile('inicial').build(), 'lienzo', 'editor', 'right');
    expect(detectLayoutProfile(custom)).toBeNull();
  });
});
