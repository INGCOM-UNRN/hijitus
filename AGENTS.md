# AGENTS.md

This file provides guidance to Programming Agents when working with code in this repository.

## Estado del repositorio

Fase en curso: **F0(a)**, el round-trip Tree-sitter ↔ bloques con reconciliación de IDs (SPEC §7.1). Ya hay núcleo de sincronización (`src/sync/`), set de bloques (`src/blocks/`) y una página prototipo con CodeMirror + Blockly (`src/app/`). Los cuatro prototipos de F0 están validados; los resultados están en `docs/f0-resultados.md`. `src/runtime/` ejecuta y depura en Pyodide 314 (Python 3.14) en los modos A (`Atomics.wait`), B (XHR síncrono a `public/hijitus-sw.js`), C (entrada precargada) y J (JSPI, opcional con `?jspi=1`). Todavía no hay linter. Para probar B y C sin aislamiento, `HIJITUS_NO_COI=1` hace que Vite sirva sin COOP/COEP.

El redibujo es incremental (`src/blocks/render.ts`): editar una línea de un programa de 300 líneas recrea un solo bloque. El total texto → bloques es de ~20 ms en un equipo de escritorio, todavía sin medir en el equipo de referencia de §6.1.

## Comandos

- `npm run dev`: servidor de desarrollo de Vite (la página está en `index.html`).
- `npm run build`: chequeo de tipos y build estático en `dist/`. Con `HIJITUS_BASE=/hijitus/` se publica bajo esa ruta (GitHub Pages, `.github/workflows/pages.yml`): toda ruta del mismo origen sale de `import.meta.env.BASE_URL` (Pyodide, medios de Blockly, Service Worker, canal del Modo B), y el Service Worker usa su alcance.
- `uv run hijitus-serve [--build] [--port N] [--no-coi]` (o `npm run serve`): servidor local en Python, gestionado con uv, que sirve `dist/` con COOP/COEP, CORS y los tipos MIME correctos. El código está en `devserver/hijitus_devserver/` y usa solo la biblioteca estándar; las pruebas se corren con `uv run pytest`. En este entorno hay `http_proxy`, así que los pedidos a `127.0.0.1` desde Python tienen que saltear el proxy (ver `devserver/tests`).
- `npm test`: suite unitaria (Vitest, entorno Node). Requiere `python3` en el PATH, porque los tests usan CPython como juez de equivalencia.
- `npx vitest run test/sync.test.ts`: un archivo. Con `-t "<nombre>"` corre un test individual.
- `npm run test:e2e`: pruebas en Chrome sin interfaz (`playwright-core` con `/usr/bin/google-chrome`, o `CHROME_PATH`). Levantan el servidor de Vite y manejan la página a través de `window.__hijitus`, que solo existe en desarrollo. Con `E2E_SCREENSHOT=<ruta.png>` guardan una captura.
- `BROWSER=firefox npm run test:e2e` (o `webkit`): la suite e2e en otro navegador (`test/e2e/browser.ts`). WebKit necesita dependencias de Ubuntu, así que en esta máquina (Fedora) solo corre en CI.
- `node tools/bench.mjs --cpu 4 --mbps 10 [--profile] [--cpuprofile]`: el benchmark de §6.1 (ver `docs/rendimiento.md`). `--profile` muestra las fases de cada sincronización.
- `npm run typecheck`: `tsc --noEmit` (modo estricto con `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes`).
- `python3 tools/gencorpus.py [--check] [--run]`: regenera el corpus sintético (o verifica que esté al día y que cada programa corra en CPython).
- `PBT_CASES=10000 PBT_SEED=<n> npx vitest run test/property.test.ts`: pruebas basadas en propiedades con la cantidad de casos de CI (por defecto se corren 1000).

## Estructura del núcleo de sincronización

Los nombres siguen el contrato de SPEC §1.2:

