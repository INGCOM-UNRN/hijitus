# Propuesta: banco de ejercicios de Python y entorno de trabajo integrados

Estado: **propuesta**, sin implementar.

| Repositorio | Papel |
| :- | :- |
| **`INGCOM-UNRN/enunciados-python`** (nuevo; `~/dev/tools/python/contenido/enunciados`) | El banco y su sitio. Recibe el gimnasio del apunte. |
| **deckard** | `lenguaje: python` en el núcleo, el sitio y los botones. |
| **deckard-python** (`~/dev/tools/docente/contenidos/deckard-python`) | El soporte de Python de deckard y la semántica de los casos, que comparten hijitus y dredd. Especificación en su `docs/especificacion.md`. |
| **dredd** (`~/dev/tools/docente/evaluacion/dredd`) | La corrección: ingesta de las entregas de Moodle, casos, análisis con `ripley-py`, devoluciones y planilla. |
| **dibu** | Diagramas de flujo y tablas de escritorio, como SVG pre-generados. |
| **hijitus** | El entorno de trabajo: proyectos con varios archivos, guías, consignas, casos y entrega. La cuenta remota queda como plan (§8). |
| **apunte-ingreso** | El temario. El gimnasio se va al banco y queda un enlace. |

## 1. Objetivo

Un solo recorrido, sin salir de hijitus:

```
       apunte ──«Ejercicios para practicar»──▶ sitio del banco
                                                  │ «Abrir en hijitus»
                                                  ▼
 ┌──────────────────────────── hijitus ────────────────────────────┐
 │ Guía ▸ ejercicio ▸ consigna + código inicial ▸ pistas            │
 │ ▸ ejecutar / depurar ▸ Probar casos ▸ Entregar la guía (zip)     │
 │ «Ver en el sitio» · «Ver en el repositorio»                      │
 └───────────────┬─────────────────────────────────────▲──────────┘
                 │ zip                                  │ devolución
                 ▼                                      │
        tarea del campus (Moodle) ──dredd moodle ingest · eval · paquete──▶ calificador de Moodle
```

El sitio sigue siendo la puerta pública: se puede leer sin cuenta y se enlaza desde el apunte. hijitus es donde se trabaja.

Mientras no haya servidor (§8), los «cursos» son las **guías** publicadas por deckard (§4.1), y entregar es subir un zip a la tarea del campus (§6).

## 2. El banco `enunciados-python`

Tiene la forma del banco de C (`~/dev/tools/c/contenido/enunciados`):

```
enunciados-python/
├── temas.yaml
├── banco/<tema>/<id>/  ejercicio.yaml · enunciado.md · starter.py · solucion.py · diagramas/ · tests/
├── guias/              # una por capítulo y una por zona del gimnasio
├── .github/workflows/sitio.yml   # deckard bank lint · deckard verify · deckard export html → Pages
└── README.md
```

### 2.1 Temario

Los temas son las secciones del apunte, y la unidad es el capítulo:

| Unidad | Página del apunte | Temas |
|:--|:--|:--|
| 0 | `0_primeros_pasos.md` | `algoritmos`, `diagramas_flujo`, `pseudocodigo`, `prueba_escritorio` |
| 1 | `1_fundamentos.md` | `variables`, `tipos`, `operadores`, `entrada_salida`, `conversiones` |
| 2 | `2_control_flujo.md` | `condicionales`, `while`, `for`, `break_continue` |
| 3 | `3_estructuras.md` | `listas`, `tuplas`, `diccionarios`, `conjuntos` |
| 4 | `4_funciones.md` | `funciones`, `parametros`, `retorno`, `alcance`, `recursion` |
| A, B | `A_fstrings.md`, `B_excepciones.md` | `fstrings`, `excepciones` |

```yaml
sitios:
  apunte: https://ingcom-unrn.github.io/apunte-ingreso
  enunciados: https://ingcom-unrn.github.io/enunciados-python
  hijitus: https://ingcom-unrn.github.io/hijitus/           # nuevo
repositorio: https://github.com/INGCOM-UNRN/enunciados-python  # nuevo
lenguaje: python
facetas: [tipo, familia]
```

### 2.2 Familias: el gimnasio, movido al banco

