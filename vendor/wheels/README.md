# Paquetes de Python para el Worker

Ruedas puras (`py3-none-any`) de PyPI que el Worker instala al arrancar
(`src/runtime/wheels.ts`). Se sirven desde el mismo origen, bajo
`pyodide/wheels/`, como el resto de Pyodide (§3.2: con COEP no se puede usar
un CDN), y el Service Worker las cachea.

- **friendly-traceback 0.7.61**: la explicación de los errores en español
  (`src/runtime/amigable.py`). Es la última versión con código: la 0.7.63
  de PyPI es una rueda vacía, sin el paquete.
- **snoop 0.6.1**: `import snoop` y `@snoop` muestran las líneas que corre
  una función y cómo cambian sus variables.
- Sus dependencias: asttokens, executing, pure_eval, stack_data, six,
  cheap_repr y pygments (snoop lo importa siempre, aunque no colorea).

Para actualizarlas:

    python3 -m pip download --only-binary=:all: --python-version 3.14 \
      --implementation py --abi none --platform any -d vendor/wheels \
      friendly-traceback==0.7.61 snoop
    (cd vendor/wheels && sha256sum *.whl > SHA256SUMS)

y actualizá la lista de `src/runtime/wheels.ts` (`test/wheels.test.ts`
verifica que coincidan).
