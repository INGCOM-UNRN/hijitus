# hijitus — Especificación de IDE bidireccional Python ↔ Bloques

Nov 24, 2026 · @Martín René

## 0. Problema, objetivo, alcance y no-objetivos

**Problema.** En primer año de programación, los entornos puramente de bloques (como Scratch) no transfieren la sintaxis ni la semántica de Python real, mientras que los editores de texto puros imponen una barrera sintáctica temprana y no muestran el flujo ni el estado de ejecución con claridad. Los conversores unidireccionales o con generación de código no idiomático rompen la equivalencia con CPython y obligan al alumno a reescribir sus hábitos al pasar a texto.

El producto (**hijitus**) es un IDE web estático donde un alumno de primer curso escribe Python real en texto o en bloques, ve ambas vistas sincronizadas y depura paso a paso con el resaltado simultáneo en las dos.

**Usuarios.** Alumnos sin experiencia previa (primario) y docentes que preparan ejercicios y abren entregas (secundario).

**Objetivo pedagógico.** Transferencia de bloques a texto: el alumno debe terminar el curso escribiendo Python sin bloques. Por eso los bloques muestran la sintaxis Python (`while`, `for x in range(...)`, `def`), no frases en lenguaje natural. Las ayudas y mensajes de error van en español.

**Dentro del alcance (v1).**

- Proyectos con varios archivos `.py` independientes: cada uno se ejecuta y se depura solo, sin imports entre ellos (los imports están en el ROADMAP). Ver §6.2 y `docs/banco-ejercicios.md` §4.2.
- Sincronización texto ↔ bloques sobre el subconjunto de §1, con bloque opaco para lo demás.
- Ejecución y depuración por sentencia, con `input()` interactivo.
- Inspector de variables con detección de aliasing.
- Persistencia local y descarga/carga de `.py`.

**No-objetivos (v1).**

- Compatibilidad con proyectos `.sb3` de Scratch o con su modelo de sprites y eventos concurrentes.
- Varios archivos e `import` entre módulos del alumno.
- Paquetes de terceros vía `micropip`.
- Colaboración en tiempo real, backend de entregas o calificación automática.
- Depuración por subexpresión con valores intermedios (queda para v2; ver §4 para la parte barata que sí entra).

## 1. Subconjunto del lenguaje y contrato de round-trip

La equivalencia se define sobre el árbol sintáctico, no sobre el texto. Todo lo que esté fuera del subconjunto se conserva intacto en un bloque opaco; nunca se pierde código.

### 1.1 Subconjunto con bloque propio

| Categoría | Con bloque propio | Fuera (va a bloque opaco) |
| --- | --- | --- |
| Literales y expresiones | `int`, `float`, `str`, `bool`, `None`; aritméticos, relacionales, lógicos; f-strings cuyos campos sean un nombre o un acceso `a[i]` / `a.b` | Walrus `:=`, f-strings con expresiones o format spec arbitrarios, operador ternario (v2) |
| Asignación | `=` y aumentada sobre nombre, `a[i]`, `d[k]` u `obj.attr` (M23); unpacking de nombres simples (`a, b = b, a`) | Unpacking anidado o con `*`, `global` / `nonlocal` |
| Control de flujo | `if/elif/else`, `while`, `for x in range(...)`, `for x in iterable`, `for k, v in d.items()`, `for i, x in enumerate(...)`, `break`, `continue`, `pass` | `else` en bucles, `match/case`, comprensiones |
| Datos | `list` y `dict`: literal, acceso, `append`, `pop`, `insert`, `in`, `len`, `keys/values/items`; slicing `a[i:j]` con límites opcionales; tuplas solo como resultado de `return a, b` o de unpacking | `set`, slicing con paso, métodos fuera de la lista |
| Funciones | `def` con parámetros posicionales, `return`, recursión; el punto de entrada `if __name__ == "__main__":`; clases simples (M23): `class C:` o `class C(Base):` con sus métodos y `self.x` | Valores por defecto (v2), `*args`, `**kwargs`, `lambda`, decoradores, generadores, clases con varias bases, argumentos por nombre (`metaclass=`) o decoradores |
| E/S y stdlib | `print` (con `sep`/`end`), las funciones de `lienzo` con sus argumentos por nombre (`color`, `grosor`, `relleno`, `tamaño`) y las de `turtle` (`circle` con `extent`/`steps`, `write` con `move`/`align`/`font`), `input`, `int`, `float`, `str`, `round`, `abs`, `min`, `max`, `sum`, `range`; `import math`, `import random` y sus funciones más usadas | Cualquier otro `import`, archivos, `try/except` (bloque opaco en v1; candidato a bloque propio en v2) |

### 1.2 Contrato formal

Sean `P` = parser (texto → árbol), `B` = traductor (árbol → bloques), `G` = generador (bloques → texto), y `≈` = igualdad de AST de CPython (`ast.dump` sin posiciones) más igualdad de la lista de comentarios.

1. **Texto → bloques → texto:** para todo programa válido `s`, `P(G(B(P(s)))) ≈ P(s)`. El texto puede cambiar de formato; el significado y los comentarios no.
2. **Bloques → texto → bloques:** para todo workspace completo `w`, `B(P(G(w)))` tiene la misma estructura que `w` (mismos tipos de bloque, mismos campos, mismo anidamiento).
3. **Sin pérdida:** un nodo fuera del subconjunto se convierte en bloque opaco con su texto fuente literal, y `G` lo reemite byte a byte.
4. **Localidad:** editar un bloque reescribe solo el rango de texto de la sentencia afectada (§2.2); el resto del archivo queda byte a byte igual.

Estas propiedades se verifican con pruebas basadas en propiedades sobre un corpus (§6).