| Familia | Origen | Ejercicios | Cómo se trabaja en hijitus |
|:--|:--|--:|:--|
| `programacion` | `programacion.md` | 16 | Ayuda decreciente en cinco niveles (`dificultad`). El `starter.py` lleva el esqueleto con `___`. |
| `parsons` | `parsons_python.md` | 22 | Las líneas mezcladas llegan como `# [borrador] …`: en la vista de bloques son bloques sueltos que se arrastran a su lugar. |
| `depuracion` | `debugging_python.md` | 18 | El `starter.py` trae el error, que se busca con el depurador. |
| `escritorio` | `escritorio_python.md` | 12 | La tabla (`trace_table` de dibu, con celdas para completar) se compara con el inspector, paso a paso. |
| `pseudocodigo` | `parsons_pseudo.md`, `escritorio_pseudo.md` | 32 | Solo en el sitio (`hijitus: false`). |
| `ia` | `uso_ia.md` | 15 | Solo en el sitio. |

**Migración.** Un script de una sola vez corta cada `### Ejercicio N:`. La solución pasa a `solucion.py`. Cada diagrama mermaid pasa a un bloque `{dibu}` con `type: flowchart`, con SVG pre-generado por `deckard exercise diagramas-dibu`. Los metadatos que propone el script se revisan a mano.

**Cómo quedó (fase 3):** 116 ejercicios en 15 temas, todos verificados con `deckard verify`. El gimnasio tenía 101 ejercicios fuera de `programacion.md`, no los ~120 que se estimaron.

- **Parsons:**
  - Cada línea simple es un borrador.
  - `if`, `while`, `for` y `def` llegan con el cuerpo vacío (`...`), con sus `elif`/`else` tomados de la solución.
- **Escritorio:**
  - La tabla de la solución del apunte se convierte en un `trace_table` (`variant: program`, `blankValues`).
  - La tabla completa va en `explicacion.md`, junto con la solución.
- **Depuración:** las soluciones que mostraban dos opciones en el mismo programa quedan con una en `solucion.py`; las dos siguen en la explicación.
- **Guías:** una por zona del gimnasio (`parsons-python`, `depuracion`, `escritorio-python`, `pseudocodigo`, `uso-ia`) y una por capítulo (`capitulo-1` a `capitulo-4`), además de `primeros-programas`.
- **Apunte:**
  - Se borró `enunciados/`.
  - Cada capítulo tiene su bloque «Ejercicios para practicar».
  - Los enlaces del texto van a las guías.
  - «Gimnasio de ejercicios» es un enlace al sitio.

En el apunte, `enunciados/` se reemplaza por una página que enlaza al sitio. Cada capítulo recibe su bloque «Ejercicios para practicar» con `deckard export apunte`. La entrada «Gimnasio de ejercicios» del TOC de `myst.yml` pasa a ser un enlace externo.

**Prerrequisito en dibu:** `flowchart` necesita las extensiones `break`/`continue`/`return` de `dibu/docs/python.md` §3 para los capítulos 2 y 4, y `trace_table` con la variante `program` (§4) para la familia `escritorio`.

## 3. deckard y el sitio

El detalle está en `deckard-python/docs/especificacion.md`. Resumen:

- **`lenguaje: python`** en el núcleo; `verify` y `lint` delegan en `deckard-python`.
- **`consignas/<tema>/<id>.hijitus.md`**:
  - consigna y pistas, sin solución;
  - con front matter (§4.3);
  - los diagramas como imágenes SVG con dirección absoluta.
- **Ficha `<id>.json`** con los casos públicos (`formato: 2`).
- **Botón «▶ Abrir en hijitus»:** `{sitios.hijitus}#consigna-url-texto=<.hijitus.md>&codigo=<starter.py>` (la dirección en texto plano, legible en el enlace). El código va comprimido como en `share.ts`; en Python, `zlib.compressobj(wbits=-15)`, con una prueba que decodifique en Node.
- **Botón «Ver en el repositorio»:** `{repositorio}/tree/<rama>/banco/<tema>/<id>` (`repositorio:` y `rama:` en la raíz de `temas.yaml`).
- **Python no lleva `.ripkg`.** `deckard verify` corre los casos con `deckard-python casos` (fase 1 de su especificación).
- **`explicacion.md`** acompaña a la solución en el sitio y nunca va al `.hijitus.md`.
- **La ficha** trae `comparar` y los casos públicos, para «Probar casos» (fase 4).
- **`export apunte`** enlaza en un banco de Python a las páginas de `export html` y a hijitus.
- **`catalogo.json`** (ya existe, con las guías): suma los campos de §4.1, que hijitus lee para sus guías.
- **Theme `unrn-ingreso`.**