- `src/sync/parser.ts` (`P`): carga web-tree-sitter con `tree-sitter-python.wasm`. Los índices de los nodos están en unidades UTF-16, igual que en CodeMirror.
- `src/sync/model.ts`: el modelo de bloques puro (`Stmt`/`Expr`). Es la representación intermedia; la vista de Blockly se construye a partir de él.
- `src/sync/toBlocks.ts` (`B`): CST → modelo. Lo que no entra en el subconjunto lanza `Unsupported` y queda opaco en el nodo más chico que sea una expresión o una sentencia válida (`NON_EXPR` fuerza a que el opaco sea el padre). Además ubica los comentarios: línea propia, final de sentencia (que baja hasta la última sentencia anidada), cabecera e internos.
- `src/sync/generate.ts` (`G`): modelo → texto canónico. Los paréntesis se reconstruyen por precedencia: `B` descarta los `parenthesized_expression`, salvo los que cambian el AST (un `boolop` anidado del mismo operador, comparaciones anidadas).
- **Borradores** (`kind: 'draft'`, §2.5):
  - En el texto son líneas `# [borrador] <código>` consecutivas, en la misma columna. `B` las agrupa y sub-parsea el código con el `SnippetParser` que recibe `toBlocks`.
  - En Blockly son bloques deshabilitados. A nivel de módulo, una expresión que no es una llamada se dibuja como un bloque de valor suelto.
  - Los IDs internos se derivan del ID del borrador (`deriveDraftIds`).
  - Dos borradores contiguos se separan con una línea en blanco (`draftSeparator`); si no, se fundirían en un solo tramo.
  - Desvío consciente de la spec: un bloque de valor suelto nuevo se ubica en el texto según su posición vertical, como las pilas, en vez de ir siempre al final. Así su posición en el texto coincide con la del lienzo.
- `src/sync/scope.ts` (§1.5): nombres por ámbito, nombres visibles, el aviso de variable local nueva (`shadowing`) y `renameInScope`. Los opacos aportan lo que asignan vía `treeBindings` sobre su árbol de Tree-sitter. En el modelo, el nombre de una variable está en `name`; `id` es siempre un ID de bloque, y las comparaciones que ignoran IDs dependen de esa distinción.
- `src/sync/reconcile.ts`: LCS sobre `tipo:hash(cabecera canónica)` y emparejamiento por tipo dentro de cada hueco.
- `src/sync/patch.ts`: parche de una sentencia, con la forma `{from, to, insert}` de una transacción de CodeMirror.
- `src/sync/print.ts`: imprime un workspace reutilizando el texto original de toda sentencia que no cambió (re-sangrada si cambió de nivel), y `minimalChange` reduce eso a una sola transacción. Es lo que usa la edición desde bloques para todo: campos, mover, borrar y crear. Invariante: `printModule(B(P(s)), s) === s`.
- `src/blocks/convert.ts`: modelo ⇄ JSON de serialización de Blockly. Es puro y se prueba en Node. Lo que Blockly no muestra viaja en `extraState.meta`, y el comentario final se muestra como ícono de comentario. Los IDs de las expresiones derivan del de su sentencia (`<id>~<input>`).
- `src/blocks/defs.ts`: el set de bloques `py_*`. Los bloques de forma variable guardan la forma en `extraState`, se reconstruyen con `rebuild()` y avisan con `onShapeChange`, porque Blockly no emite un evento para eso.
- `src/app/main.ts`: une las piezas. Texto → bloques con debounce de 300 ms y ventana de error de 600 ms. Bloques → texto con `printModule`, un re-parseo inmediato y redibujo solo si el texto normalizó algo. Ctrl+Z en Blockly usa el historial de CodeMirror.
- `src/app/project.ts` (puro, se prueba en Node): proyectos con varios archivos. Cada archivo tiene una `clave` estable (renombrar no la cambia) con la que se guardan su texto, su historial y su layout. El primer proyecto usa `LEGACY_KEY` (`'proyecto'`, la clave de antes) para `programa.py`: la migración no copia nada. `src/app/zip.ts` arma el `.zip` del proyecto (se prueba leyéndolo con el `zipfile` de CPython).
- **Varios archivos en `main.ts`:** un `EditorState` por archivo (`fileStates`), así cada uno conserva su historial y sus breakpoints; cambiar de archivo hace `view.setState`, `resetSync()` y una sincronización desde cero (`syncWithLayout`). Antes de cambiar se guarda lo pendiente (`saveNow`, `saveLayoutNow`), porque los temporizadores de guardado escriben en `shownKey`. Durante una ejecución no se cambia de archivo (`canSwitch`): la sesión del `Runner` está atada al documento congelado. La consigna y la marca de externo son de cada archivo (`fileMeta`). El panel «Archivos del proyecto» (`#explorer`, `renderExplorer`) se redibuja junto con las pestañas. `renderTabs` puede correr antes de que el módulo llegue a esa sección, así que `renderExplorer` busca sus elementos cada vez. El diálogo `ask` se cierra a mano con `close('ok')`: con `method="dialog"`, Firefox pisa `returnValue` con el valor del botón y el diálogo parecería cancelado.
- `src/app/storage.ts`: IndexedDB (versión 2) con cuatro almacenes: `workspaces` (proyectos), `projects` (texto de cada archivo, por clave), `versions` (historial con poda a 50, por clave) y `layouts` (por clave). Las posiciones de las pilas se asocian por clave estable (`stackKeys` en `main.ts`: tipo + hash de la cabecera + número de aparición), porque los IDs de bloque son de sesión.
- `src/runtime/` (§4):
  - `protocol.ts` define los mensajes y la memoria compartida (`CTRL`), junto con `validate`, que descarta todo mensaje del Worker que no encaje (§5).
  - `harness.py` corre dentro del Worker con el código del alumno compilado como `<alumno>`. En RUN sin breakpoints no activa eventos. Los pasos siguen §4.2, y CPython no emite otro `LINE` al volver a la mitad de una línea. El inspector usa refs por `id()` para mostrar el aliasing.
  - `worker.ts` implementa `_hijitus_js.pause` / `read_input` con `Atomics.wait` y agrupa `stdout` en lotes. Ojo: un `null` de JS llega a Python como `jsnull`, no como `None`; para eso hay que devolver `undefined`.
  - `host.ts` implementa `Stop` en tres escalones (canal de control, interrupt buffer y `terminate()` a 1 s) y mantiene un Worker de reserva que se precarga en segundo plano.
