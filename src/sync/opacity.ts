/**
 * Por qué un fragmento quedó opaco (mejora M05): el bloque opaco lo muestra
 * en su tooltip, y `tools/opacos.mjs` agrupa el corpus por motivo (M04).
 *
 * Los motivos específicos los pone `toBlocks` en el lugar donde rechaza la
 * construcción (`fail('…')`), así no se separan de la regla. Este módulo da
 * el motivo genérico cuando el tipo de nodo no tiene bloque en absoluto.
 */
import type { Node } from 'web-tree-sitter';

/** Construcciones sin bloque, por tipo de nodo de Tree-sitter. */
const SIN_BLOQUE: Record<string, string> = {
  // Sentencias
  class_definition: 'esta forma de `class` no tiene bloque',
  with_statement: '`with` no tiene bloque',
  decorated_definition: 'los decoradores (`@…`) no tienen bloque',
  match_statement: '`match` no tiene bloque',
  global_statement: '`global` no tiene bloque',
  nonlocal_statement: '`nonlocal` no tiene bloque',
  assert_statement: '`assert` no tiene bloque',
  delete_statement: '`del` no tiene bloque',
  raise_statement: '`raise` no tiene bloque',
  import_from_statement: '`from … import` no tiene bloque',
  future_import_statement: '`from __future__ import` no tiene bloque',
  type_alias_statement: '`type` no tiene bloque',
  exec_statement: '`exec` no tiene bloque',
  print_statement: '`print` sin paréntesis es de Python 2',
  // Expresiones
  lambda: '`lambda` no tiene bloque',
  list_comprehension: 'las listas por comprensión no tienen bloque',
  set_comprehension: 'los conjuntos por comprensión no tienen bloque',
  dictionary_comprehension: 'los diccionarios por comprensión no tienen bloque',
  generator_expression: 'las expresiones generadoras no tienen bloque',
  set: 'los conjuntos (`{a, b}`) no tienen bloque',
  tuple: 'una tupla solo tiene bloque como valor de una asignación o de un `return`',
  named_expression: 'el operador `:=` no tiene bloque',
  await: '`await` no tiene bloque',
  yield: '`yield` no tiene bloque',
  concatenated_string: 'los strings pegados (`"a" "b"`) no tienen bloque',
  ellipsis: '`...` no tiene bloque',
  list_splat: 'los argumentos con `*` no tienen bloque',
  dictionary_splat: 'los argumentos con `**` no tienen bloque',
  parenthesized_list_splat: 'los argumentos con `*` no tienen bloque',
  slice: 'el slice solo tiene bloque adentro de un subíndice',
  keyword_argument: 'un argumento por nombre solo tiene bloque adentro de una llamada',
  expression_list: 'una tupla solo tiene bloque como valor de una asignación o de un `return`',
};

/** Texto corto de un nodo para un mensaje (una línea, como mucho 30 caracteres). */
export function snippet(n: Node): string {
  const t = n.text.split('\n')[0]!.trim();
  return t.length > 30 ? `${t.slice(0, 29)}…` : t;
}

/** Motivo genérico de que `n` no tenga bloque. Nunca vacío. */
export function genericReason(n: Node): string {
  if (n.type === 'ERROR' || n.hasError || n.isMissing) return 'tiene un error de sintaxis';
  const own = SIN_BLOQUE[n.type];
  if (own) return own;
  // Una sentencia de expresión: el motivo es el de su expresión.
  if (n.type === 'expression_statement') {
    const kids = n.namedChildren.filter((c) => c.type !== 'comment');
    if (kids.length === 1) return genericReason(kids[0]!);
    return 'varias expresiones separadas por coma no tienen bloque';
  }
  return `\`${snippet(n)}\` no tiene bloque`;
}