## 4. Integración en hijitus

### 4.1 Guías: los «cursos» mientras no haya servidor

El docente ya arma las guías con deckard (`guias/<slug>/guia.yaml`), y el sitio las publica.

- La página de cada guía: por ejemplo, `https://ingcom-unrn-p1.github.io/enunciados/guias/entrega-1.html`.
- Las guías y sus ejercicios en `paquetes/catalogo.json`:

  ```json
  {"formato": 2, "ejercicios": [{"id": "par-o-impar", "titulo": "…", "md": "consignas/…/par-o-impar.md", …}],
   "guias": [{"id": "entrega-1", "nombre": "Entrega 1 — …", "pagina": "guias/entrega-1.html",
              "ejercicios": ["hola-mundo", "par-o-impar", …]}]}
  ```

GitHub Pages lo sirve con `Access-Control-Allow-Origin: *`; lo verifiqué el 2026-12-04. Por eso hijitus puede leerlo con la página aislada.

Mientras no haya servidor, la guía hace de «curso»: es la unidad que el docente asigna y el alumno entrega.

**Cómo llega una guía a hijitus.**

- La página de la guía tiene «▶ Trabajar en hijitus»: `{sitios.hijitus}#banco=<raíz del sitio>&guia=entrega-1`. Los dos van en texto plano en el fragmento, como `consigna-url-texto`.
- hijitus baja `<banco>/paquetes/catalogo.json` y abre la pestaña «Guía». La guía queda en «Archivo › Guías», para volver sin el enlace.
- `<banco>` pasa por las mismas reglas que una consigna por dirección (`consignaAddress`): `https`, el mismo origen o `localhost`.

**La pestaña «Guía»** va junto a Consigna, Variables y Lienzo.

- **Cabecera:** el nombre y la carga estimada. Incluye «Ver la guía en el sitio».
- **Lista de ejercicios,** cada uno con su estado:

  | Marca | Significado |
  | :-: | :- |
  | ○ | sin empezar |
  | ◐ | con código guardado |
  | ✔ | casos en verde |
  | ✉ | entregado |

- **Al elegir un ejercicio,** se abren su consigna (`.hijitus.md`) y su proyecto (§4.2), sin pasar por el sitio.
- **«Siguiente ejercicio»** está al pie de la consigna.
- **«Todos los ejercicios»** cambia la lista por el catálogo completo, con filtros por unidad, tema y familia. Sirve para practicar fuera de la guía.

**Cómo quedó (fase 2):**

- **Al abrir una guía por primera vez,** se crea su proyecto con el archivo del primer ejercicio que se trabaja en hijitus. Los demás archivos se crean al elegir cada ejercicio.
- **El código inicial** sale de la ficha `<id>.json` (`archivos_starter["starter.py"]`). Llega por la red como el de un enlace, así que el archivo es externo y corre aislado (§5).
- **◐** significa que el texto guardado difiere del código inicial. ✔ y ✉ llegan con la fase 4.
- **«Todos los ejercicios»** abre en el proyecto de la guía los ejercicios que son de la guía, y los demás en «Práctica — `<banco>`». La práctica también recuerda su banco (el front matter trae `sitio`, la raíz), así que su pestaña Guía muestra el catálogo.
- **Sin conexión,** la pestaña usa la última copia del catálogo, guardada en `localStorage`.

**Lo que suma deckard:**

- En cada ejercicio del catálogo, `hijitus` (bool) y `hijitus_md` (ruta del `.hijitus.md`); arriba, `banco`, `titulo` y `unidades`.
- El botón de la página de la guía.

**La dirección de entrega va en la consigna.** No se modela en deckard: el docente pone el enlace a la tarea del campus en el texto de la guía o del ejercicio. Para que hijitus lo ofrezca como botón, también puede ir en el front matter (`entrega: https://…`, §4.3).

El origen por omisión del banco se fija al construir hijitus (`VITE_BANCO_URL`). Ese origen va a `connect-src` si se agrega una CSP.

### 4.2 Proyectos con varios archivos

Hoy hay un solo proyecto con un solo texto (`PROJECT = 'proyecto'`). Pasa a haber **proyectos con varios archivos `.py`**.

