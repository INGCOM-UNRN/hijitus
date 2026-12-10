/**
 * Ruedas de Python que el Worker instala al arrancar, servidas en
 * `<indexURL>wheels/` (ver `vendor/wheels/README.md`): friendly-traceback
 * (errores en español) y snoop, con sus dependencias.
 */
export const WHEELS = [
  'asttokens-3.0.2-py3-none-any.whl',
  'cheap_repr-0.5.2-py2.py3-none-any.whl',
  'executing-2.3.0-py3-none-any.whl',
  'friendly_traceback-0.7.61-py3-none-any.whl',
  'pure_eval-0.2.4-py3-none-any.whl',
  'pygments-2.21.0-py3-none-any.whl',
  'six-1.17.0-py2.py3-none-any.whl',
  'snoop-0.6.1-py3-none-any.whl',
  'stack_data-0.6.3-py3-none-any.whl',
] as const;
