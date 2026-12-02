/**
 * Python para CodeMirror (resaltado, sangría, plegado, autocompletado), con
 * el parser de Lezer configurado para reparsear rápido (SPEC §6.1).
 *
 * Lezer empaqueta los nodos chicos en `TreeBuffer`s de hasta 1024 nodos, y
 * al reparsear solo reutiliza árboles, no el interior de un buffer: en un
 * programa con muchas sentencias cortas a nivel de módulo, una edición de un
 * carácter volvía a parsear casi todo el archivo dentro del `dispatch`. Con
 * buffers de 128 nodos, una edición cuesta de 5 a 14 veces menos y el parseo
 * completo, lo mismo.
 */
import { globalCompletion, localCompletionSource, pythonLanguage } from '@codemirror/lang-python';
import { LanguageSupport } from '@codemirror/language';

export const PY_BUFFER_LENGTH = 128;

const language = pythonLanguage.configure({ bufferLength: PY_BUFFER_LENGTH });

/** Igual que `python()` de `@codemirror/lang-python`, con el parser rápido. */
export function python(): LanguageSupport {
  return new LanguageSupport(language, [
    language.data.of({ autocomplete: localCompletionSource }),
    language.data.of({ autocomplete: globalCompletion }),
  ]);
}