Los archivos son independientes entre sí: cada uno se ejecuta y se depura solo, y no hace falta que se importen entre ellos. Que puedan importarse queda fuera de esta propuesta y está en el ROADMAP: habría que escribirlos todos en el sistema de archivos de Pyodide antes de correr.

**Modelo.**

- Un proyecto es `{id, nombre, archivos: [{nombre, texto, consigna?, consignaUrl?, ejercicio?}], activo}`.
- La consigna pasa a ser del archivo: la del panel sigue al archivo activo.
- Los nombres siguen la forma `[A-Za-z_][\w-]*\.py`, son únicos y no llevan carpetas. El tope es de 100 archivos por proyecto.
- **Qué proyecto se abre en cada caso:**

  | Origen | Proyecto | Archivo |
  | :- | :- | :- |
  | Una guía (§4.1) | Uno por guía (`<banco>:<guia>`) | `<id>.py` por cada ejercicio, que se crea al abrir el ejercicio por primera vez. |
  | Un ejercicio suelto, desde el sitio | «Práctica — `<banco>`» | `<id>.py`, que se agrega. |
  | Un enlace con `#codigo=` | El activo | Un archivo nuevo (`compartido.py`, `compartido-2.py`…), en vez de pisar el activo. Se sigue pudiendo deshacer y sigue aislado. |
  | Lo de hoy | «Mi proyecto» | Migración: el texto guardado pasa a `programa.py`. |

- **Si el ejercicio ya tiene archivo,** se abre ese archivo y no el `starter.py`. «Archivo › Volver al código inicial» lo restituye; se puede deshacer.

**Interfaz.**

- **Pestañas de archivos** sobre el editor, con «+» para un archivo nuevo. Doble clic o F2 para renombrar y Supr para eliminar (con la pestaña enfocada); Renombrar, Duplicar y Eliminar también están en el menú Archivo. Eliminar pide confirmación y borra también el historial y el layout del archivo.
- **Archivo** gana:
  - Nuevo archivo (Ctrl+Alt+N), Renombrar, Eliminar;
  - Abrir…, que acepta varios `.py` y los agrega al proyecto;
  - Descargar el archivo y Descargar el proyecto (.zip);
  - Proyectos…, un diálogo para cambiar de proyecto, crear, renombrar y borrar.
- **Ctrl+Alt+RePág y Ctrl+Alt+AvPág** cambian de pestaña. Ctrl+RePág/AvPág no: el navegador los usa para sus propias pestañas.
- **La barra de estado** muestra el proyecto y el archivo.

**Ejecución y depuración.**

- Ejecutar y Depurar corren el archivo activo.
- **Mientras hay una ejecución en curso no se cambia de archivo ni de proyecto.** Las otras pestañas quedan deshabilitadas, y la del archivo que corre muestra un indicador. Desvío de la idea original (que el programa siguiera al cambiar de pestaña): la sesión del depurador traslada posiciones sobre el documento congelado de su archivo, y cambiar el documento del editor la rompería.
- **Los breakpoints** son por archivo.
- **La terminal `>>>`** es una sola: ve el espacio de nombres del último programa que se ejecutó, de cualquier archivo.
- **El traceback** sigue mostrando `<alumno>`. Mostrar el nombre del archivo queda para cuando haya imports entre archivos (ROADMAP).

**Implementación.**

- **Un `EditorState` por archivo:** al cambiar de pestaña se hace `view.setState`, así cada archivo conserva su historial de deshacer.
- **La vista de bloques** se recalcula al cambiar de pestaña: se descartan `model`, `parsed`, `stackCache` y la caché de sentencias, y se sincroniza desde cero. Es el camino de una carga, que ya está medido (§6.1).
- **IndexedDB:** el almacén `projects` guarda los archivos; `versions` y `layouts` pasan a tener la clave `<proyecto>/<archivo>`. La migración del esquema convierte el registro actual.
- **El enlace «Copiar enlace»** sigue llevando solo el archivo activo y su consigna.

### 4.3 La consigna como ejercicio

Front matter de `.hijitus.md`:

```markdown
---
banco: enunciados-python
id: par-o-impar
titulo: Par o impar
pagina: https://ingcom-unrn.github.io/enunciados-python/consignas/condicionales/par-o-impar.html
repositorio: https://github.com/INGCOM-UNRN/enunciados-python/tree/main/banco/condicionales/par-o-impar
ficha: par-o-impar.json
entrega: https://campusbimodal.unrn.edu.ar/mod/assign/view.php?id=1228009   # opcional
---
```

