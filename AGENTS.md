# AGENTS.md

This file provides guidance to Programming Agents when working with code in this repository.

## Estado del repositorio

Por ahora el repositorio contiene solo `SPEC.md` (la especificación de **hijitus**, un IDE web estático Python ↔ bloques para primer año). Todavía no hay código, sistema de build, linter ni tests: no inventes comandos. Cuando se agreguen (`package.json`, etc.), actualizá esta sección con los comandos reales, incluido cómo correr un test individual.

`SPEC.md` es la referencia de diseño. Ante cualquier duda de comportamiento, leé la sección correspondiente antes de decidir; si una implementación necesita apartarse de la spec, señalalo en vez de hacerlo en silencio.

## Forma de trabajo

- Hacé commits semánticos sin coautoría

## Idioma

La spec, la UI, las ayudas y el catálogo de errores van en español. Las palabras clave de Python nunca se traducen, y los bloques muestran sintaxis Python (`while`, `for x in range(...)`), no frases en lenguaje natural (§0).

## Arquitectura (resumen de SPEC.md §2–§4)

- **El texto es la única fuente de verdad** y el único historial de deshacer (CodeMirror 6). Blockly es una vista derivada; su undo propio se desactiva.
- **Un solo parser para sincronizar:** Tree-sitter-python (WASM) en el hilo principal. La sincronización nunca depende de que Pyodide haya cargado. CPython (`compile()` en el Worker) es solo el juez final antes de ejecutar. No usar `ast` + `tokenize` para sincronizar.
- **Edición desde bloques = parche de texto acotado a una sentencia**, aplicado como transacción de CodeMirror. Nunca regenerar ni reformatear el archivo entero (el `ruff format` WASM es solo a pedido).
- **Reconciliación con IDs estables:** tras cada parseo, diff de secuencias (Myers/LCS) sobre `(tipo de nodo + hash de texto normalizado)`; lo emparejado conserva su ID de bloque (y con él breakpoints, selección, colapsado, layout). Los eventos de Blockly generados por la sincronización no deben disparar la sincronización inversa.
- **Runtime:** Pyodide (Python >= 3.12) en un Web Worker, con un Worker de reserva para promover tras `terminate()`. Tres modos según el entorno (§3.2): A (`SharedArrayBuffer` + `Atomics`), B (XHR síncrono vía Service Worker), C (entrada precargada, sin paso a paso).
- **Depuración** con `sys.monitoring` (sin respaldo `settrace`); RUN y DEBUG activan eventos distintos. Código del alumno compilado con nombre de archivo `<alumno>`; todo filtro de frames usa ese nombre. El mapa de posiciones se indexa por rango (no por línea), y las columnas UTF-8 de CPython se convierten a UTF-16 antes de consultarlo.
- **Persistencia:** IndexedDB (proyectos, layout del lienzo, historial). El layout nunca va en el `.py`.
- **Seguridad (§5):** el código del alumno es no confiable. Los `.py` de terceros corren en un `iframe` `sandbox` sin `allow-same-origin`; el gancho de importación que bloquea `js`/`pyodide`/`micropip` es solo defensa en profundidad. La UI valida el esquema de cada mensaje del Worker y nunca interpreta `stdout` como HTML.

## Invariantes que no se rompen

- **Contrato de round-trip (§1.2):** `P(G(B(P(s)))) ≈ P(s)` (igualdad de AST sin posiciones + mismos comentarios); bloques → texto → bloques preserva la estructura; lo que está fuera del subconjunto va a **bloque opaco** y se reemite byte a byte; editar un bloque solo toca el rango de su sentencia.
- **Set de bloques propio (~40), no los estándar de Blockly.** Si se reutiliza uno, `oneBasedIndex: false` y generador propio. Prohibido emitir helpers, `x = None` iniciales o imports implícitos.
- **Todo estado del lienzo tiene un `.py` válido (§2.5):** hueco vacío → centinela `___` (RUN se niega a ejecutar); cuerpo vacío → `...`; bloques sueltos o deshabilitados → líneas con `# [borrador] `.
- **Alcance léxico de variables (§1.5):** se derivan del código por ámbito; no hay panel global de variables.

## Validación prevista

Los criterios de aceptación están en §6.3: corpus de ≥300 programas de round-trip, pruebas basadas en propiedades (10.000 casos por CI), conformidad Tree-sitter vs. CPython, trazas de referencia del depurador (incluye no-ASCII) y matriz de modos A/B/C en navegador headless. El orden de trabajo es F0 (prototipos de riesgo) → F1 (edición) → F2 (depuración) → F3 (extras) (§7.1).