El punto de entrada `if __name__ == "__main__":` (sin `elif` ni `else`, con cualquiera de las comillas y en cualquier orden) se dibuja con un bloque propio, `py_main`, que no tiene nada que editar en la cabecera. En el modelo sigue siendo un `if`, así que no cambia nada del contrato: la comparación original se conserva y se reemite igual. Un bloque nuevo emite `if __name__ == "__main__":`. Como el programa corre con `__name__` igual a `"__main__"`, el cuerpo siempre se ejecuta.

### 1.3 Bloque opaco

- Existe en dos formas: **sentencia** (encastra en pilas) y **expresión** (encaja en un hueco de valor, p. ej. una comprensión como argumento).
- Envuelve el nodo más chico posible. Un `try/except` es opaco, pero si su cuerpo se puede representar, v2 podrá abrirlo; en v1 todo el `try` va como texto.
- Es editable como texto dentro del bloque, con resaltado de sintaxis. Si el texto editado entra en el subconjunto, se convierte en bloques normales.
- Las variables que asigna se registran en el modelo de variables (§1.5) analizando su árbol de Tree-sitter, para que aparezcan en los menús.

### 1.4 Bloques y generadores propios

No se usan los bloques estándar de Blockly para listas, texto, matemática ni variables. Se define un set propio (~40 bloques) cuyo generador emite exactamente la forma canónica de §2.2. Si se reutiliza alguno estándar, se fija `oneBasedIndex: false` y se reemplaza su generador. Prohibido emitir funciones auxiliares, declaraciones `x = None` iniciales o importaciones implícitas.

### 1.5 Modelo de variables y alcance

- Las variables se derivan del código, no se declaran en un panel global: un nombre existe en el ámbito donde se asigna (módulo, o función si se asigna dentro de ella o es parámetro).
- El menú de un bloque de variable solo ofrece los nombres visibles en su posición.
- Si una función asigna un nombre que también es global, el bloque muestra un aviso: "esto crea una variable local nueva". Es la explicación anticipada de `UnboundLocalError` sin introducir `global`.
- Renombrar una variable desde bloques renombra solo las referencias de ese ámbito.

## 2. Modelo de sincronización

El texto es la única fuente de verdad y el único historial de deshacer; los bloques son una vista que se reconcilia de forma incremental y que, al editarse, produce parches de texto acotados a una sentencia.

### 2.1 Un solo parser para la sincronización

- **Tree-sitter-python (WASM) en el hilo principal** para toda la sincronización en vivo. Da un árbol concreto con comentarios, rangos exactos, recuperación de errores y parseo incremental. No depende de que Pyodide haya terminado de cargar.
- **CPython (`compile()` en el Worker) es el juez final** antes de ejecutar. Si Tree-sitter acepta algo que CPython rechaza, se muestra el error de CPython y no se ejecuta.
- La versión de la gramática se fija a la versión de Python de Pyodide (f-strings PEP 701 en 3.12+). Una prueba de conformidad compara ambos parsers sobre el corpus de §6.
- Se elimina el uso de `ast` + `tokenize` para sincronizar.

### 2.2 Edición desde bloques: parches por sentencia

1. Cada bloque de sentencia conoce su rango en el texto (por el mapa de §4.3).
2. Al editar un bloque, `G` genera solo esa sentencia en forma canónica, con la sangría de su posición.
3. El cambio entra como una transacción de CodeMirror que reemplaza ese rango. El resto del archivo no se toca.
4. Mover una pila es un parche de corte y pegado con re-sangrado, usando los rangos de Tree-sitter para excluir líneas internas de literales string multilínea y el contenido interno de bloques opacos.
5. **Deshacer unificado:** como toda edición es una transacción de CodeMirror, Ctrl+Z en cualquiera de las dos vistas usa el mismo historial. Se desactiva el undo propio de Blockly.

No se reformatea el archivo entero en cada edición. Un botón "Formatear" opcional aplica `ruff format` (compilado a WASM) a pedido.

### 2.3 Comentarios

| Ubicación en el texto | Representación en bloques |
| --- | --- |
| Línea propia entre sentencias | Bloque de comentario en la pila |
| Al final de una sentencia | Propiedad del bloque, visible como globo o insignia |
| Dentro de una expresión multilínea | Se conserva dentro del rango; si el bloque se edita, se mueve al final de la sentencia y se avisa |
| Docstring | Campo de texto del bloque `def` |

### 2.4 Reconciliación: IDs estables

Tras cada parseo (con debounce base de 300 ms en edición normal), el árbol nuevo se compara con el anterior mediante un diff de secuencias (Myers / LCS) sobre `(tipo de nodo + hash del texto normalizado)`, desambiguando sentencias idénticas por orden relativo de ocurrencia. Lo emparejado conserva su ID de bloque, y con él breakpoints, selección, estado colapsado y posición. Solo se vuelven a dibujar los subárboles que cambiaron. Los eventos de Blockly que genera la sincronización se agrupan y no vuelven a disparar la sincronización inversa.

### 2.5 Estados incompletos

| Estado | Comportamiento |
| --- | --- |
| Texto con error de sintaxis mientras se tipea | Nada cambia durante 600 ms (ventana de tolerancia ante error, mayor al debounce base de 300 ms). Si el error persiste, los bloques afectados se atenúan, se marca la línea y la vista de bloques queda de solo lectura. El resto del árbol previo se conserva. |
| Hueco de valor vacío en un bloque | Se emite el identificador centinela `___`. El texto sigue siendo Python válido y la sincronización no se corta. `B` reconvierte `___` en hueco vacío. `RUN` se niega a ejecutar si hay algún `___` y resalta el hueco. Si el alumno escribe `___` a mano en el texto, el editor muestra un aviso de identificador reservado. |
| Cuerpo de `if`/`while`/`def` vacío | Se emite `...` (`Ellipsis`, fuera del subconjunto de bloques propios); `B` reconvierte `...` como única sentencia del cuerpo en cuerpo vacío, preservando el bloque `pass` explícito. |
| Bloque de valor suelto en el lienzo | Se marca como borrador (bloque deshabilitado) y se emite al final como comentario `# [borrador] <expr>`. `B` reconoce el marcador y lo recrea deshabilitado; los `# [borrador]` ya presentes en el texto conservan su posición original. |
| Varias pilas de sentencias sueltas | Todas son código de módulo. Su orden en el texto es el orden vertical en el lienzo; arrastrar una pila arriba o abajo de otra reordena el texto. |
| Pila deshabilitada a mano | Igual que borrador: cada línea de la pila se comenta con el prefijo `# [borrador] ` preservando su sangría relativa, y no se ejecuta. |

