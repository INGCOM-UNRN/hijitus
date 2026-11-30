# hijitus

IDE web estático para primer año de programación. El alumno escribe **Python real** en texto o en bloques: ambas vistas están sincronizadas y los bloques muestran sintaxis Python (`while`, `for x in range(...)`, `def`), no frases en lenguaje natural. El objetivo es que al terminar el curso pueda escribir Python sin bloques.

La especificación completa está en [`SPEC.md`](SPEC.md).

## Estado

Prototipo de la fase **F0(a)** (SPEC §7.1): round-trip Tree-sitter ↔ bloques propios con reconciliación de IDs.

Ya funciona:

- **Sincronización texto ↔ bloques** sobre el subconjunto de SPEC §1.1. Lo que queda fuera (`try`, clases, comprensiones, f-strings, valores por defecto…) se conserva intacto en un bloque opaco.
- **Edición desde los bloques**: editar campos, mover, borrar y crear bloques produce un único cambio de texto local. El resto del archivo queda byte a byte igual.
- **Deshacer unificado**: Ctrl+Z en cualquiera de las dos vistas usa el historial de CodeMirror.
- **Errores de sintaxis**: se toleran mientras se escribe. Si persisten, los bloques se atenúan y quedan en solo lectura.
- **IDs estables y redibujo incremental**: una edición solo recrea los bloques de las sentencias que cambiaron.
- **Variables por ámbito**: el bloque de variable ofrece solo los nombres visibles en su posición, se puede renombrar en su ámbito, y una asignación dentro de una función que tapa una global muestra un aviso.
- **Borradores**: un bloque de valor suelto o una pila deshabilitada van al texto como líneas `# [borrador] …`. Así todo estado del lienzo tiene un `.py` válido.

- **Persistencia local**: el texto se guarda en IndexedDB a los 2 s sin cambios, con un historial de las últimas 50 versiones. Las posiciones de las pilas del lienzo se guardan aparte, nunca en el `.py`.

- **Abrir y descargar `.py`** desde la cabecera.

Todavía no hay ejecución (Pyodide), depuración ni modos de aislamiento: corresponden a las fases F1 y F2.

## Requisitos

- Node.js 22 o más nuevo.
- `python3` (3.12 o más nuevo) para los tests: CPython es el juez de equivalencia de SPEC §1.2.
- Google Chrome para las pruebas de punta a punta (o la variable `CHROME_PATH`).

## Uso

```sh
npm install
npm run dev          # servidor de desarrollo
npm run build        # chequeo de tipos y build estático en dist/
```

## Tests

```sh
npm test                                   # suite unitaria
npx vitest run test/roundtrip.test.ts      # un archivo
npx vitest run -t "localidad"              # tests por nombre
npm run test:e2e                           # navegador sin interfaz
PBT_CASES=10000 npx vitest run test/property.test.ts   # cantidad de casos de CI
```

La suite verifica las cuatro propiedades del contrato de round-trip (SPEC §1.2) contra CPython:

- sobre el corpus de `test/corpus/`;
- sobre workspaces aleatorios (pruebas basadas en propiedades, con semilla fija);
- sobre mutaciones aleatorias de bloques (borrar, mover, editar, insertar).

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/sync/` | Núcleo de sincronización, sin dependencias de interfaz. Contiene el parser Tree-sitter (`P`), el traductor a bloques (`B`), el generador de texto canónico (`G`), la reconciliación de IDs, los parches y la impresión que reutiliza el texto fuente. |
| `src/blocks/` | El set de bloques propio, la conversión entre el modelo y el JSON de Blockly, y el redibujo incremental. |
| `src/app/` | La página prototipo con CodeMirror 6 y Blockly. |
| `tools/pyequiv.py` | Juez de equivalencia: `ast.dump` más los comentarios de `tokenize`. |
| `test/` | Tests unitarios, el corpus de round-trip y, en `test/e2e/`, las pruebas en navegador. |
| `bugs/` | Reportes de bugs de dependencias, como una divergencia de tree-sitter-python con CPython. |

[`AGENTS.md`](AGENTS.md) detalla la arquitectura, las invariantes que no se rompen y las convenciones de trabajo.
