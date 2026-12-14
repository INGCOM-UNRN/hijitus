# Pruebas y corpus

Las piezas de la validación de SPEC §6.3. Los comandos están en AGENTS.md.

Índice y reglas generales: [AGENTS.md](../../AGENTS.md).

- `test/e2e/traces.e2e.test.ts`: trazas de referencia del depurador (§6.3), escritas a mano. Si un cambio las rompe, revisá la semántica de `sys.monitoring` antes de tocar las expectativas.
- `tools/pyequiv.py`: juez CPython (`ast.dump` + comentarios de `tokenize`). Los tests lo invocan en lote por `stdin`.
- `test/corpus/*.py`: corpus de round-trip. Cada archivo pasa automáticamente por los contratos 1–3 y por el test de idempotencia.
- `test/corpus/sintetico/`: 300 programas generados por `tools/gencorpus.py` (38 familias de ejercicios con variación de estilo: sangría de 2/4/tab, comillas, formas de imprimir, comentarios, `main()`, borradores y opacos). No se editan a mano: se cambia el generador y se corre `python3 tools/gencorpus.py`. CI verifica que estén al día y que cada uno corra en CPython (`--check --run`). `loadCorpus({ synthetic: false })` deja solo los escritos a mano.