- **Formato:** solo `clave: valor`, una por línea. No es YAML completo, y las claves desconocidas se ignoran.
- **Estado (fase 1):** deckard escribe `banco`, `id`, `titulo`, `pagina` y `repositorio`. `ficha` llega con «Probar casos» (fase 4), y `entrega` la pone el docente a mano.
- **Cabecera del panel:** el título y los enlaces «Ver en el sitio» y «Ver en el repositorio», que pasan por `safeHref`.
- **Pistas progresivas:** `<details>`/`<summary>`, la única etiqueta HTML que se acepta. Se abren de a una («Ver pista 2»), y se registra cuántas se vieron (viaja en la entrega, §6).
- **Imágenes** (los SVG de dibu): `https` o del mismo origen, resueltas contra la dirección de la consigna y cargadas con `crossorigin`.
- **Entrada de un ejemplo (M94, propuesto):** un bloque de código con la marca `entrada` se muestra como «Entrada del ejemplo», con el botón «Usar como entrada precargada». El botón activa la entrada precargada con esas líneas, una por cada `input()`. Una consigna sin ese bloque no cambia, y otro visor de Markdown lo muestra como un bloque de código común:

  ````markdown
  ```entrada
  3
  4
  ```
  ````

  Falta acordarlo con deckard: hoy los ejercicios no lo escriben. Es un agregado (nadie lo usa todavía), así que adoptarlo no rompe nada.

### 4.4 Probar casos

- **El botón «Probar casos»** está en la barra y en Ejecutar › Probar casos. Corre cada caso público de la ficha con la entrada precargada (la mecánica del Modo C) y muestra la salida esperada al lado de la obtenida.
- **El resultado** marca ✔ en la guía y viaja con la entrega (§6).
- **La semántica es la de `deckard-python` §3:** los mensajes de `input()` no cuentan, y se compara por líneas o por números. La conformidad está compartida (`deckard-python` §3.3).
- **Cómo quedó:** el runtime tiene el modo `casos` (`RunMode`). El harness corre sin eventos ni breakpoints, guarda la salida aparte (con tope de 1 MB), anota los mensajes de `input()` sin imprimirlos, no dibuja ni duerme, y devuelve `{veredicto, salida, mensajes}` en `finished.caso`. El host aplica a cada caso el tope de 5 s de deckard-python (`CASO_SECONDS`), y el watchdog da `tiempo`. La comparación está en `src/app/casos.ts`, y la conformidad (`test/fixtures/conformidad-casos.json`, copia de la de deckard-python) se prueba contra CPython en `test/casos.test.ts` y en Pyodide en `test/e2e/runtime.e2e.test.ts`.
- **La pestaña Pruebas** muestra los casos de ejemplo (con la salida esperada al lado de la obtenida) y, si la ficha los trae, los de verificación (deckard-python §3.4): `tests/verificacion/` se publica con la entrada en base64 y solo la huella de la salida esperada. De esos se muestra el veredicto y, si hubo error, el tipo de la excepción, nunca el mensaje ni la salida. No es secreto (la entrada está en la página): lo que hay que proteger va en `tests/ocultos/`.
- **La ficha** sale del catálogo del banco del proyecto o, si no lo hay, de la dirección de la consigna (`<id>.hijitus.md` → `<id>.json`). Los casos se guardan en el archivo (`Ejercicio.casos`) para probar sin conexión, y el último resultado en `Ejercicio.probado`, con el sha256 del código probado: la marca ✔ rige mientras el código no cambie.
- **Pruebas en YAML (deckard-python §3.5):** un ejercicio puede traer `tests/pruebas.yaml`, con pruebas de entrada y salida o de funciones, opacas, ocultas y con mensajes de bien y mal. La ficha las publica en `pruebas` (las ocultas no; las opacas, con huellas) y «Probar casos» las corre después de los casos. Además, cualquier archivo puede tener **pruebas propias**, que se escriben en el panel Pruebas («Editar pruebas»), se validan mientras se escriben, se guardan con el archivo (`FileEntry.pruebas`) y van en el zip como `<archivo>.pruebas.yaml`. Son opcionales y no cuentan para la marca ✔. El YAML se lee como PyYAML (`src/app/pruebas.ts`, con la conformidad `test/fixtures/conformidad-pruebas.json`), y las de función corren en Pyodide con la copia de `funciones.py` de deckard-python.