- `src/runtime/positions.ts`: columnas en bytes UTF-8 → UTF-16, y de ahí a la sentencia más interna del modelo, congelado al empezar la sesión.
- `src/app/menubar.ts`: barra de menús genérica (patrón `menubar` de ARIA). Los menús se arman en `main.ts`; un ítem que repite un botón de la barra de herramientas usa `viaButton`, que hace `click()` y lee `disabled`, así no se desalinean.
- **Enlaces y consignas:** `src/app/share.ts` (puro, se prueba en Node) codifica el programa y la consigna en el fragmento de la URL con `CompressionStream('deflate-raw')` y base64url; `readShareHash` también acepta `codigo-texto`/`consigna-texto` en texto plano, y `consigna-url` (o `consigna-url-texto`) con la dirección de un `.md`. `fetchConsigna` lo descarga solo de `https`, el mismo origen o `localhost` (`consignaAddress`), sin cookies y con topes de tamaño y tiempo; bajo COEP, otro origen necesita CORS. La prueba e2e levanta un segundo servidor en `127.0.0.1` con y sin CORS. `applyShareHash` en `main.ts` los carga al arrancar y en `hashchange`, marca el programa como externo y borra el fragmento. `src/app/markdown.ts` arma un árbol (`parseMarkdown`, puro) y lo convierte en DOM sin `innerHTML`; los enlaces pasan por `safeHref`. Entiende front matter `clave: valor` (`splitFrontMatter`), `<details>`/`<summary>` en líneas propias (la única etiqueta HTML) e imágenes `https`, del mismo origen o de `localhost` (`imageSrc`), resueltas contra la dirección de la consigna y cargadas con `crossorigin` por COEP. La consigna y su dirección se guardan en el registro del proyecto (`saveText(..., consigna, consignaUrl)`), no en cada versión.
- **Ejercicios de un banco (docs/banco-ejercicios.md §4.3):** el sitio de deckard enlaza «Abrir en hijitus» con `#consigna-url-texto=<.hijitus.md>&codigo=<starter>`. `applyShareHash` descarga la consigna antes de tocar nada: si su front matter tiene `banco` e `id`, `openExercise` la abre en el proyecto `practica:<banco>` («Práctica — <banco>»), en `<id>.py`. Si ese archivo ya existe (`findExercise`, por banco e id, no por nombre), se abre con el código del alumno y el del enlace se ignora. El archivo guarda el ejercicio en `FileEntry.ejercicio` (`inicial` para Archivo › Volver al código inicial y `pistas`, las vistas). Los `<details>` «Pista N» se muestran de a uno (`setupPistas`). `pagina`, `repositorio` y `entrega` del front matter son los enlaces de `#consigna-links`.
- **Guías de un banco (§4.1):** la página de una guía enlaza `#banco=<raíz del sitio>&guia=<id>` (texto plano). `src/app/catalog.ts` (puro, se prueba con el catálogo real del piloto en `test/fixtures/`) valida `paquetes/catalogo.json` campo por campo: las rutas no pueden salir del sitio. `src/app/guide.ts` dibuja la pestaña Guía (solo DOM, con `textContent`). En `main.ts`: `openGuide` crea el proyecto `guia:<banco>:<guia>` con el primer ejercicio, o abre el que ya existe. `Workspace.banco` (`{id, raiz}`) y `Workspace.guia` dicen qué catálogo muestra la pestaña, que se oculta en un proyecto sin banco. `refreshGuide` la redibuja al cambiar de archivo y después de cada guardado (la marca ◐ es «el texto guardado difiere de `inicial`»), y pone «Siguiente ejercicio» al pie de la consigna. Un ejercicio de la guía va a su proyecto; uno de fuera, a `practica:<banco>` (`openExercise` con `here`). El catálogo se descarga con `fetchText` (las reglas de una consigna) y se guarda una copia en `localStorage` para trabajar sin conexión. `VITE_BANCO_URL` es el banco que ofrece Archivo › Guías.
- **Terminal `>>>` (REPL):** `Runner.submitRepl` manda cada entrada como una ejecución con `mode: 'repl'`. El harness la compila con `codeop.compile_command(..., '<consola>', 'single')`; si está incompleta devuelve `status: 'incomplete'` y la UI muestra `...`. Usa `_repl_ns`, que cada ejecución del programa reemplaza por su espacio de nombres (como IDLE). En modo `repl` no se recrean `lienzo` ni `turtle` si ya existen, para que la tortuga no vuelva al centro en cada línea. El watchdog rige en `run` y `repl`, no en `debug`.
- `src/app/run.ts` y `debugui.ts`: botones y atajos, consola (nunca como HTML), inspector, margen de breakpoints y resaltado. Durante una sesión las dos vistas siguen editables (desvío del §4.4 original, pedido del proyecto): `Runner.noteChanges` acumula los cambios desde el inicio (`ChangeSet`) y `toCurrent` traslada cada posición del texto congelado al actual. Los breakpoints se trasladan al texto congelado con el inverso de esos cambios (`frozenBreakpoints`). En B y J viajan con cada comando de paso o Continuar (`SyncReply.breakpoints`). En el Modo A van por memoria compartida con un seqlock (`BPS`, `writeBreakpoints`/`readBreakpoints` de `protocol.ts`), y si el programa corre sin pausar, la UI además escribe `BP_SIGNAL` (10, SIGUSR1) en el interrupt buffer: Pyodide llama al handler de esa señal en `harness.py`, que los toma con `take_breakpoints`. El harness también los toma al empezar y al salir de cada pausa. En RUN llama a `sys.monitoring.restart_events()` (las líneas sin breakpoint ya devolvieron `DISABLE`) o activa `LINE` si arrancó sin eventos. En B y J, un cambio con el programa corriendo rige recién en la próxima pausa. Para marcar un bloque desde el texto o el depurador usá `showSelected` de `main.ts` (`addSelect`/`removeSelect`), nunca `Blockly.common.setSelected` ni `block.select()`: en Blockly 13 la selección va atada al foco, y esas dos llamadas le sacan el foco al editor de texto. Al tocar el lienzo, la selección vuelve a ser la de Blockly.
- `src/sync/lint.ts`: errores que tree-sitter-python acepta pero CPython rechaza, sobre todo de sangría. Replica el tokenizador de CPython. Lo prueba `test/conformance.test.ts`, que es donde se agregan los casos nuevos.
- `src/runtime/sandbox.ts` (§5): `SandboxSlot` corre el Worker en un `iframe` con `sandbox="allow-scripts"`, origen opaco y CSP propia; el padre solo acepta mensajes de ese `iframe`. Trampas:
  - En Chrome, un Worker **de módulo** desde `blob:` falla en un origen opaco. Por eso es clásico y carga el módulo con `import()` dinámico, acumulando los mensajes que llegan antes.
  - El script puente es una template literal: cualquier barra invertida, incluso dentro de un comentario, se interpreta al generar el script.
  - Necesita CORS en el Worker y en Pyodide. El Service Worker no controla orígenes opacos, así que no puede agregarlo.
