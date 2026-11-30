/**
 * Catálogo en español de las excepciones más comunes de primer año
 * (SPEC §4.8). El mensaje original de Python queda visible debajo, para que
 * el alumno aprenda a leerlo.
 */
const CATALOG: Record<string, string> = {
  SyntaxError: 'Python no entiende cómo está escrita esta línea. Revisá que no falten dos puntos, paréntesis o comillas.',
  IndentationError: 'La sangría no es la esperada: después de una línea que termina en «:» el bloque va más adentro, y todas sus líneas a la misma altura.',
  TabError: 'Se mezclan tabulaciones y espacios en la sangría. Usá siempre espacios.',
  NameError: 'Usaste un nombre que Python no conoce todavía: puede estar mal escrito o no haberse asignado antes de esta línea.',
  UnboundLocalError:
    'Dentro de la función usás una variable antes de asignarla. Como la función la asigna en algún lugar, Python la considera local en toda la función, aunque exista una con el mismo nombre afuera.',
  TypeError: 'La operación no se puede hacer con estos tipos de datos, por ejemplo sumar un texto y un número, o llamar a una función con una cantidad de argumentos distinta.',
  ValueError: 'El tipo de dato es correcto pero el valor no sirve, por ejemplo int("hola").',
  IndexError: 'El índice está fuera de la lista: los índices van de 0 a len(lista) - 1.',
  KeyError: 'Esa clave no está en el diccionario. Podés preguntar antes con «clave in diccionario».',
  ZeroDivisionError: 'Se intentó dividir por cero.',
  AttributeError: 'Ese valor no tiene el método o atributo que se pidió (por ejemplo, .append existe en las listas pero no en los textos).',
  RecursionError: 'La función se llama a sí misma demasiadas veces: probablemente falta el caso base o nunca se llega a él.',
  ModuleNotFoundError: 'No existe un módulo con ese nombre. En hijitus se pueden usar math y random.',
  ImportError: 'No se pudo importar lo pedido desde ese módulo.',
  EOFError: 'El programa pidió más datos con input() de los que había disponibles.',
  OverflowError: 'El resultado es demasiado grande para representarlo.',
  AssertionError: 'Una condición de assert resultó falsa.',
};

export function explain(type: string): string | null {
  return CATALOG[type] ?? null;
}
