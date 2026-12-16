# AGENTS.md

This file provides guidance to Programming Agents when working with code in this repository.

## Estado del repositorio

Versión 0.2.0. Las fases F0–F3 de SPEC §7.1 y lo previsto para v2 están implementados: sincronización texto ⇄ bloques, ejecución y depuración en Pyodide 314 (Python 3.14) en los modos A (`Atomics.wait`), B (XHR síncrono a `public/hijitus-sw.js`), C (entrada precargada) y J (JSPI, opcional con `?jspi=1`), lienzo, turtle, vista de memoria, formateador, `try`/`except`, valores por defecto y valores intermedios. Además se integra con los bancos de ejercicios de deckard. La 1.0.0 sale cuando se cumplan los criterios de §6.3 (ver «Validación prevista»). El trabajo en curso es el plan de `docs/mejoras.md`. Los resultados de los prototipos de F0 están en `docs/f0-resultados.md`.

Para probar B y C sin aislamiento, `HIJITUS_NO_COI=1` hace que Vite sirva sin COOP/COEP.

## Comandos

- `npm run dev`: servidor de desarrollo de Vite (la página está en `index.html`).
- `npm run build`: chequeo de tipos y build estático en `dist/`. Con `HIJITUS_BASE=/hijitus/` se publica bajo esa ruta (GitHub Pages, `.github/workflows/pages.yml`): toda ruta del mismo origen sale de `import.meta.env.BASE_URL` (Pyodide, medios de Blockly, Service Worker, canal del Modo B), y el Service Worker usa su alcance.
- `uv run hijitus-serve [--build] [--port N] [--no-coi]` (o `npm run serve`): servidor local en Python, gestionado con uv, que sirve `dist/` con COOP/COEP, CORS y los tipos MIME correctos. El código está en `devserver/hijitus_devserver/` y usa solo la biblioteca estándar; las pruebas se corren con `uv run pytest`. En este entorno hay `http_proxy`, así que los pedidos a `127.0.0.1` desde Python tienen que saltear el proxy (ver `devserver/tests`).
- `npm test`: suite unitaria (Vitest, entorno Node). Requiere `python3` en el PATH, porque los tests usan CPython como juez de equivalencia.
- `npx vitest run test/sync.test.ts`: un archivo. Con `-t "<nombre>"` corre un test individual.
- `npm run test:e2e`: pruebas en Chrome sin interfaz (`playwright-core` con `/usr/bin/google-chrome`, o `CHROME_PATH`). Levantan el servidor de Vite y manejan la página a través de `window.__hijitus`, que solo existe en desarrollo. Con `E2E_SCREENSHOT=<ruta.png>` guardan una captura.
- `test/e2e/sincronizacion.e2e.test.ts`: ediciones aleatorias desde los bloques y desde el texto sobre el corpus, con sus invariantes después de cada una. `E2E_SYNC_SEED` (por defecto fija), `E2E_SYNC_OPS`, `E2E_SYNC_ALL=1` (todo el corpus sintético; por defecto va uno de cada 40), `E2E_SYNC_FILE=<parte del nombre>` y `E2E_SYNC_LOG=<archivo>` (una línea de progreso por programa, para seguir una corrida larga con `tail -f`). Para cortar una corrida, no uses `pkill -f` con el nombre del archivo: también mata al shell que lo lanzó. Usa los ganchos `reprint` (impresión sin cachés) e `history`. Un fallo nuevo se fija como caso determinista en su bloque de regresiones.
- `npm run coverage`: cobertura de las pruebas unitarias (`coverage/index.html`). Solo mide lo que corre en Node; la UI y el runtime se cubren con e2e.
- `BROWSER=firefox npm run test:e2e` (o `webkit`): la suite e2e en otro navegador (`test/e2e/browser.ts`). WebKit necesita dependencias de Ubuntu; en Fedora corre en la imagen de Playwright: `podman run --rm --userns=keep-id --ipc=host -v "$PWD":/work:Z -w /work -e BROWSER=webkit -e HOME=/tmp mcr.microsoft.com/playwright:v<versión de playwright-core>-noble npx vitest run -c vitest.e2e.config.ts <archivo>` (para `devserver.e2e`, montar también `uv` y poner `UV_PROJECT_ENVIRONMENT` fuera del repositorio).
- `node tools/bench.mjs --cpu 4 --mbps 10 [--profile] [--cpuprofile]`: el benchmark de §6.1 (ver `docs/rendimiento.md`). `--profile` muestra las fases de cada sincronización.
- `npm run typecheck`: `tsc --noEmit` (modo estricto con `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes`).
- `npm run lint`: Biome (`biome.jsonc`), que CI corre antes de las pruebas. Cualquier aviso cuenta como error. Incluye las reglas con tipos `noFloatingPromises` y `noMisusedPromises`: una promesa que se deja correr a propósito va con `void`. Las reglas apagadas están justificadas en la configuración, y una excepción puntual va con `// biome-ignore <regla>: <motivo>`. `npx biome lint --write --only=<regla>` aplica las correcciones automáticas de una regla. El formateador de Biome está apagado.
- `python3 tools/gencorpus.py [--check] [--run]`: regenera el corpus sintético (o verifica que esté al día y que cada programa corra en CPython).
- `PBT_CASES=10000 PBT_SEED=<n> npx vitest run test/property.test.ts`: pruebas basadas en propiedades con la cantidad de casos de CI (por defecto se corren 1000).