- `public/hijitus-sw.js`: agrega COOP/COEP a las respuestas del mismo origen (salvo con `?coi=0`), cachea los recursos pesados y atiende el canal del Modo B. La página se recarga una sola vez (marca en `sessionStorage`) para quedar aislada.
- `vite.config.ts`: headers COOP/COEP, y Pyodide y los medios de Blockly servidos desde el mismo origen. Con COEP, cualquier recurso de otro origen se bloquea, y las pruebas e2e fallan por errores de consola.
- `src/blocks/palette.ts`: colores de los bloques con contraste AA para el texto blanco (`test/palette.test.ts`). `src/app/darktheme.ts` es el tema oscuro del editor, con colores aclarados respecto de One Dark. axe-core audita ambos temas en `test/e2e/a11y.e2e.test.ts`.
- **Depuración por sentencia (§4):** `harness.py` mapea cada línea a su sentencia con `ast` (`_statement_lines`) y no vuelve a pausar dentro de la misma sentencia multilínea. Limitación de CPython 3.14: un salto hacia atrás a la misma línea no emite otro `LINE`, así que un bucle escrito en una sola línea pausa una sola vez.
- `src/blocks/fieldcode.ts` y `pytokens.ts`: el campo de código de los bloques opacos. Colorea con un tokenizador propio y edita con un CodeMirror dentro del `WidgetDiv` de Blockly.
- `src/app/format.ts`: `ruff format` con `@astral-sh/ruff-wasm-web`, cargado de forma diferida (~10 MB).
- `src/app/memory.ts`: la vista de memoria (HTML más una capa SVG con las flechas, redibujada con `ResizeObserver`).
- **Lienzo (§3.3):** el módulo lo crea `harness.py` (`_make_lienzo`). Las operaciones viajan como mensajes `draw` en lotes, que `protocol.validDrawOp` valida, y la UI las dibuja en `#lienzo`. Desvío consciente de la spec: no se transfiere un `OffscreenCanvas` al Worker, porque no presenta cuadros mientras el Worker está bloqueado en `Atomics.wait`, no sobrevive a un `terminate()` y no se puede pasar al `iframe` aislado. `esperar` y `time.sleep` usan `host.sleep` según el modo.
- **turtle (§3.3):** `src/runtime/tortuga.py` es un subconjunto compatible con `turtle`, en Python puro. Recibe `draw` y `sleep`, así se prueba con CPython (`test/tortuga.test.ts`), y en el Worker se carga como `_hijitus_tortuga`.
  - Dibuja con las operaciones del lienzo, más `poligono` (relleno), `fondo` y `tortuga`. `tortuga` es el cursor, que la UI dibuja en la capa `#lienzo-tortugas`.
  - Anima con esperas según `speed()`. `speed(0)` y `tracer(0)` no esperan.
  - No tiene eventos, sellos ni deshacer.