Así todo estado del lienzo tiene un `.py` válido y exportable, y no existe ningún estado que solo viva en bloques.

### 2.6 Layout del lienzo

Las posiciones de las pilas no van en el `.py`. Se guardan aparte en IndexedDB, asociadas a la clave estable de §2.4. Al abrir un `.py` sin layout guardado, se aplica un layout automático determinista: definiciones de función en una columna a la izquierda y el código de módulo a la derecha, en orden de texto.

## 3. Arquitectura y stack

La sincronización corre íntegramente en el hilo principal sin depender de Pyodide; el Worker de ejecución solo recibe código y órdenes, y devuelve estado. El aislamiento entre orígenes no es un requisito duro: el IDE detecta las capacidades del navegador y elige el mejor modo disponible.

```mermaid
flowchart TD
    subgraph MainThread["Hilo principal (UI)"]
        CM["CodeMirror 6 (fuente de verdad)"]
        BL["Blockly (vista sincronizada)"]
        TS["Tree-sitter-python WASM"]
        IDB["IndexedDB (proyectos, layout, historial)"]
        CM <-->|"Transacciones y rangos"| TS
        TS <-->|"Reconciliación incremental"| BL
        CM -->|"Autoguardado"| IDB
        BL -->|"Layout"| IDB
    end

    subgraph WorkerPool["Workers de ejecución"]
        WA["Worker activo: Pyodide + sys.monitoring"]
        WR["Worker de reserva (opcional por RAM)"]
    end

    SW["Service Worker (caché PWA, COOP/COEP, sync-message)"]

    MainThread -->|"postMessage (start, código, breakpoints)"| WA
    WA -->|"postMessage (paused, stdout/stderr, finished)"| MainThread
    MainThread <-->|"SharedArrayBuffer + Atomics (Modo A)"| WA
    MainThread -->|"Transferencia OffscreenCanvas (F3)"| WA
    WA <-->|"XHR síncrono (Modo B)"| SW
    SW <-->|"sync-message"| MainThread
    MainThread -.->|"Promoción tras terminate()"| WR
```

El parseo y la reconciliación nunca esperan a Pyodide; el Worker solo recibe código y órdenes, y devuelve estado.

### 3.1 Componentes

| Capa | Tecnología | Nota |
| --- | --- | --- |
| Editor de texto | CodeMirror 6 | Fuente de verdad e historial único de deshacer |
| Parser de sincronización | Tree-sitter-python WASM, hilo principal | Incremental; gramática fijada a la versión de Python de Pyodide |
| Editor de bloques | Blockly, renderer `zelos`, set de bloques propio (§1.4) | Serialización JSON solo para el layout, no para el programa |
| Runtime | Pyodide en un Web Worker dedicado | Versión fijada (Python >= 3.12); se actualiza solo con el corpus de §6 en verde |
| Worker de reserva | Segundo Worker con Pyodide precargado | Reemplaza al activo tras un `terminate()` sin esperar la carga; se desactiva la precarga si falla la instanciación o bajo presión de memoria detectada de forma best-effort (en navegadores que lo expongan, como Chromium en equipos de 4 GB RAM) |
| Formateador opcional | `ruff format` WASM | Solo a pedido |
| Persistencia | IndexedDB (en lugar de `localStorage`, por su límite de ~5 MB y API síncrona bloqueante) | Proyectos, layout, historial de versiones local (con poda LRU si se alcanza cuota) |
| Hosting | Estático + Service Worker (PWA) | Cachea Pyodide y Tree-sitter; inyecta COOP/COEP cuando hace falta |

### 3.2 Modos de ejecución según el entorno

Al arrancar, el IDE detecta qué primitivas tiene y elige el mejor modo. El modo activo se muestra en la barra de estado.

| Modo | Requisito | `input()` | Paso a paso | `Stop` |
| --- | --- | --- | --- | --- |
| A — completo | `crossOriginIsolated === true` (headers del servidor o `coi-serviceworker`) | Síncrono con `Atomics.wait` | Sí | Interrupt buffer, luego `terminate()` |
| B — sin memoria compartida | Service Worker activo | Síncrono vía XHR síncrono interceptado por el SW (`sync-message`); long-polling en tramos de 15 s (el SW responde antes del timeout y el Worker reintenta en bucle) | Sí, más latencia por paso | Canal de control en pausa/`input()`; `terminate()` directo si está corriendo (+ Worker de reserva) |
| C — mínimo | Nada de lo anterior (iframe restringido, `file://`) | Entrada precargada en un cuadro de texto antes de ejecutar (`EOFError` con mensaje en español si se agotan las líneas) | No | `terminate()` |

Una variante con JSPI (`run_sync` de Pyodide) puede sustituir a B en navegadores que lo soporten; se evalúa con un prototipo antes de comprometerla.

**Embebido en un LMS.** Dentro de un iframe de Moodle u otro LMS, el aislamiento entre orígenes suele fallar. El IDE detecta el iframe y ofrece "Abrir en pestaña nueva" para pasar a modo A.

