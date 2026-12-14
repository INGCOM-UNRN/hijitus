# hijitus

IDE web estático para primer año de programación. El alumno escribe **Python real** en texto o en bloques: ambas vistas están sincronizadas y los bloques muestran sintaxis Python (`while`, `for x in range(...)`, `def`), no frases en lenguaje natural. El objetivo es que al terminar el curso pueda escribir Python sin bloques.

La especificación completa está en [`SPEC.md`](SPEC.md).

## Estado

Prototipos de la fase **F0** (SPEC §7.1). Ya están validados:

- **F0(a):** el round-trip Tree-sitter ↔ bloques propios con reconciliación de IDs.
- **F0(b):** la pausa con `Atomics.wait` + `sys.monitoring` en Pyodide (Python 3.14).
- **F0(c):** el Modo B, con XHR síncrono por Service Worker.
- **F0(d):** la variante JSPI.

Las mediciones y las recomendaciones están en [`docs/f0-resultados.md`](docs/f0-resultados.md).

Ya funciona:

- **Sincronización texto ↔ bloques** sobre el subconjunto de SPEC §1.1. Lo que queda fuera (`try`, clases, comprensiones, f-strings, valores por defecto…) se conserva intacto en un bloque opaco.
- **Edición desde los bloques**: editar campos, mover, borrar y crear bloques produce un único cambio de texto local. El resto del archivo queda byte a byte igual.
- **Deshacer unificado**: Ctrl+Z en cualquiera de las dos vistas usa el historial de CodeMirror.
- **Errores de sintaxis**: se toleran mientras se escribe. Si persisten, los bloques se atenúan y quedan en solo lectura.
- **IDs estables y redibujo incremental**: una edición solo recrea los bloques de las sentencias que cambiaron.
- **Variables por ámbito**: el bloque de variable ofrece solo los nombres visibles en su posición, se puede renombrar en su ámbito, y una asignación dentro de una función que tapa una global muestra un aviso.
- **Huecos vacíos**: un hueco vacío de un bloque va al texto como `___`, y "Ejecutar" se niega a correr mientras quede alguno. Si el alumno escribe `___` a mano, el editor lo subraya y avisa que es un identificador reservado.
- **Punto de entrada**: `if __name__ == "__main__":` tiene su propio bloque (en la categoría Funciones, ya con la llamada a `main()`).
- **Borradores**: un bloque de valor suelto o una pila deshabilitada van al texto como líneas `# [borrador] …`. Así todo estado del lienzo tiene un `.py` válido.

- **Interfaz estilo IDE**: con el logo de la carrera (Ingeniería en Computación) a la izquierda de la barra de menús y la de herramientas; barra de menús (Archivo, Editar, Ver, Ejecutar, Ayuda), navegable con el teclado, y barra de herramientas con botones de ícono. Ayuda › Atajos de teclado lista todos los atajos.
- **Paneles reorganizables**: el código, los bloques, la terminal, la consigna, las pruebas, las variables y el lienzo son paneles. Se arrastran por su pestaña para superponerlos con otro, ponerlos al lado o llevarlos a un borde. Con el teclado, Alt+Mayús+flecha mueve el panel. Los divisores cambian el tamaño, la disposición se recuerda, y Ayuda › Restablecer los paneles (también en Ver) vuelve a la de siempre.
- **Probar casos**: en un ejercicio del banco, corre los casos de la ficha y muestra la salida esperada al lado de la obtenida. Las pruebas de verificación dicen si pasa sin mostrar los datos.
- **Terminal `>>>`**: una terminal interactiva de Python debajo de la salida, con historial (↑/↓) y bloques de varias líneas (`...`). Después de ejecutar el programa, ve sus variables y funciones, como IDLE.

- **Enlaces para compartir**: Archivo › Copiar enlace arma una URL con el programa y la consigna. Quien la abre los ve cargados; el programa corre aislado porque viene de otra persona.
- **Ejercicios del banco**: el sitio del banco (deckard, `INGCOM-UNRN/enunciados-python`) tiene «Abrir en hijitus» en cada ejercicio. Se abre en el proyecto «Práctica — <banco>», en un archivo por ejercicio; volver a abrirlo desde el sitio trae el código del alumno, no el inicial (Archivo › Volver al código inicial lo restituye). La consigna muestra los enlaces al sitio, al repositorio y a la entrega, y las pistas de a una.
- **Guías**: «▶ Trabajar en hijitus» en la página de una guía del banco abre la guía en su propio proyecto. La pestaña Guía lista sus ejercicios con su estado (○ sin empezar, ◐ con código), con «Siguiente ejercicio» al pie de cada consigna y «Todos los ejercicios» para practicar con filtros por unidad, tema y familia. Archivo › Guías vuelve a una guía o abre otra del banco.
- **Consignas en Markdown**: una pestaña "Consigna" muestra el enunciado (títulos, listas, tablas, código de Python coloreado). Se abre desde un `.md`, desde una dirección (por ejemplo, un `.md` publicado en el repositorio del curso) o llega con un enlace, que puede traer el texto o solo la dirección.

