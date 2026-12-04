# Propuesta: banco de ejercicios de Python con deckard, conectado a hijitus

Estado: **propuesta**, sin implementar. Repositorios involucrados:

- **nuevo** `ejercicios-python`: el banco, con su sitio publicado en GitHub Pages;
- **deckard** (`~/dev/tools/docente/contenidos/deckard`): arma el sitio;
- **hijitus**: recibe las consignas;
- **apunte-ingreso** (`~/dev/tools/python/contenido/apunte-ingreso`): el temario y los ejercicios de origen.

## 1. Objetivo

Que el alumno vaya del sitio de ejercicios a hijitus y vuelva sin perder nada:

```
sitio de ejercicios ──"Abrir en hijitus"──▶ hijitus (consigna en el panel + código inicial)
       ▲                                         │
       └──"Ver en el sitio" / "Ver en el repositorio"┘
apunte ◀──"Ejercicios para practicar" (deckard export apunte)── sitio
```

Lo que ya existe y se aprovecha:

- **hijitus** carga una consigna desde una dirección (`#consigna-url=`). El código puede venir en el mismo enlace (`#codigo=`). El panel muestra de dónde salió la consigna.
- **El sitio de deckard** ya publica cada ejercicio como `consignas/<tema>/<id>.md` y `.json`.
- **GitHub Pages** responde con `Access-Control-Allow-Origin: *`. Por eso hijitus puede descargar esos `.md` aunque la página esté aislada (COEP). Hay que confirmarlo con el sitio publicado.
- **deckard export apunte** ya escribe en las páginas del apunte el bloque «Ejercicios para practicar».

## 2. El repositorio `ejercicios-python`

Sigue la forma del banco de C (`~/dev/tools/c/contenido/enunciados`), con el temario del apunte de ingreso:

```
ejercicios-python/
├── temas.yaml                  # temario: unidades = capítulos del apunte; temas = sus secciones
├── banco/
│   ├── condicionales/
│   │   └── par-o-impar/
│   │       ├── ejercicio.yaml  # id, titulo, tema, unidad, bloom, minutos, tipo, familia, pistas…
│   │       ├── enunciado.md
│   │       ├── starter.py      # opcional: código inicial que se abre en hijitus
│   │       ├── solucion.py
│   │       └── tests/          # casos de E/S: 01.in / 01.out …
│   └── …
├── guias/                      # zonas del gimnasio y guías por capítulo
├── .github/workflows/sitio.yml # deckard bank lint + deckard export html → Pages
└── README.md
```

### Temario (`temas.yaml`)

Las unidades son los capítulos del apunte. Cada tema apunta a la página que lo explica, para que funcionen los enlaces y `deckard export apunte`.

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
  enunciados: https://ingcom-unrn.github.io/ejercicios-python
  hijitus: https://ingcom-unrn.github.io/hijitus/          # nuevo
repositorio: https://github.com/INGCOM-UNRN/ejercicios-python  # nuevo: enlaces «Ver en el repositorio»
lenguaje: python
facetas: [tipo, familia]
```

### Familias: las zonas del gimnasio

Cada familia sale de una zona del gimnasio actual, y cada una aprovecha hijitus de otra manera:

| Familia | Origen en el apunte | Ejercicios | En hijitus |
|:--|:--|--:|:--|
| `programacion` | `programacion.md` | 16 | La ayuda es decreciente, en cinco niveles (campo `dificultad`). El `starter.py` lleva el esqueleto con `___` para completar. |
| `parsons` | `parsons_python.md` | 22 | El `starter.py` trae las líneas mezcladas como `# [borrador] …`. En la vista de bloques son bloques sueltos que se arrastran a su lugar. Es el uso natural de los borradores de §2.5. |
| `depuracion` | `debugging_python.md` | 18 | El `starter.py` trae el error. Se encuentra con el depurador paso a paso. |
| `escritorio` | `escritorio_python.md` | 12 | Se hace la tabla en papel y después se compara con el inspector de variables, paso a paso. |
| `pseudocodigo` | `parsons_pseudo.md`, `escritorio_pseudo.md` | 32 | Solo en el sitio, sin botón de hijitus (`hijitus: false`). |
| `ia` | `uso_ia.md` | 15 | Solo en el sitio. |

La migración es un script de una sola vez que corta cada `### Ejercicio N:`, lleva la solución de la sección «Soluciones» a `solucion.py` y propone los metadatos, que después se revisan a mano. En el apunte, el gimnasio pasa a ser un enlace al sitio, más los bloques que genera `export apunte`.

## 3. Lo que tiene que hacer deckard

1. **`lenguaje: python`.** Hoy `Lenguaje = Literal["c", "java"]`. Hay que agregar `python` a `LENGUAJES` (`.py`, lexer `python`, toolchain `python`) y cargar `solucion.py` y `starter.py`, como se hace con `solucion/` en Java.
   - `deckard verify`: corre `python3 solucion.py < tests/NN.in` y compara la salida con `NN.out`. No pasa por ripley.
   - Los `.ripkg` se omiten para Python.
   - `doctor` pide `python3`.
2. **Variante para hijitus: `consignas/<tema>/<id>.hijitus.md`.**
   - Lleva la consigna y las pistas, sin la solución.
   - Empieza con un front matter (§4.2).
   - Los diagramas van como imágenes SVG, con dirección absoluta.
   - El `.md` actual no sirve tal cual: convierte los desplegables a `<details>`, y hijitus no interpreta HTML.