**Modo aislado para entregas de terceros (`iframe` `sandbox`).** Cuando se ejecuta un `.py` externo en un `iframe` `sandbox` sin `allow-same-origin` (origen opaco `null`), el Service Worker del IDE no controla ese origen:
- Con `crossOriginIsolated` activo (heredado del padre y assets servidos con `CORS` + `CORP: cross-origin`), opera en **Modo A aislado**: el `iframe` instancia su Worker mediante `blob:` URL, crea su propio `SharedArrayBuffer` local y un script puente traduce `postMessage` del padre a `Atomics.notify`.
- Sin `crossOriginIsolated`, **Modo B no está disponible** (el SW no intercepta orígenes opacos) y el entorno aislado degrada a **Modo C**.

**Recursos externos.** Con COEP activo, todo recurso de otro origen debe enviar CORP o CORS. Se sirven Pyodide, Tree-sitter y fuentes desde el mismo origen para no depender de un CDN.

### 3.3 Salida gráfica (F3 / post-v1)

- `turtle` no funciona en Pyodide porque depende de Tk. Se provee un módulo propio, `lienzo`, con una API imperativa mínima: `linea`, `rect`, `circulo`, `texto`, `limpiar`, `esperar(segundos)`, y opcionalmente un subconjunto compatible con `turtle` encima.
- El canvas se transfiere al Worker como `OffscreenCanvas`, así el dibujo es síncrono desde Python y se ve en cada paso del depurador.
- `esperar` y `time.sleep` se implementan con `Atomics.wait` con timeout (modo A) o con el mecanismo del modo B. Nunca con espera activa. En modo C no están disponibles con bloqueo síncrono (se muestra un aviso de modo mínimo).
- Cada primitiva tiene su bloque, en una categoría aparte.

## 4. Motor de depuración

La depuración es por sentencia en v1, con `sys.monitoring` para que ejecutar sin depurar no pague el costo del trazado, y con resaltado de la subexpresión que falla gracias a las posiciones de columna de CPython.

### 4.1 RUN y DEBUG son modos distintos

| Modo | Eventos activos | Costo esperado |
| --- | --- | --- |
| RUN sin breakpoints | Ninguno | Velocidad nativa de Pyodide |
| RUN con breakpoints | `LINE` solo en el código del alumno; cada línea sin breakpoint devuelve `DISABLE` la primera vez | Casi nulo tras la primera pasada |
| DEBUG (paso a paso) | `LINE`, `PY_START`, `PY_RETURN`, `RAISE` en el código del alumno | Alto, aceptable porque hay una persona pulsando |

El código del alumno se compila con nombre de archivo `<alumno>` y todo filtro de frames usa ese nombre. Se exige Python >= 3.12 en Pyodide para contar de forma nativa con `sys.monitoring` (PEP 669), gramática PEP 701 y posiciones de columna PEP 657; no se mantiene respaldo con `sys.settrace`.

### 4.2 Semántica de los comandos

- **Step Into:** pausa en el próximo evento de línea en cualquier frame del alumno.
- **Step Over:** pausa en el próximo evento de línea con profundidad de pila menor o igual a la actual.
- **Step Out:** pausa en el primer evento de línea con profundidad menor a la actual.
- **Continue:** corre hasta el próximo breakpoint, excepción o fin.
- **Al retornar de una función** se hace una pausa extra que muestra el valor devuelto. Es uno de los conceptos que más cuesta en primer año.
- **Cabeceras de bucle:** se pausa en la cabecera en cada iteración y se resalta solo la cabecera del bloque (estilo propio, no el contorno completo que dibuja `highlightBlock`).

### 4.3 Mapa de posiciones

- Se indexa por rango (línea y columna de inicio y fin), no por número de línea. Incluye sentencias y bloques de valor.
- La sentencia activa se determina con `frame.f_lasti` y `code.co_positions()`, lo que resuelve varias sentencias en una misma línea. Los `col_offset` / `end_col_offset` de CPython (en bytes UTF-8) se convierten a unidades de código UTF-16 usando el texto de la línea antes de consultar el mapa (que alinea con Tree-sitter y CodeMirror 6).
- Se regenera tras cada sincronización exitosa y se congela durante una sesión de depuración.

### 4.4 Edición y breakpoints

- Durante una sesión, el texto y los bloques siguen editables. Lo que corre es la versión del programa de cuando empezó la sesión: las posiciones de cada pausa se calculan sobre ese texto congelado (§4.3) y se trasladan al texto actual con las ediciones hechas desde entonces. La primera edición de la sesión avisa en la consola que los cambios valen desde la próxima ejecución. El botón "Terminar" corta la sesión.
- Los controles del depurador (continuar, paso, entrar, salir, terminar) son botones con ícono, con su nombre y su atajo en el tooltip.
- Un breakpoint se guarda como rango de CodeMirror (se desplaza solo con las ediciones) y como ID de bloque (estable por §2.4). Se puede poner desde el margen del texto o desde el menú contextual del bloque; se ve en ambos.
- Los breakpoints que se ponen o se quitan durante una pausa rigen desde el comando siguiente: viajan con él, trasladados al texto congelado. Un breakpoint en una línea escrita durante la sesión no cuenta, porque esa línea no existe en lo que corre.
- En el Modo A, un breakpoint que se pone con el programa corriendo (por ejemplo, en un bucle largo, en RUN o tras Continuar) lo detiene en el acto: la UI avisa con una señal propia por el interrupt buffer (§4.5). En B y J no hay canal mientras el programa corre, así que rige desde la próxima pausa.

### 4.5 Protocolo entre hilos

| Mensaje | Dirección | Contenido |
| --- | --- | --- |
| `start` | UI → Worker | Código, modo, breakpoints, límites de serialización |
| `paused` | Worker → UI | Razón (paso, breakpoint, retorno, excepción), posición, pila, variables |
| `stdout` / `stderr` | Worker → UI | Texto, en lotes |
| `input_request` | Worker → UI | Texto del prompt |
| `finished` | Worker → UI | Normal, error (con traceback mapeado) o detenido |
| Comando de control | UI → Worker, por memoria compartida o canal del modo B | `STEP_INTO`, `STEP_OVER`, `STEP_OUT`, `CONTINUE`, `STOP` + número de secuencia |