## 5. Seguridad del código que llega por enlace

- El código de `#codigo=` corre aislado: el fragmento lo puede armar cualquiera.
- El código de un ejercicio abierto desde el catálogo de `VITE_BANCO_URL` viene del banco configurado, así que puede correr sin aislamiento. Es la única fuente que se trata como propia.
- Con cuentas (§8), el alumno corre código en una página que tiene su sesión. Eso se trata en §8.4.

## 6. Entregar la guía (sin servidor)

Hasta que exista la parte remota (§8), entregar es **armar un paquete y subirlo a la tarea del campus**. Es lo que la cátedra ya corrige.

- **«Archivo › Entregar la guía…»** abre un diálogo con:
  - los ejercicios y su estado;
  - un aviso si alguno no tiene código o tiene casos en rojo (se permite igual);
  - un campo para el nombre y el legajo, que se recuerda.
- **«Descargar la entrega»** baja `<guia>-<legajo>.zip` con:
  - **`<id>.py`:** los archivos del proyecto de la guía, uno por ejercicio, cada uno con una cabecera de comentario con el nombre, el legajo, la guía, la fecha y el `sha256` del código. La cabecera es un comentario: el `.py` sigue siendo válido y el round-trip no cambia.
  - **`resumen.md`:** el estado de cada ejercicio, el resultado de los casos y cuántas pistas se vieron.
  - **`entrega.json`:** lo mismo, legible por máquina.
  - **Los archivos que importa cada ejercicio (M22):** los otros `.py` del proyecto que importa, también indirectamente, van en la raíz del zip con su nombre, sin cabecera y byte a byte. En `entrega.json`, ese ejercicio lleva `importa` con sus nombres. Es un campo opcional: `formato` sigue siendo 1. Uno con el nombre del archivo de un ejercicio no entra: manda el ejercicio. Los imports se buscan en el texto (`modulosImportados`), sin ejecutar nada.
- **«Ir a la entrega»** abre la dirección `entrega:` de la consigna (§4.3), que suele ser la tarea del campus. Solo aparece si la consigna la declara; si no, el alumno sigue el enlace que el docente puso en el texto.
- El zip se arma en el navegador con `CompressionStream` y un escritor ZIP mínimo, sin dependencias.
- Desde ese momento, la guía queda marcada como entregada (✉) en el navegador, con la fecha y los `sha256`.

**Cómo quedó:** el armado es `src/app/entrega.ts` (puro, se prueba con CPython). La cabecera va entre `# --- hijitus: entrega ---` y `# --- fin de la cabecera ---`; lo que sigue es el código del alumno byte a byte, y el `sha256` es el de ese código (`separarCabecera` lo separa). Entran los ejercicios de la guía que se resuelven en hijitus; uno sin archivo va en `entrega.json` sin `.py`. Cada ejercicio lleva su estado (○ ◐ ✔), las pistas vistas y el último «Probar casos», con `al_dia` si se probó ese mismo código. La última entrega se guarda en el proyecto (`Workspace.entrega`): la marca ✉ rige mientras el código no cambie.

Este circuito no necesita cuentas ni datos personales en ningún servidor: el nombre y el legajo viajan solo en el zip que sube el alumno.

### 6.1 Corrección con dredd

dredd ya hace casi todo lo que hace falta:

- **`dredd moodle ingest`:** descomprime el zip masivo de la tarea, abre los zips de adentro, aplana las carpetas, normaliza la codificación y versiona por `sha256`.
- **`AdaptadorPython`** (`core/lenguajes/python.py`): corre los pares de E/S en su sandbox, o pytest si hay `test_*.py`, y analiza con los satélites de `ripley-py`.
- **La guía de deckard** (`guide_integration.py`): con `tipo_entrega: archivos_individuales`, cada `<id>.py` es la entrega de un ejercicio.
- **`dredd moodle paquete`:** lleva las notas y las devoluciones al calificador de Moodle.

Lo que hay que agregar en dredd:

