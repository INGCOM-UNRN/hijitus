/**
 * Plantillas de archivo nuevo (M88).
 * Todas corren sin errores y se convierten en bloques sin nodos opacos
 * (verificado en `test/templates.test.ts`).
 */

export interface Template {
  id: 'vacio' | 'main' | 'lienzo' | 'turtle';
  label: string;
  code: string;
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'vacio',
    label: 'Vacío',
    code: '',
  },
  {
    id: 'main',
    label: 'Con main()',
    code: 'def main():\n    print("Hola")\n\n\nmain()\n',
  },
  {
    id: 'lienzo',
    label: 'Con lienzo (bandera)',
    code: [
      'import lienzo',
      '',
      'lienzo.rect(0, 0, 400, 100, "#75AADB", relleno=True)',
      'lienzo.rect(0, 100, 400, 100, "white", relleno=True)',
      'lienzo.rect(0, 200, 400, 100, "#75AADB", relleno=True)',
      'lienzo.circulo(200, 150, 28, "#FCBF49", relleno=True)',
      '',
    ].join('\n'),
  },
  {
    id: 'turtle',
    label: 'Con turtle',
    code: 'import turtle\n\nfor i in range(4):\n    turtle.forward(100)\n    turtle.right(90)\n',
  },
];

export function templateCode(id: string): string {
  return TEMPLATES.find((t) => t.id === id)?.code ?? '';
}