### 4.6 Detener la ejecución

1. **En pausa o esperando `input()`:** la UI envía `STOP` por el canal de control. El tracer o el `input` lanzan una excepción interna que hereda de `BaseException` y termina limpio.
2. **Corriendo:** se escribe en el interrupt buffer de Pyodide, que produce `KeyboardInterrupt`.
3. **Si en 1 s no terminó** (aplica a cualquier estado de `STOP`: corriendo, en pausa o esperando `input()`, por ejemplo ante un `except:` en un bloque opaco): `worker.terminate()` y se promueve el Worker de reserva.

### 4.7 Inspección de estado

- Solo frames del alumno. En globales se ocultan módulos, builtins, nombres con doble guión bajo y objetos del harness.
- Límites por instantánea: profundidad 3, 100 elementos por contenedor, 200 caracteres por string, 64 KB en total. Lo cortado se indica.
- Se conserva el `id()` de listas y diccionarios y se marcan los ciclos.
- Panel opcional de memoria estilo Python Tutor (F3 / post-v1): variables a la izquierda, objetos a la derecha, flechas de referencia. Hace visible el aliasing.

### 4.8 Errores de ejecución

- Se toma el último frame `<alumno>` del traceback.
- Con las posiciones de columna de PEP 657 se resalta la subexpresión exacta que falló en el texto y su bloque de valor (por ejemplo, `lista[i]` dentro de una suma). Es la parte de bajo costo de la depuración por subexpresión (cuya versión completa con valores intermedios queda para v2, §0) y entra en v1.
- Un catálogo en español explica las ~15 excepciones más comunes de primer año. El mensaje original de Python queda visible debajo, para que el alumno aprenda a leerlo.
- Por encima del catálogo, friendly-traceback (en español) explica este error en particular: una sugerencia («¿Quieres decir `contador`?») y la causa, con los nombres y valores del programa. Si no reconoce el error, queda el catálogo. Su español mezcla tú y usted, a diferencia del voseo de la interfaz.
- `snoop` está disponible: `@snoop` sobre una función escribe en la consola, con otro color, cada línea que corre y cómo cambian sus variables. Complementa al depurador cuando conviene ver toda la ejecución de una vez.

### 4.9 Salida y recursión

- `stdout` se envía en lotes cada 16 ms o 4 KB. La consola guarda las últimas 10.000 líneas y avisa cuando descarta.
- **Terminal `>>>`:** debajo de la salida hay una terminal interactiva de Python, como la de CPython: cada entrada se compila con `codeop` en modo `single` (las expresiones muestran su valor) y una entrada incompleta sigue con `...` hasta la línea en blanco. Corre en el mismo Worker que el programa, así que `input()`, Terminar, el límite de tiempo, `lienzo`, `turtle` y el aislamiento de §5 valen igual; no se depura. Como en IDLE, después de ejecutar el programa la terminal trabaja en el espacio de nombres de esa ejecución (sus variables y funciones), y la próxima ejecución lo reemplaza. Un error en la terminal se explica en la consola pero no marca el editor, porque no es una posición del programa.
- `sys.setrecursionlimit` se fija a un valor medido como seguro en la versión de Pyodide elegida, para que la recursión infinita dé `RecursionError` y no rompa el intérprete.

## 5. Seguridad y aislamiento

El código del alumno se trata como no confiable, porque el docente abre entregas ajenas en el mismo navegador donde guarda sus propios proyectos.

**Modelo de amenaza.** Un `.py` abierto desde un archivo o enlace de un tercero. Desde Pyodide, `import js` da acceso al ámbito global del Worker: `fetch`, IndexedDB del mismo origen y `postMessage` hacia la UI.

| Riesgo | Control |
| --- | --- |
| Lectura o borrado de proyectos guardados | Al abrir un `.py` externo/de terceros, el Worker de ejecución se carga desde un `iframe` con `sandbox` sin `allow-same-origin` (origen opaco, sin acceso a IndexedDB ni almacenamiento del IDE; ver modos en §3.2). En proyectos propios, un gancho de importación bloquea `js`, `pyodide`, `pyodide_js` y `micropip` para el código `<alumno>` como defensa en profundidad. |
| Exfiltración por red | CSP con `connect-src 'self'` en el IDE principal. En el `iframe` `sandbox` de origen opaco (`null`), la CSP combina `connect-src` limitado al origen estático del IDE (y `blob:` si el loader de Pyodide lo requiere) para cargar los assets iniciales, `worker-src blob:` y `script-src` restringido al origen estático, `blob:` y `'wasm-unsafe-eval'`, sin datos privados en red en ese origen. |
| Mensajes falsos hacia la UI | La UI valida el esquema de cada mensaje del Worker y descarta lo que no encaje. Nunca interpreta como HTML lo que viene de `stdout`. |
| Agotamiento de recursos | Cortes de §4.6 y §4.9, watchdog de tiempo de ejecución en `RUN` (límite configurable por sesión, por defecto 10 s de CPU continua, suspendido en pausas de `DEBUG`), límite de recursión y límites de instantánea; donde esté disponible (Modo A en Chromium), heurística best-effort con `measureUserAgentSpecificMemory` para reiniciar el Worker ante crecimiento anómalo. |
| Programa o consigna en un enlace | El programa que trae un enlace (§6.2) es de un tercero: se marca como externo y corre en el `iframe` aislado, igual que un `.py` abierto. La consigna es Markdown no confiable: se arma con nodos del DOM, nunca con `innerHTML`; el HTML escrito en ella se ve como texto, un enlace solo se activa con `http`, `https` o `mailto`, y las imágenes se muestran como su texto alternativo. El texto comprimido del enlace tiene un tope de 1 MB al descomprimirse. Una consigna por dirección solo se descarga de `https`, del mismo origen del IDE o de `localhost`, sin cookies (`credentials: 'omit'`), con un tope de 1 MB y de 10 s; con la página aislada (COEP), un servidor de otro origen tiene que mandar CORS. Si más adelante se agrega una CSP con `connect-src 'self'`, hay que sumar los orígenes de consignas permitidos. |
| Escape por bloque opaco | Mismo aislamiento de origen y gancho de importación: el bloque opaco no ejecuta con más privilegios que el resto. |
| Apunte del curso (`HIJITUS_APUNTE`) | Quien publica en GitHub Pages del apunte puede ejecutar código sin aislamiento en hijitus (solo afecta a quien corre ese ejemplo; es el mismo equipo que publica hijitus). La dirección del apunte se fija en el build (`HIJITUS_APUNTE`) y ningún parámetro de la URL puede cambiarla; `#apunte=` solo elige un capítulo y una sección. El renderizador construye nodos DOM (nunca `innerHTML`) y muestra las figuras SVG como `<img>`, nunca SVG en línea. |