- **Watchdog y esperas (§5):** antes de dormir (`esperar`, `time.sleep`, animación), el Worker avisa con un mensaje `sleep`. El host suspende el watchdog durante ese tiempo, porque dormir no es CPU continua. El límite se elige por sesión en la barra (`#watchdog`, en `sessionStorage`) y se aplica con `Runtime.watchdogSeconds`.
- **Memoria (§5):** `src/runtime/memguard.ts` mide los Workers con `measureUserAgentSpecificMemory` (solo en Chromium con la página aislada). Si durante una ejecución crecen más de 1 GB desde la primera medición, el host reinicia el intérprete. Se puede inyectar la medición (`measureMemory`) para probarlo.
- **v2:**
  - `try` es una sentencia compuesta (`kind: 'try'`, bloque `py_try`); `except*` sigue opaco.
  - `def` tiene `defaults` (sufijo de `params`, evaluados en el ámbito de afuera).
  - El ternario es `kind: 'ifexp'`, con precedencia `P_COND`. `CTX_ITEM` es 0,25 para que `f(a if b else c)` no lleve paréntesis.
  - Los valores intermedios los calcula `_subexprs` en `harness.py` con `ast`, sin evaluar llamadas ni otras construcciones con efectos, y respetando el cortocircuito. Llegan en `paused.subexprs`.