- **Persistencia local**: el texto se guarda en IndexedDB a los 2 s sin cambios, con un historial de las últimas 50 versiones. Las posiciones de las pilas del lienzo se guardan aparte, nunca en el `.py`.

- **Proyectos con varios archivos:** el panel «Proyecto», a la izquierda del editor (☰ o Ver › Archivos del proyecto), muestra el proyecto y sus archivos, con botones para crear un archivo, abrir `.py` y crear un proyecto. También hay pestañas sobre el editor, cada archivo con su historial, sus breakpoints, su consigna y su vista de bloques. Archivo › Proyectos… cambia de proyecto. Ejecutar corre el archivo activo.
- **Abrir y descargar `.py`** desde la cabecera: abrir agrega los archivos al proyecto; también se descarga el proyecto entero como `.zip`.
- **Accesibilidad (§6.2):** tema claro y tema oscuro, ambos con contraste WCAG AA (lo verifica axe-core), y navegación por teclado en el lienzo.
- **Programas grandes:** con más de 1000 líneas, los bloques se sincronizan a mano.
- **Bloques opacos:** muestran su código coloreado y se editan en un mini editor con Python (§1.3).
- **Formatear:** aplica `ruff format` (WASM, se carga solo a pedido) y se puede deshacer.
- **Vista de memoria** estilo Python Tutor: variables a la izquierda, objetos a la derecha y flechas que muestran el aliasing.
- **v2 (§7.1):**
  - `try/except/else/finally`, los valores por defecto de los parámetros y el operador ternario tienen bloque propio;
  - al depurar, el panel muestra los valores intermedios de cada subexpresión de la sentencia que está por ejecutarse. Si algo va a fallar, se ve antes de ejecutar.