## Mapa del código

El detalle de cada área está en `docs/arquitectura/`. Leé el que corresponda antes de tocar esa parte:

- [Sincronización texto ⇄ bloques](docs/arquitectura/sincronizacion.md): `src/sync/`, `src/blocks/`, `src/app/sync/` (el `SyncController`); borradores, opacos, rendimiento (§6.1) y el bug conocido de tree-sitter-python.
- [Interfaz](docs/arquitectura/interfaz.md): archivos y pestañas, paneles, menús, pantallas chicas, el lienzo con teclado y táctil, colores, formateador y vista de memoria.
- [Ejecución y depuración](docs/arquitectura/runtime.md): `src/runtime/`, modos A/B/C/J, harness, depurador, REPL, sandbox, Service Worker, lienzo, turtle, watchdog y memoria.
- [Proyectos, datos y enlaces](docs/arquitectura/proyectos.md): `project.ts`, IndexedDB y `localStorage`, borrar los datos, enlaces y consignas.
- [Bancos de ejercicios](docs/arquitectura/bancos.md): ejercicios, guías, Probar casos, pruebas en YAML y la entrega.
- [Pruebas y corpus](docs/arquitectura/pruebas.md): corpus de round-trip, corpus sintético, trazas del depurador y el juez CPython.

La interfaz (`src/app/`, M17) está repartida en módulos; `main.ts` solo cablea:

- `main.ts` crea los paneles, la vista del texto, el lienzo y el `SyncController` (`sync/controller.ts`, con sus `SyncHooks`), llama a los `init*` de cada módulo y arranca.
- `ctx.ts` tiene lo que comparten los módulos: `view`, `ws`, `ctl`, `dock`, `byId` y `status`. Son enlaces vivos que `main.ts` llena con `provide`.
- Los módulos se importan entre sí, así que en su primer nivel solo declaran: buscan elementos del DOM y definen funciones. Todo lo que registra oyentes o usa otro módulo va en su `init*`; usarlo al cargar fallaría por el orden de evaluación.
- Qué hay en cada uno:
  - `editor.ts`: los comandos y las extensiones del texto.
  - `canvas.ts`: crear el lienzo, la selección cruzada, el plegado, los breakpoints y el destello.
  - `canvaskeys.ts`: los huecos y F12 en el lienzo.
  - `blockcmds.ts`: los menús de los bloques.
  - `theme.ts` y `dialogs.ts`.
  - `prefs.ts` (puro), `prefstore.ts` (las preferencias vigentes, que cualquier módulo puede leer al cargar) y `prefsui.ts` (el diálogo).
  - `files.ts` y `tabs.ts`: proyectos, archivos, guardado, pestañas y explorador.
  - `ejecucion.ts`: el runtime, el `Runner` y los archivos externos.
  - `consignaui.ts`, `guias.ts` (con los enlaces), `entregaui.ts`, `probar.ts` y `menus.ts`.

Otros documentos: `SPEC.md` (diseño), `docs/mejoras.md` (plan de mejoras), `docs/rendimiento.md`, `docs/banco-ejercicios.md`, `docs/opacos.md`, `docs/f0-resultados.md`.

`SPEC.md` es la referencia de diseño. Ante cualquier duda de comportamiento, leé la sección correspondiente antes de decidir; si una implementación necesita apartarse de la spec, señalalo en vez de hacerlo en silencio.

## Forma de trabajo

- Hacé commits semánticos sin coautoría. El tipo importa: de él sale la próxima versión (abajo).
- Las mejoras planificadas están en `docs/mejoras.md`: una ficha por mejora (M01–M100; M51–M100 son de calidad de vida) con su ola, dependencias y criterio de terminado. Para implementar una, seguí «Cómo se trabaja con este plan» de ese archivo: el estado de la ficha se actualiza en el mismo commit y el ID va en el cuerpo (`Mejora: M09`).

## Versiones y lanzamientos (SemVer)