1. **Los mensajes de `input()` no cuentan.** Hoy `AdaptadorPython` compara toda la salida, así que `input("Número: ")` haría fallar una solución correcta.
   - Tiene que correr el programa con el ejecutor de casos de `deckard-python`, que reemplaza `input` y separa los mensajes, y comparar con la semántica de §3 de su especificación: `lineas`, `exacto` o `numeros`.
   - Es la misma semántica que «Probar casos» de hijitus (§4.4).
2. **Una guía con varios archivos.** `_archivo_principal_python` elige un solo archivo por entrega. Con una guía, cada `<id>.py` se corre contra los casos de su ejercicio.
3. **`entrega.json`** como evidencia en el informe: los casos que vio el alumno, las pistas vistas y la verificación de cada `sha256` contra su cabecera.
4. **`dredd doctor --lang python`:** que pida `deckard-python`.
5. **Ejercicios que importan otros archivos (M22):** copiar los de `importa` al directorio donde corre el `<id>.py`, y no tratarlos como entregas de ejercicios.

**Cómo quedó (dredd 442f766):**

- **Casos:** `core/lenguajes/python_casos.py`. Con una guía, `AdaptadorPython` corre cada `<id>.py` con `deckard-python casos <ejercicio> --programa … --ocultos --json`. Usa el directorio del ejercicio en el banco, con sus ocultos, sus casos de verificación y su `comparar`. Si la guía no lo trae, arma uno con sus casos. Sin deckard-python, vuelve a su comparación anterior.
- **Aislamiento:** los casos corren con el ejecutor de deckard-python (`python -I`, límites de recursos, directorio temporal), no con el sandbox de dredd.
- **Evidencia:** `entrega.json` entra en el resultado como `hijitus`, con la integridad de cada `.py` (su cabecera contra el `sha256`). Un archivo cambiado después de entregar da un aviso informativo DPY102.
- **Verificado:** con la guía `primeros-programas` del banco real y las soluciones de la cátedra con cabecera de hijitus, pasan los 12 casos de los cinco ejercicios entregados, y los tres que faltan figuran como faltantes. Falta probar el circuito entero con una tarea real del campus: `moodle ingest`, la corrección y `moodle paquete`.

## 7. Fases

| Fase | Qué | Cuándo está |
|:--|:--|:--|
| **0. Varios archivos** ✔ | hijitus §4.2: proyectos, pestañas, migración del esquema. | Un proyecto con tres archivos, cada uno con su historial, sus breakpoints y su vista de bloques, sobrevive a recargar. Lo que había se migra a `programa.py`. |
| **1. Piloto** ✔ | <ul><li>`enunciados-python` con los 15 de `programacion.md` y una guía.</li><li>deckard `lenguaje: python` mínimo, `.hijitus.md`, botones de ejercicio, campos nuevos del catálogo. El botón de la guía pasa a la fase 2, con la pestaña Guía que lo atiende.</li><li>hijitus §4.3.</li></ul> | Del sitio publicado a hijitus y de vuelta; cerrar la pestaña y reabrir desde el sitio conserva el código. |
| **2. Guías en hijitus** ✔ | hijitus §4.1 (pestaña Guía y catálogo completo). | Se abre una guía, se recorren sus ejercicios y el estado sobrevive a recargar. |
| **3. Banco** ✔ | <ul><li>Migración del gimnasio con diagramas de dibu.</li><li>`deckard-python casos`; `deckard verify` en CI.</li><li>`export apunte`; el gimnasio sale del apunte.</li></ul> | ~135 ejercicios publicados y verificados; el apunte enlaza al sitio. |
| **4. Casos y entrega** ✔ | <ul><li>hijitus §4.4 (probar casos) con la conformidad compartida.</li><li>§6: el zip, la tarea del campus.</li><li>dredd §6.1.</li></ul> | Un alumno entrega una guía en el campus; dredd la corrige desde el zip de Moodle y devuelve las notas al calificador. |
| **5. Parte remota** | §8, cuando estén resueltas sus dependencias. | — |

## 8. Plan: parte remota (Supabase)

Queda como plan. Necesita piezas que no existen: notificaciones, corrección automática en el servidor y un circuito de revisión manual. La decisión de proveedor está tomada: **Supabase**. Hay antecedentes en el ecosistema: `python/satelites/callisto` y `ganimedes` ya usan Supabase (Auth y Edge Functions) para JupyterLite, y conviene partir de su esquema.

### 8.1 Qué agrega sobre §6