- **Módulo `lienzo`** para dibujar: `linea`, `rect`, `circulo`, `texto`, `limpiar` y `esperar(segundos)`. Tiene su categoría de bloques y una pestaña "Lienzo" que se actualiza en cada paso del depurador.
- **`turtle` compatible** sobre el mismo lienzo: `forward`, `left`, `goto`, `circle`, `color`, `begin_fill`/`end_fill`, `write`, `speed`, `Screen().bgcolor`… con la tortuga visible y animada, y su propia categoría de bloques. No incluye eventos (`onclick`, `onkey`).
- **Límites de ejecución (§5):** el watchdog corta un programa que corre sin parar (por defecto 10 s, configurable en la barra para la sesión; no cuenta la espera de `input()` ni las pausas). En Chromium, si la memoria del intérprete crece de forma anómala, se reinicia.
- **Ejecutar y depurar** en Pyodide, dentro de un Worker:
  - consola con `input()` interactivo;
  - Paso, Entrar y Salir (F10, F11, Shift+F11), con una pausa extra al retornar de una función que muestra el valor devuelto;
  - breakpoints desde el margen;
  - la sentencia activa se resalta en el texto y en los bloques. Las dos vistas siguen editables durante la sesión: lo que corre es la versión de cuando empezó, y el resaltado sigue a la sentencia aunque el texto cambie. Los breakpoints que se cambian en una pausa rigen desde el paso siguiente, y uno puesto con el programa corriendo lo detiene en el acto (en el Modo A);
  - los controles del depurador son botones con ícono (Continuar, Paso, Entrar, Salir, Terminar), con el atajo en el tooltip;
  - inspector de variables que marca cuando dos nombres apuntan al mismo objeto;
  - errores con la subexpresión exacta resaltada y una explicación en español de [friendly-traceback](https://github.com/friendly-traceback/friendly-traceback) (qué pasó y una sugerencia, con los nombres y valores del programa), con el mensaje original de Python debajo;
  - [snoop](https://github.com/alexmojaki/snoop): `import snoop` y `@snoop` sobre una función muestran en la consola cada línea que corre y cómo cambian sus variables;
  - Terminar (Shift+F5), que corta incluso un bucle infinito.
  - Al depurar, pausa donde se lanza una excepción que nadie atrapa, para mirar las variables antes de que el programa termine.
  - Breakpoints también desde el menú contextual del bloque.

El IDE elige el mejor modo de §3.2 según el entorno:

- **Modo A:** completo. Necesita `crossOriginIsolated`; el servidor de desarrollo y `vite preview` envían los headers COOP/COEP.
- **Modo B:** sin memoria compartida, con un Service Worker.
- **Modo C:** mínimo. La entrada se precarga y no hay paso a paso.

La variante JSPI se prueba con `?jspi=1`.

En un hosting estático que no envía COOP/COEP, el Service Worker agrega esos headers y la página queda en Modo A tras una recarga. Además, el Service Worker cachea Pyodide.

**Seguridad (§5):**
- **Archivos externos:** un `.py` abierto con "Abrir .py" (o llegado por un enlace) se considera externo, marca que es de cada archivo, y se ejecuta en un `iframe` con `sandbox` y origen opaco, sin acceso a los proyectos guardados ni a la red fuera del origen del IDE. Para eso, el hosting tiene que servir el Worker y Pyodide con CORS (`Access-Control-Allow-Origin`).
- **Gancho de importación:** bloquea `js`, `pyodide` y `micropip`. Es solo defensa en profundidad.
- **Watchdog:** corta `RUN` después de 10 s de CPU continua.

## Requisitos

- Node.js 22 o más nuevo.
- [uv](https://docs.astral.sh/uv/), para el servidor local en Python.
- `python3` (3.12 o más nuevo) para los tests: CPython es el juez de equivalencia de SPEC §1.2.
- Google Chrome para las pruebas de punta a punta (o la variable `CHROME_PATH`).

## Uso

```sh
npm install
npm run dev          # servidor de desarrollo de Vite (con recarga en caliente)
npm run build        # chequeo de tipos y build estático en dist/
```

### Publicación

Cada push a `main` publica el build en GitHub Pages, en <https://ingcom-unrn.github.io/hijitus/> (`.github/workflows/pages.yml`). Pages no envía COOP/COEP: los agrega el Service Worker, y la página queda aislada después de una recarga. Para construir bajo otra ruta: `HIJITUS_BASE=/ruta/ npm run build`.

### Servidor local con uv

Para probar el build tal como se despliega, hay un servidor local en Python gestionado con [uv](https://docs.astral.sh/uv/) (`pyproject.toml`, código en `devserver/`). Sirve `dist/` con COOP/COEP (Modo A), CORS (para el `iframe` aislado de entregas de terceros), los tipos MIME correctos y caché larga para los assets con hash:

```sh
uv run hijitus-serve --build       # compila y sirve en http://127.0.0.1:8000/
uv run hijitus-serve --port 9000   # sirve el dist/ existente en otro puerto
uv run hijitus-serve --no-coi      # sin COOP/COEP, para probar los Modos B y C
npm run serve                      # igual que la primera línea
uv run pytest                      # pruebas del servidor
```

## Tests

```sh
npm test                                   # suite unitaria
npx vitest run test/roundtrip.test.ts      # un archivo
npx vitest run -t "localidad"              # tests por nombre
npm run test:e2e                           # navegador sin interfaz (Chrome)
BROWSER=firefox npm run test:e2e           # la misma suite en Firefox (o webkit)
node tools/bench.mjs --cpu 4 --mbps 10     # métricas de §6.1 (ver docs/rendimiento.md)
PBT_CASES=10000 npx vitest run test/property.test.ts   # cantidad de casos de CI
```

La suite verifica las cuatro propiedades del contrato de round-trip (SPEC §1.2) contra CPython:

- sobre el corpus de `test/corpus/`: 55 programas escritos a mano y 300 sintéticos en `test/corpus/sintetico/`, generados por `python3 tools/gencorpus.py` con estilos de alumno variados (no reemplazan a los ejercicios reales del curso);
- sobre workspaces aleatorios (pruebas basadas en propiedades, con semilla fija);
- sobre mutaciones aleatorias de bloques (borrar, mover, editar, insertar).

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/sync/` | Núcleo de sincronización, sin dependencias de interfaz. Contiene el parser Tree-sitter (`P`), el traductor a bloques (`B`), el generador de texto canónico (`G`), la reconciliación de IDs, los parches y la impresión que reutiliza el texto fuente. |
| `src/blocks/` | El set de bloques propio, la conversión entre el modelo y el JSON de Blockly, y el redibujo incremental. |
| `CHANGELOG.md` | Cambios por versión ([SemVer](https://semver.org/lang/es/)); la disciplina de lanzamiento está en AGENTS.md, y `tools/changelog.py` arma el borrador desde el último tag. |
| `src/runtime/` | Ejecución y depuración. Contiene el protocolo entre hilos, el Worker con Pyodide, el arnés de `sys.monitoring` (`harness.py`), el host del lado de la UI, el mapa de posiciones, el catálogo de errores en español y la explicación de friendly-traceback (`amigable.py`). |
| `src/app/` | La página prototipo con CodeMirror 6 y Blockly. |
| `devserver/` | Servidor local en Python (uv): `hijitus-serve`. |
| `tools/pyequiv.py` | Juez de equivalencia: `ast.dump` más los comentarios de `tokenize`. |
| `test/` | Tests unitarios, el corpus de round-trip y, en `test/e2e/`, las pruebas en navegador. |
| `bugs/` | Reportes de bugs de dependencias, como una divergencia de tree-sitter-python con CPython. |

[`AGENTS.md`](AGENTS.md) tiene los comandos, las invariantes que no se rompen y las convenciones de trabajo, y enlaza el detalle de cada área en [`docs/arquitectura/`](docs/arquitectura/).