hijitus se versiona con [SemVer 2.0.0](https://semver.org/lang/es/): `MAYOR.MENOR.PARCHE`.

- **Fuente única:** `version` de `package.json`. `pyproject.toml` (el servidor local) lleva la misma, y `test/version.test.ts` lo verifica junto con el changelog. Vite la inyecta como `__HIJITUS_VERSION__`, y la página la muestra en la barra de estado (`#version`) y en Ayuda › Acerca de hijitus. Si el código no es exactamente el del tag `v<versión>` (un despliegue de main, el servidor de desarrollo o cambios sin commitear), se le agrega el commit como metadato de build: `0.2.0+ee795c1`, o `+ee795c1.modificado` con cambios sin commitear.
- **Qué es la interfaz pública:** hijitus es una aplicación, así que lo que no se puede romper sin subir la versión mayor es lo que otros guardan o generan:
  - los enlaces (`#codigo`, `#consigna-url`, `#banco`/`#guia`… de `share.ts`);
  - los proyectos guardados en el navegador (IndexedDB y `localStorage`): un cambio de esquema necesita migración;
  - el zip del proyecto y el de la entrega (`entrega.json` de `formato: 1`), que lee dredd;
  - los formatos que se leen de deckard: el catálogo, la ficha y `pruebas.yaml` (deckard-python §3.5).
- **Cómo sube cada versión** (lo calcula `python3 tools/changelog.py --siguiente`):
  - **MAYOR:** un cambio incompatible en esa interfaz, marcado en el commit con `!` (`feat(share)!: …`) o con `BREAKING CHANGE:` en el cuerpo.
  - **MENOR:** al menos un `feat`.
  - **PARCHE:** solo `fix`, `perf`, `refactor`, `docs`, `test`, `ci`, `chore`.
  - Mientras la versión sea `0.y.z` (fases F0–F3 de SPEC §7.1), lo incompatible sube la MENOR en lugar de la MAYOR. La `1.0.0` sale cuando se cumplan los criterios de aceptación de SPEC §6.3.
- **CHANGELOG.md** ([Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)) tiene siempre una sección `## [Sin publicar]` arriba. Un commit `feat`, `fix` o incompatible que cambia algo visible para el alumno o el docente agrega ahí su línea en el mismo commit, con el formato `- **alcance**: descripción`. El hash (`(`abc1234`)`) se completa al lanzar, con la lista de `python3 tools/changelog.py`, que arma el borrador desde el último tag.
- **Lanzar una versión** (solo cuando el usuario lo pide):
  1. `main` sin cambios pendientes, al día con `origin`, y con el CI en verde (unitarias, e2e en Chrome y Firefox; las fallas conocidas de WebKit se anotan en el changelog si siguen).
  2. `python3 tools/changelog.py --siguiente` da la versión. Si el usuario pide otra, que respete las reglas de arriba.
  3. En `CHANGELOG.md`, `[Sin publicar]` pasa a `## [X.Y.Z] - AAAA-MM-DD` (revisada a mano: sin commits internos que no le importan a nadie), y se deja una `[Sin publicar]` vacía arriba.
  4. `version` en `package.json`, `package-lock.json` y `pyproject.toml`, y `uv lock`.
  5. Un solo commit `chore(release): X.Y.Z` y un tag anotado `vX.Y.Z` sobre él (`git tag -a vX.Y.Z -m "hijitus X.Y.Z"`).
  6. Subir el commit y el tag (`git push --follow-tags`) solo con el permiso del usuario. Un tag publicado no se mueve ni se borra: si hay un error, se corrige con una versión nueva.
- La `0.1.0` se publicó como `2027-A.0`, con la política anterior (`AAAA-L.M`). Ese tag queda como histórico; las versiones nuevas usan solo `vX.Y.Z`.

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
- Hay 59 programas escritos a mano (cinco con `lienzo` y `turtle`, tres con clases) y 300 sintéticos en el corpus. Los sintéticos cubren variedad de formas, pero no reemplazan los 300 ejercicios reales del curso que pide la spec.
- Hay 61 trazas de referencia del depurador, como pide la spec (50 o más).
- Las pruebas de propiedades, la conformidad de parsers, la matriz de modos (en `.github/workflows/ci.yml`) y la prueba de seguridad están completas.

Los criterios de aceptación están en §6.3: corpus de ≥300 programas de round-trip, pruebas basadas en propiedades (10.000 casos por CI), conformidad Tree-sitter vs. CPython, trazas de referencia del depurador (incluye no-ASCII) y matriz de modos A/B/C en navegador headless. El orden de trabajo es F0 (prototipos de riesgo) → F1 (edición) → F2 (depuración) → F3 (extras) (§7.1).