| Quién | Qué |
| :- | :- |
| Alumno | Ingresar; su trabajo sincronizado entre equipos; enviar sin zip ni campus; ver el comprobante, el estado y la devolución en «Mis entregas». |
| Docente | Las guías asignadas a sus comisiones, con fechas; un panel de entregas; abrir una en hijitus en modo corrección; devolución en Markdown; nota a la planilla de Moodle. |

**Principio:** la cuenta es opcional para practicar y necesaria solo para enviar por este camino. El zip de §6 sigue funcionando.

### 8.2 Modelo de datos

```
cursos      (id, nombre, banco, codigo_inscripcion)         -- un curso asigna guías del banco
miembros    (curso, usuario, rol: alumno|docente|coordinacion, comision)
asignaciones(curso, guia, desde, hasta, comision?)          -- la guía de deckard es la unidad
trabajos    (usuario, banco, ejercicio, codigo, actualizado, version)
entregas    (id, usuario, curso, guia, enviado_en, items: [{ejercicio, codigo, sha256, casos, pistas}],
             estado: enviada|en_correccion|corregida, correccion_auto?, devolucion_md?, nota?, corregido_por?)
avisos      (usuario, tipo, ref, creado, leido)              -- notificaciones
```

- **Las entregas son inmutables:** reenviar crea otra.
- **`trabajos`:** IndexedDB sigue siendo la fuente local; ante un conflicto de `version` se conservan las dos.
- **Permisos (RLS):** el alumno, lo suyo; el docente, sus cursos. La pertenencia, el tamaño (≤ 1 MB por archivo) y la frecuencia se validan en el servidor.

### 8.3 Dependencias que faltan

1. **Notificaciones.**
   - Al alumno: devolución lista, fecha cercana.
   - Al docente: entregas nuevas.
   - Tabla `avisos`, más correo con una Edge Function o con el MailService de `gestion`. En hijitus, una campanita en la barra.
2. **Corrección automática.**
   - dredd sobre las entregas nuevas, con los casos ocultos: un canal de ingesta desde Supabase, además de Moodle y GitHub Classroom.
   - Corre fuera del navegador: en un workflow programado, al estilo sulaco, o en un trabajador de la cátedra. Las Edge Functions no corren CPython.
   - Escribe `correccion_auto`.
3. **Revisión manual.**
   - Una cola por comisión y una vista de corrección: consigna, código, casos, resultado automático y devolución.
   - Asignación entre docentes, y estado `en_correccion` para no corregir dos veces.
   - Exportación a Moodle con `deckard exercise rubric`.

### 8.4 Seguridad y datos personales

- **La sesión y el código del alumno comparten página.** El Worker de Pyodide no ve `localStorage`, pero sí IndexedDB y `fetch` del mismo origen.
  - La sesión va en `localStorage` o en memoria, nunca en IndexedDB.
  - El cliente de Supabase vive solo en el hilo principal.
  - Una prueba e2e intenta leer la sesión desde el código del alumno.
  - §5 de SPEC se actualiza.
- **OAuth con PKCE (código en la query).** El fragmento ya lo usan los enlaces, y `applyShareHash` tiene que ignorar `#access_token=`.
- **Datos mínimos:** correo, nombre visible y comisión; aviso de privacidad (Ley 25.326) y borrado de cuenta.

### 8.5 Identidad

Ingresar con Google limitado al dominio institucional si la UNRN tiene Google Workspace; si no, enlace mágico por correo. A confirmar cuando se encare la fase.

## 9. Decisiones tomadas

| Tema | Decisión |
| :- | :- |
| Repositorio del banco | `INGCOM-UNRN/enunciados-python` |
| Temas | Por sección del apunte; la unidad es el capítulo. |
| Gimnasio del apunte | Se mueve al banco; el apunte enlaza al sitio. |
| Diagramas | dibu, pre-renderizado. |
| Python en deckard | Soporte completo; el lado técnico vive en `deckard-python`. |
| Cuentas | Supabase, como plan (§8). Mientras tanto, las guías de deckard hacen de cursos (§4.1). |
| Corrección | dredd (§6.1). |
| Imports entre archivos | Fuera de esta propuesta; en el ROADMAP. |
| Casos ocultos | Se usan cuando el docente corrige con dredd; el sitio y hijitus solo tienen los públicos. |
| Dirección de entrega | Un enlace en la consigna (opcionalmente `entrega:` en el front matter). |