- **Rendimiento (§6.1):** varias piezas dependen de invariantes. Si se rompen, las pruebas de consistencia fallan:
  - `PyParser.parseIncremental` conserva el último árbol. El árbol que devuelve es del parser: no se libera. Cualquier otro árbol de `parse()` se libera con `tree.delete()`, porque vive en la memoria del WASM.
  - `StmtCache` reutiliza la conversión de una sentencia según su sangría y su texto. La guarda serializada en JSON, y cada acierto devuelve una copia nueva. Las sentencias con errores no se cachean.
  - `applyWarnings` y `refreshBreakpointMarks` solo tocan los bloques cuyo aviso o marca cambió. Para recorrer el modelo en caminos calientes, usá `allStmts` (un arreglo), no el generador `walkStmts`.
  - `indexParsed` no copia el modelo: el modelo parseado no se modifica después de indexarse.
  - El redibujo usa claves por texto y parchea los campos en el lugar si la forma no cambió.
  - El Python de CodeMirror sale de `src/app/pylang.ts`, no de `@codemirror/lang-python` directo. El parser de Lezer usa buffers de 128 nodos para que el reparseo dentro del `dispatch` reutilice el árbol.
  - En bloques → texto, la sincronización corre en una microtarea. Solo se serializa la pila tocada (`dirtyTops`/`stackCache`), el impresor da por limpias las pilas intactas (`trusted`), y el re-parseo se difiere a después de pintar. Hay que llamar `flushReparse()` antes de leer `model` o `parsed`.
- **`___` escrito a mano (§2.5):** `src/app/reserved.ts` marca cada `___` que el alumno escribe como nombre de variable (usa el árbol de Lezer, así que no cuenta en strings ni comentarios) y la barra de estado muestra el aviso de identificador reservado. Los huecos que emiten los bloques (transacciones con `fromBlocks`) no se marcan, y la marca se va cuando el hueco se completa.
- **Argumentos por nombre:** `CALL_KWARGS` de `model.ts` dice cuáles tiene bloque cada función (`print`: `sep`/`end`; `lienzo.rect`: `color`/`relleno`…). Lo usan `toBlocks` (otro nombre, o uno repetido, va a opaco) y el menú de `py_call`. Si se agrega una función a la paleta, sus argumentos por nombre van ahí.
- **Punto de entrada:** `if __name__ == "__main__":` sin `elif`/`else` se dibuja como `py_main` (`isMainGuard` en `convert.ts`). En el modelo sigue siendo un `if`: la comparación original viaja en `extraState.meta.test` y el cuerpo usa el input `DO0`, igual que `py_if`, así que `bodyInputs`, `shallow` y el impresor no lo distinguen.
- **Exhaustividad:** `stmtState` y `exprState` de `convert.ts` fallan ante un tipo sin bloque. Un `kind` nuevo en el modelo necesita su bloque.
- `test/e2e/traces.e2e.test.ts`: trazas de referencia del depurador (§6.3), escritas a mano. Si un cambio las rompe, revisá la semántica de `sys.monitoring` antes de tocar las expectativas.
- `tools/pyequiv.py`: juez CPython (`ast.dump` + comentarios de `tokenize`). Los tests lo invocan en lote por `stdin`.
- `test/corpus/*.py`: corpus de round-trip. Cada archivo pasa automáticamente por los contratos 1–3 y por el test de idempotencia.
- `test/corpus/sintetico/`: 300 programas generados por `tools/gencorpus.py` (38 familias de ejercicios con variación de estilo: sangría de 2/4/tab, comillas, formas de imprimir, comentarios, `main()`, borradores y opacos). No se editan a mano: se cambia el generador y se corre `python3 tools/gencorpus.py`. CI verifica que estén al día y que cada uno corra en CPython (`--check --run`). `loadCorpus({ synthetic: false })` deja solo los escritos a mano.
- **Sangría del archivo:** lo que el impresor regenera usa la unidad de sangría del texto fuente (`indentUnit`), no siempre 4 espacios.

