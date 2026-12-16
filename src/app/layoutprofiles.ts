/**
 * Perfiles predefinidos de disposición de ventanas para el Dock.
 *
 * Ayudan al principiante a alternar rápido entre modos de trabajo (inicial,
 * estudiar con el apunte, practicar ejercicios, depurar, solo código) sin
 * tener que arrastrar pestañas a mano. Es puro (sin DOM): se prueba en Node.
 */
import { group, split, type Node, type PanelId } from './docklayout.js';

export type LayoutProfileId = 'inicial' | 'estudiar' | 'practicar' | 'depurar' | 'solo-codigo';

export interface LayoutProfile {
  id: LayoutProfileId;
  label: string;
  shortcut: string;
  description: string;
  build: () => Node;
}

/** Todos los paneles registrados en hijitus (orden de referencia). */
export const ALL_PANELS: readonly PanelId[] = [
  'editor',
  'bloques',
  'terminal',
  'apunte',
  'guia',
  'consigna',
  'casos',
  'vars',
  'lienzo',
  'esquema',
  'historial',
];

export const LAYOUT_PROFILES: readonly LayoutProfile[] = [
  {
    id: 'inicial',
    label: 'Perfil: Inicial (bloques + código)',
    shortcut: 'Alt+1',
    description: 'Código y bloques arriba; terminal y variables abajo',
    build: () =>
      split(
        'col',
        [
          split('row', [group(['editor']), group(['bloques'])], [0.4, 0.6]),
          split(
            'row',
            [group(['terminal']), group(['apunte', 'guia', 'consigna', 'casos', 'vars', 'lienzo', 'esquema', 'historial'], 'vars')],
            [0.4, 0.6],
          ),
        ],
        [0.72, 0.28],
      ),
  },
  {
    id: 'estudiar',
    label: 'Perfil: Estudiar con el apunte',
    shortcut: 'Alt+2',
    description: 'Apunte a la izquierda; código y terminal a la derecha',
    build: () =>
      split(
        'row',
        [
          group(['apunte', 'guia', 'consigna'], 'apunte'),
          split(
            'col',
            [
              group(['editor', 'bloques'], 'editor'),
              split('row', [group(['terminal']), group(['vars', 'casos', 'lienzo', 'esquema', 'historial'], 'vars')], [0.55, 0.45]),
            ],
            [0.65, 0.35],
          ),
        ],
        [0.45, 0.55],
      ),
  },
  {
    id: 'practicar',
    label: 'Perfil: Practicar ejercicios',
    shortcut: 'Alt+3',
    description: 'Consigna a la izquierda; código, bloques y pruebas a la derecha',
    build: () =>
      split(
        'row',
        [
          group(['consigna', 'guia', 'apunte'], 'consigna'),
          split(
            'col',
            [
              split('row', [group(['editor']), group(['bloques'])], [0.5, 0.5]),
              split('row', [group(['terminal']), group(['casos', 'vars', 'lienzo', 'esquema', 'historial'], 'casos')], [0.5, 0.5]),
            ],
            [0.68, 0.32],
          ),
        ],
        [0.36, 0.64],
      ),
  },
  {
    id: 'depurar',
    label: 'Perfil: Depurar paso a paso',
    shortcut: 'Alt+4',
    description: 'Código y variables/memoria arriba; terminal y bloques abajo',
    build: () =>
      split(
        'col',
        [
          split('row', [group(['editor']), group(['vars', 'esquema', 'historial'], 'vars')], [0.55, 0.45]),
          split('row', [group(['terminal']), group(['bloques', 'apunte', 'guia', 'consigna', 'casos', 'lienzo'], 'bloques')], [0.5, 0.5]),
        ],
        [0.65, 0.35],
      ),
  },
  {
    id: 'solo-codigo',
    label: 'Perfil: Solo código y terminal',
    shortcut: 'Alt+5',
    description: 'Editor a todo lo ancho arriba; terminal y variables abajo',
    build: () =>
      split(
        'col',
        [
          group(['editor', 'bloques', 'apunte', 'guia', 'consigna', 'esquema', 'historial'], 'editor'),
          split('row', [group(['terminal']), group(['vars', 'casos', 'lienzo'], 'vars')], [0.6, 0.4]),
        ],
        [0.72, 0.28],
      ),
  },
];

export function getLayoutProfile(id: LayoutProfileId): LayoutProfile {
  return LAYOUT_PROFILES.find((p) => p.id === id) ?? LAYOUT_PROFILES[0]!;
}

/** Firma estructural (direcciones y conjunto de paneles por grupo, sin depender de tamaños ni pestaña activa). */
function structureSignature(n: Node): string {
  if (n.kind === 'group') return `G(${[...n.panels].sort().join(',')})`;
  return `S(${n.dir}:${n.children.map(structureSignature).join(';')})`;
}

const PROFILE_SIGNATURES = new Map<string, LayoutProfileId>(
  LAYOUT_PROFILES.map((p) => [structureSignature(p.build()), p.id]),
);

/** Identifica a qué perfil corresponde un layout actual, o `null` si fue personalizado. */
export function detectLayoutProfile(node: Node): LayoutProfileId | null {
  return PROFILE_SIGNATURES.get(structureSignature(node)) ?? null;
}