3. **Botones en la página del ejercicio** (plantilla `ejercicio.html`, sección `acciones`):
   - **▶ Abrir en hijitus**: `{sitios.hijitus}#consigna-url=<url absoluta del .hijitus.md>&codigo=<starter.py>`. El código va comprimido como en `share.ts` (deflate sin cabecera + base64url; en Python, `zlib.compressobj(wbits=-15)`). Hace falta una prueba que decodifique en Node lo que codifica Python.
   - **Ver en el repositorio**: `{repositorio}/tree/main/banco/<tema>/<id>`.
4. **Theme `unrn-ingreso`**: tokens, logo y pie del ingreso.

## 4. Lo que tiene que hacer hijitus

### 4.1 Un proyecto por ejercicio (necesario para ir y volver)

Hoy hay un solo proyecto (`PROJECT = 'proyecto'`): abrir el ejercicio B reemplaza el código del A. Se puede deshacer y quedan versiones, pero eso no alcanza para ir y volver.

Propuesta:

- La clave del proyecto sale del `id` del front matter (`ejercicio:<origen>:<id>`).
- Si ya hay código guardado para ese ejercicio, se abre ese y **no** el `starter` del enlace. Aparece un aviso con «Volver al código inicial».
- Archivo › Ejercicios recientes lista los proyectos guardados.

### 4.2 Front matter de la consigna

```markdown
---
id: par-o-impar
titulo: Par o impar
pagina: https://ingcom-unrn.github.io/ejercicios-python/consignas/condicionales/par-o-impar.html
repositorio: https://github.com/INGCOM-UNRN/ejercicios-python/tree/main/banco/condicionales/par-o-impar
---
```

- Se acepta solo `clave: valor` en una línea; no es YAML completo.
- La cabecera del panel muestra el título y los enlaces **Ver en el sitio** y **Ver en el repositorio**.
- Los enlaces pasan por `safeHref`.
- Las claves desconocidas se ignoran.

### 4.3 Markdown

- `<details>`/`<summary>` como única etiqueta HTML aceptada, para que las pistas se muestren de a una.
- Imágenes `https` o del mismo origen, resueltas contra la dirección de la consigna. Se cargan con `crossorigin` (las de otro origen necesitan CORS, que GitHub Pages manda).
- Hoy las imágenes se muestran como `[imagen: …]`.

### 4.4 Después: probar los casos

Hijitus descarga la ficha `<id>.json`, que trae los casos de E/S, y corre cada uno con la entrada precargada (la mecánica del Modo C). Un botón «Probar casos» muestra cuáles pasan.

La solución no viaja: la ficha se genera sin ella (`--sin-soluciones`, o un campo aparte).

### 4.5 Seguridad: el enlace no dice quién lo armó

- El código que llega en `#codigo=` sigue corriendo aislado. El fragmento lo puede armar cualquiera, así que el origen del sitio no lo vuelve confiable.
- Un `codigo-url=` desde orígenes configurados al construir se podría tratar como propio. No hace falta para empezar: aislado, el programa corre igual.
- Si algún día se agrega una CSP con `connect-src`, tiene que incluir el origen del sitio de ejercicios (§5 de SPEC).

## 5. Fases

| Fase | Qué | Cuándo está |
|:--|:--|:--|
| **1. Piloto** | <ul><li>Repositorio con `temas.yaml` y los 16 de `programacion.md`, migrados a mano.</li><li>deckard: `lenguaje: python` mínimo, `.hijitus.md` y los dos botones.</li><li>hijitus: §4.1 y §4.2.</li></ul> | Desde el sitio publicado se abre un ejercicio en hijitus, se cierra la pestaña, se vuelve a abrir desde el sitio y el código sigue ahí; desde hijitus se llega a la página y al repositorio. |
| **2. Banco** | <ul><li>Script de migración del gimnasio (parsons, depuración, escritorio, pseudo).</li><li>`deckard verify` para Python.</li><li>CI del sitio y `export apunte` hacia el apunte.</li><li>hijitus: §4.3.</li></ul> | Los ~135 ejercicios publicados, verificados en CI y enlazados desde el apunte. |
| **3. Práctica** | hijitus «Probar casos» (§4.4). Guías por capítulo. | El alumno ve sus casos en verde sin salir de hijitus. |

## 6. Decisiones abiertas

1. **Nombre y ubicación.** Propuesta: `INGCOM-UNRN/ejercicios-python` en `~/dev/tools/python/contenido/ejercicios`, al lado del apunte.
2. **Temas.** Propuesta: temas por sección, con `unidad` = capítulo, como en el banco de C. La otra opción es un tema por capítulo, que da carpetas más grandes y un grafo pobre.
3. **El gimnasio en el apunte: ¿mover o duplicar?** Propuesta: mover; el apunte enlaza al sitio y muestra los bloques de `export apunte`.
4. **Diagramas de flujo** (mermaid, centrales en la unidad 0). deckard no los pre-genera y hijitus no dibuja mermaid. Opciones:
   - generar SVG versionados, como los de dibu o plantuml (recomendada);
   - que hijitus cargue mermaid de forma diferida (~800 KB).
5. **Python en deckard.** ¿Soporte completo (verify, lint con ruff, rúbrica) o solo lo que necesitan el sitio y verify en el piloto?