Bug conocido de tree-sitter-python 0.25 (la última versión publicada): después de `t = a, 1` (tupla sin paréntesis a la derecha), una línea que empieza con `[` se pega como subíndice. También pasa con `(` si el último elemento puede llamarse. `B` lo detecta (`hasBareNewline`), deja opaca esa sentencia y la reporta en `divergences`. `G` y el impresor lo evitan de dos maneras: ponen entre paréntesis toda sentencia-expresión que empiece con `[`, y ponen la tupla entre paréntesis cuando la sigue una línea con `(` o `[` (`needsTupleParens`). El reporte para upstream está en `bugs/tree_sitter.md`. Si aparecen más divergencias, agregá el caso a `test/corpus/13_divergencias.py`.

Desvío consciente de la spec: los comentarios internos de una expresión multilínea se reemiten en líneas propias **antes** de la sentencia, no después (§2.3), para que la lista de comentarios conserve su orden (§1.2).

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
- **Gancho de pruebas:** `window.__hijitus` existe solo con `import.meta.env.DEV`, escrito sin `?.`, porque si no Vite no lo reemplaza y el gancho queda en el build. Vitest define `NODE_ENV=test`, así que un `build()` hecho desde una prueba necesita `NODE_ENV=production`.
- **Seguridad (§5):** el código del alumno es no confiable. Los `.py` de terceros corren en un `iframe` `sandbox` sin `allow-same-origin`; el gancho de importación que bloquea `js`/`pyodide`/`micropip` es solo defensa en profundidad. La UI valida el esquema de cada mensaje del Worker y nunca interpreta `stdout` como HTML.

## Invariantes que no se rompen

- **Contrato de round-trip (§1.2):** `P(G(B(P(s)))) ≈ P(s)` (igualdad de AST sin posiciones + mismos comentarios); bloques → texto → bloques preserva la estructura; lo que está fuera del subconjunto va a **bloque opaco** y se reemite byte a byte; editar un bloque solo toca el rango de su sentencia.
- **Set de bloques propio (~40), no los estándar de Blockly.** Si se reutiliza uno, `oneBasedIndex: false` y generador propio. Prohibido emitir helpers, `x = None` iniciales o imports implícitos.
- **Todo estado del lienzo tiene un `.py` válido (§2.5):** hueco vacío → centinela `___` (RUN se niega a ejecutar); cuerpo vacío → `...`; bloques sueltos o deshabilitados → líneas con `# [borrador] `.
- **Alcance léxico de variables (§1.5):** se derivan del código por ámbito; no hay panel global de variables.

## Validación prevista

Estado de los criterios de §6.3:
- Hay 55 programas escritos a mano (cinco con `lienzo` y `turtle`) y 300 sintéticos en el corpus. Los sintéticos cubren variedad de formas, pero no reemplazan los 300 ejercicios reales del curso que pide la spec.
- Hay 51 trazas de referencia del depurador, como pide la spec (50 o más).
- Las pruebas de propiedades, la conformidad de parsers, la matriz de modos (en `.github/workflows/ci.yml`) y la prueba de seguridad están completas.

Los criterios de aceptación están en §6.3: corpus de ≥300 programas de round-trip, pruebas basadas en propiedades (10.000 casos por CI), conformidad Tree-sitter vs. CPython, trazas de referencia del depurador (incluye no-ASCII) y matriz de modos A/B/C en navegador headless. El orden de trabajo es F0 (prototipos de riesgo) → F1 (edición) → F2 (depuración) → F3 (extras) (§7.1).