### 5.1 Contrato del Apunte (`apunte-v1`)

El panel «Apunte» consume un artefacto JSON versionado producido por el repositorio del apunte (`indice.json`, `paginas/<slug>.json` y `figuras/*.svg`). hijitus no interpreta MyST ni depende de su formato interno:

- `indice.json` declara `version` (`"<mayor>.<menor>"`, actualmente `"1.0"`), `paginas` (lista ordenada con `slug`, `titulo`, `grupo`, `archivo` y `secciones`), `glosario` (mapa `id → { termino, definicion, pagina, ancla }`) y `busqueda` (entradas por sección).
- `paginas/<slug>.json` contiene `version`, `slug`, `titulo`, `grupo`, `secciones` y `cuerpo` (árbol de nodos de bloque e inline del contrato: `encabezado`, `parrafo`, `codigo` con `modo: 'ejecutable' | 'fragmento'` y `entrada?`, `imagen`, `lista`, `cita`, `separador`, `tabla`, `aviso`, `desplegable`, `ejercicio`, `solucion`, `pestanas`, `grilla`, `definiciones`, `notaDef`, y nodos inline `texto`, `negrita`, `cursiva`, `codigoInline`, `mateInline`, `salto`, `notaRef`, `enlace`, `referencia`).
- Si la versión mayor de `indice.json` no coincide con `1`, hijitus rechaza la carga y muestra «Esta versión del apunte necesita actualizar hijitus».

El gancho de importación es defensa en profundidad contra acceso trivial, no un sandbox completo: Python permite recuperar módulos ya cargados mediante rutas indirectas (`sys.modules`, introspección vía `object.__subclasses__()`). Por eso el aislamiento real para entregas de terceros recae en el `iframe` `sandbox` con origen opaco; si el entorno donde corre el IDE impide crear dicho `iframe` aislado, la UI muestra una advertencia explícita antes de permitir la ejecución de archivos externos.

## 6. Requisitos no funcionales y aceptación

Cada requisito dice qué se mide, desde dónde hasta dónde y en qué equipo. Equipo de referencia: Chromebook o notebook de gama baja (4 núcleos, 4 GB de RAM), que es lo que hay en un aula.

### 6.1 Rendimiento

| Métrica | Medida desde → hasta | Objetivo (p95) |
| --- | --- | --- |
| Texto → bloques | Fin del debounce de 300 ms → bloques dibujados, programa de 300 líneas | < 50 ms |
| Bloques → texto | Evento de Blockly → transacción aplicada en CodeMirror | < 16 ms |
| Editor usable, primera visita | Navegación → texto y bloques editables, 10 Mbps | < 3 s |
| Pyodide listo, primera visita | Navegación → RUN habilitado, 10 Mbps | < 20 s, con barra de progreso |
| Pyodide listo, visita con caché | Navegación → RUN habilitado | < 4 s |
| Paso del depurador | Clic → resaltado en ambas vistas | < 100 ms (A), < 250 ms (B) |
| Stop | Clic → listo para ejecutar de nuevo | < 1,5 s en el peor caso |

Los objetivos de carga se ajustan tras medir el tamaño real de la versión de Pyodide elegida.

### 6.2 Compatibilidad, accesibilidad y persistencia

- **Navegadores:** últimas dos versiones de Chrome, Edge, Firefox y Safari, y ChromeOS. Se prueba cada modo de §3.2.
- **Interfaz estilo IDE:** barra de menús (Archivo, Editar, Ver, Ejecutar, Ayuda) con navegación por teclado según el patrón `menubar` de ARIA, y debajo una barra de herramientas con botones de ícono (abrir, descargar, deshacer, rehacer, formatear, ejecución y depuración, límite de tiempo, tema). Cada ítem de menú que repite un botón toma de él su efecto y su estado habilitado.
- **Enlaces:** "Copiar enlace" arma una URL con el programa y, si hay, la consigna en el fragmento (`#codigo=…&consigna=…`, comprimidos con deflate y en base64url), que no llega al servidor. Para escribir un enlace a mano existen `codigo-texto=` y `consigna-texto=`, con el texto plano codificado para URL. La consigna también puede ir como dirección de un `.md` (`consigna-url=`, codificada igual, o `consigna-url-texto=`), que se descarga al abrir el enlace; si el enlace trae la consigna como texto, gana el texto. Si la consigna se descargó de una dirección, "Copiar enlace" lleva la dirección y no el texto. Al abrir un enlace, el programa reemplaza al actual como una edición más (Ctrl+Z vuelve atrás y queda en el historial de versiones), se ejecuta aislado (§5) y el fragmento se borra de la barra de direcciones, para que recargar no pise el trabajo.
- **Consignas:** una pestaña "Consigna" muestra el enunciado del ejercicio en Markdown (títulos, énfasis, listas, tablas, citas, código con los bloques de Python coloreados y enlaces). Se carga desde un `.md`, desde una dirección (Archivo › Abrir consigna desde una dirección) o desde un enlace, y se guarda con el proyecto. La descargada guarda también su dirección: el panel la muestra con un botón para volver a descargarla, y sin conexión se sigue viendo la última.
- **Teclado:** F5 ejecutar o continuar, F10 Step Over, F11 Step Into, Shift+F11 Step Out, Shift+F5 Stop (convención de VS Code, la que el alumno va a encontrar después). Además, Ctrl+O abrir, Ctrl+S descargar, Shift+Alt+F formatear y Ctrl+` ir a la terminal. F10 no abre los menús (es Paso).
- **Accesibilidad:** navegación por teclado en Blockly con su plugin oficial. La vista de texto es el camino accesible completo para lectores de pantalla. Contraste WCAG AA en ambos temas.
- **Idioma:** interfaz, ayudas y catálogo de errores en español; palabras clave de Python sin traducir.
- **Proyectos y archivos:** un proyecto tiene uno o más `.py`, listados en el panel «Proyecto» a la izquierda del editor (se oculta con ☰) y en pestañas sobre el editor (Archivo › Nuevo archivo, Renombrar, Duplicar, Eliminar; Archivo › Proyectos… para cambiar de proyecto). Cada archivo tiene su historial de deshacer, sus breakpoints, su consigna, su marca de externo y su layout. Ejecutar y Depurar corren el archivo activo; mientras hay una ejecución en curso no se cambia de archivo ni de proyecto. Abrir `.py` agrega los archivos al proyecto, un enlace con programa lo abre en un archivo nuevo (`compartido.py`), y Archivo › Descargar el proyecto baja un `.zip`. Lo guardado antes de esta versión queda como `programa.py` de «Mi proyecto».
- **Persistencia y límites:** guardado automático tras 2 s sin cambios, historial local de las últimas 50 versiones por archivo, pedido de almacenamiento persistente al navegador y descarga/carga de `.py`. Si se alcanza la cuota de IndexedDB se aplica poda LRU sobre el historial antiguo con aviso al usuario. La sincronización en vivo está diseñada para programas de hasta 1.000 líneas (~500 bloques); por encima de ese umbral se desactiva la actualización automática de bloques mientras se escribe y se ofrece sincronización manual.

### 6.3 Criterios de aceptación

- [ ] **Corpus de round-trip:** al menos 300 programas (ejercicios reales del curso, programas con comentarios en todas las posiciones de §2.3, programas con construcciones fuera del subconjunto). Las cuatro propiedades de §1.2 se cumplen en el 100%. *(Pendiente: `test/roundtrip.test.ts` cubre 59 programas a mano y 300 sintéticos; faltan los 300 ejercicios reales del curso, M38.)*
- [x] **Pruebas basadas en propiedades:** generador de programas aleatorios dentro del subconjunto; 10.000 casos por corrida de CI sin fallas (`test/property.test.ts`, `.github/workflows/ci.yml`).
- [x] **Conformidad de parsers:** Tree-sitter y CPython coinciden en aceptar o rechazar cada archivo del corpus, más un set de casos límite de sintaxis (`test/conformance.test.ts`).
- [x] **Trazas de referencia del depurador:** para 50 programas (incluyendo líneas con caracteres no-ASCII como tildes, `ñ` y emojis antes de expresiones o subexpresiones fallidas), la secuencia esperada de pausas (posición, ID de bloque, razón) bajo cada comando coincide exactamente (`test/e2e/traces.e2e.test.ts`).
- [x] **Estados incompletos:** cada fila de §2.5 tiene una prueba de interfaz automatizada (`test/e2e/estados.e2e.test.ts`).
- [x] **Matriz de modos:** CI corre la suite en navegador sin interfaz con y sin aislamiento entre orígenes y sin Service Worker (`test/e2e/modes.e2e.test.ts`, `.github/workflows/ci.yml`).
- [x] **Seguridad:** prueba que un programa con `import js` o rutas indirectas (`sys.modules`, introspección vía `object.__subclasses__()`) no puede leer IndexedDB ni hacer `fetch` al abrir entregas externas en modo aislado (`test/e2e/security.e2e.test.ts`).

## 7. Fases y decisiones abiertas

Antes de construir se validan con prototipos descartables los cuatro supuestos de los que depende todo lo demás; si alguno falla, cambia la arquitectura y no solo un módulo.

### 7.1 Fases

1. **F0 — Prototipos de riesgo.** (a) Round-trip Tree-sitter ↔ 20 bloques propios con reconciliación de IDs. (b) Pausa con `Atomics.wait` + `sys.monitoring` en la versión de Pyodide elegida. (c) Modo B con XHR síncrono por Service Worker. (d) Variante JSPI. Salida: los cuatro funcionan, o se documenta la alternativa.
2. **F1 — Edición.** Sincronización completa (§1, §2), RUN con `input()` en los tres modos, persistencia, corpus de round-trip en CI.
3. **F2 — Depuración.** §4 completo (incluyendo inspector básico de variables con detección de aliasing), catálogo de errores, controles de §5.
4. **F3 — Extras (post-v1).** Módulo `lienzo`, panel gráfico de memoria estilo Python Tutor, formateador.
5. **v2.** `try/except` y valores por defecto con bloque propio; depuración por subexpresión con valores intermedios.

### 7.2 Decisiones abiertas

| Decisión | Opciones | Recomendación |
| --- | --- | --- |
| Versión de Python | 3.12 o 3.13, según Pyodide estable | La más nueva estable con `sys.monitoring`; congelarla por ciclo lectivo tras validar en F0 |
| Validación docente del texto de los bloques | Sintaxis Python pura vs. ayudas/etiquetas en español | Mantener sintaxis Python (§0) y validar comprensión en prueba piloto con docentes |

## 8. Alternativas consideradas

| Decisión | Alternativa descartada | Motivo del descarte y trade-off |
| --- | --- | --- |
| Runtime Python: **Pyodide (WASM)** | Skulpt / Brython | No implementan CPython completo (faltan `sys.monitoring`, PEP 657, semántica exacta de errores y stdlib). Se acepta mayor peso de descarga inicial (~10–20 MB cacheados en SW) a cambio de fidelidad 100% CPython. |
| Runtime Python: **Pyodide (WASM)** | MicroPython WASM | Subconjunto reducido de Python; sin `sys.monitoring` ni traceback con columnas PEP 657. |
| Runtime Python: **Pyodide (WASM)** | Backend remoto (contenedores) | Contradice el objetivo de IDE web estático sin infraestructura ni costo de servidor por alumno, y añade latencia de red por cada paso del depurador. |
| Editor de bloques: **Blockly (set propio)** | Droplet / editor de bloques desde cero | Droplet tiene mantenimiento estancado y menor soporte táctil/accesibilidad; construir un renderer + drag-and-drop desde cero multiplica el costo de desarrollo. Blockly con `zelos` y ~40 bloques propios da accesibilidad y layout probado sin arrastrar sus generadores heredados. |
| Editor de texto: **CodeMirror 6** | Monaco Editor | Monaco pesa significativamente más, tiene soporte móvil/Chromebook más pesado y su arquitectura de modelos acopla más el historial. CodeMirror 6 es modular, liviano y permite parches transaccionales acotados por rango. |
| Fuente de verdad y parser: **Texto + Tree-sitter WASM** | AST/JSON en bloques como fuente de verdad | Obliga a regenerar el texto completo en cada cambio (rompiendo formato/comentarios) y acopla la UI a la carga previa de Pyodide. |
| Fuente de verdad y parser: **Texto + Tree-sitter WASM** | `ast` + `tokenize` de CPython en Pyodide | Exige esperar a que Pyodide termine de cargar antes de mostrar bloques y carece de parseo incremental con recuperación de errores mientras se tipea. |
| Persistencia: **IndexedDB** | `localStorage` | `localStorage` es síncrono (bloquea el hilo principal) y tiene un tope de ~5 MB insuficiente para historial de 50 versiones y múltiples proyectos. |
| Persistencia: **IndexedDB** | Origin Private File System (OPFS) | Soporte desigual en versiones antiguas de Safari/iOS y API orientada a archivos planos; IndexedDB permite consultas indexadas por proyecto, versión y layout con soporte universal. |

## Apéndice A. Antipatrones y problemas de diseño evitados

Resumen de fallas típicas en IDEs Python ↔ bloques y dónde las resuelve esta especificación:

| # | Severidad | Antipatrón evitado | Por qué importa | Se resuelve en |
| --- | --- | --- | --- | --- |
| 1 | Crítica | Bloques incompletos y sueltos sin especificar | Blockly permite huecos vacíos, pilas flotantes y varias pilas en 2D. Nada de eso es Python válido ni tiene orden lineal. Es el estado más común de un alumno. | §2 |
| 2 | Crítica | Doble parser (`ast` + `tokenize` vs. Tree-sitter) | Dos parsers con gramáticas distintas divergen en los bordes; además `ast` exige tener Pyodide cargado antes de mostrar un bloque. | §2 |
| 3 | Crítica | Reformatear con `black` en cada edición | Cambia el texto del alumno sin que lo toque. La biyección real es AST ↔ bloques, con parches locales por sentencia. | §1, §2 |
| 4 | Alta | Regenerar IDs de bloques al re-parsear | Se pierden breakpoints, selección, bloques colapsados y el source map del debugger. | §2 |
| 5 | Alta | Generadores estándar de Blockly | Listas 1-indexed y código no idiomático (`x = None`, helpers). Contradice semántica CPython. | §1 |
| 6 | Alta | Variables globales de Blockly vs. scoping léxico | Sin modelar locales ni parámetros, el alumno no entiende `UnboundLocalError`. | §1 |
| 7 | Alta | Cross-Origin Isolation como requisito duro | `coi-serviceworker` falla dentro de iframes de un LMS (Moodle) y exige CORP/CORS. Se definen modos A, B y C. | §3 |
| 8 | Alta | Tracer `sys.settrace` en modo RUN | Frena la ejecución 10–50 veces; se separa RUN de DEBUG usando `sys.monitoring`. | §4 |
| 9 | Alta | `Stop` ignorado en pausa o `input()` | El interrupt buffer no se revisa en `Atomics.wait`; requiere canal de control explícito. | §4 |
| 10 | Alta | Sin aislamiento al abrir `.py` de terceros | `import js` accede a `fetch` e IndexedDB del mismo origen. | §5 |
| 11 | Media | Source map indexado solo por línea | Rompe con varias sentencias por línea (`a = 1; b = 2`) y sentencias multilínea. | §4 |
| 12 | Media | Edición durante una sesión de depuración | Desalinea el source map y los breakpoints. | §4 |
| 13 | Media | Descartar depuración de subexpresiones fallidas | Desde Python 3.11 (PEP 657) cada instrucción tiene posición de columna para resaltar la subexpresión que falló. | §4 |
| 14 | Media | Excluir unpacking simple teniendo `dict` | `for k, v in d.items()`, `a, b = b, a` y `return a, b` son de primer año. | §1 |
| 15 | Media | Salida masiva y recursión en WASM | Un `print` infinito satura `postMessage` y la recursión profunda puede romper el intérprete WASM. | §4, §6 |
| 16 | Media | Requisitos de rendimiento no medibles | Sin definir qué se mide, en qué hardware ni criterios de aceptación. | §6 |
| 17 | Media | `turtle` sin especificar en Pyodide | `turtle` depende de Tk (inexistente en Pyodide); exige `OffscreenCanvas` y definición de `sleep`. | §3 |
| 18 | Baja | Sin objetivo, usuarios, no-objetivos ni fases | Impide priorizar o decidir si los bloques muestran sintaxis Python o lenguaje natural. | §0, §7 |
