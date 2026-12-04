# Propuesta: banco de ejercicios de Python y entorno de trabajo integrados

Estado: **propuesta**, sin implementar.

| Repositorio | Papel |
| :- | :- |
| **`INGCOM-UNRN/enunciados-python`** (nuevo; `~/dev/tools/python/contenido/enunciados`) | El banco y su sitio. Recibe el gimnasio del apunte. |
| **deckard** | `lenguaje: python` en el núcleo, el sitio y los botones. |
| **deckard-python** (`~/dev/tools/docente/contenidos/deckard-python`) | Corre los casos, revisa el estilo y corrige. Especificación en su `docs/especificacion.md`. |
| **dibu** | Diagramas de flujo y tablas de escritorio, como SVG pre-generados. |
| **hijitus** | El entorno de trabajo: consignas, catálogo, casos, cuenta y entregas. |
| **apunte-ingreso** | El temario. El gimnasio se va al banco y queda un enlace. |

## 1. Objetivo

Un solo recorrido, sin salir de hijitus:

```
       apunte ──«Ejercicios para practicar»──▶ sitio del banco
                                                  │ «Abrir en hijitus»
                                                  ▼
 ┌──────────────────────────── hijitus ────────────────────────────┐
 │ Catálogo ▸ ejercicio ▸ consigna + código inicial ▸ pistas        │
 │ ▸ ejecutar / depurar ▸ Probar casos ▸ Enviar al docente          │
 │ «Ver en el sitio» · «Ver en el repositorio»                      │
 └───────────────┬─────────────────────────────────────▲──────────┘
                 │ guardar / enviar                     │ devolución
                 ▼                                      │
           almacén de la cátedra ──deckard-python corregir──▶ planilla Moodle
```

El sitio sigue siendo la puerta pública: se puede leer sin cuenta y se enlaza desde el apunte. hijitus es donde se trabaja.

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
- **Botón «▶ Abrir en hijitus»:** `{sitios.hijitus}#consigna-url=<.hijitus.md>&codigo=<starter.py>`. El código va comprimido como en `share.ts`; en Python, `zlib.compressobj(wbits=-15)`, con una prueba que decodifique en Node.
- **Botón «Ver en el repositorio»:** `{repositorio}/tree/main/banco/<tema>/<id>`.
- **`catalogo.json`** (ya existe), que hijitus lee para su catálogo (§4.1).
- **Theme `unrn-ingreso`.**

## 4. Integración en hijitus

### 4.1 Catálogo de ejercicios

Es una pestaña nueva, «Ejercicios», junto a Consigna, Variables y Lienzo. Lee el `catalogo.json` del sitio.

- **Filtros:** unidad, tema y familia, con un buscador.
- **Estado de cada ejercicio:**

  | Marca | Significado |
  | :-: | :- |
  | ○ | sin empezar |
  | ◐ | con código guardado |
  | ✔ | casos en verde |
  | ✉ | enviado |
  | ★ | con devolución |

- **Guías:** si el docente asignó una guía (§6.3), aparece primero, con su fecha límite.
- **Al abrir un ejercicio,** se cargan la consigna y el proyecto de ese ejercicio (§4.2), sin pasar por el sitio.

El origen del catálogo se fija al construir (`VITE_BANCO_URL`), y se puede cambiar con `?banco=` para probar otro banco. El mismo origen va a `connect-src` si se agrega una CSP.

### 4.2 Un proyecto por ejercicio

Hoy hay uno solo (`PROJECT = 'proyecto'`). Pasa a haber uno por ejercicio, con clave `<banco>:<id>`, más el proyecto libre de siempre.

- **Al abrir un ejercicio que ya tiene código guardado,** se abre ese código y no el `starter.py` del enlace. Archivo › «Volver al código inicial» lo restituye; se puede deshacer.
- **Archivo › Proyectos** lista los guardados, con el ejercicio y la fecha.
- **El historial de versiones** (`versions`) y el layout del lienzo pasan a ser por proyecto.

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
---
```

- **Formato:** solo `clave: valor`, una por línea. No es YAML completo, y las claves desconocidas se ignoran.
- **Cabecera del panel:** el título y los enlaces «Ver en el sitio» y «Ver en el repositorio», que pasan por `safeHref`.
- **Pistas progresivas:** `<details>`/`<summary>`, la única etiqueta HTML que se acepta. Se abren de a una («Ver pista 2»), y se registra cuántas se vieron (§6.2).
- **Imágenes** (los SVG de dibu): `https` o del mismo origen, resueltas contra la dirección de la consigna y cargadas con `crossorigin`.

### 4.4 Probar casos

- **El botón «Probar casos»** está en la barra y en Ejecutar › Probar casos. Corre cada caso público de la ficha con la entrada precargada (la mecánica del Modo C) y muestra la salida esperada al lado de la obtenida.
- **El resultado** marca ✔ en el catálogo y viaja con la entrega.
- **La semántica es la de `deckard-python` §3:** los mensajes de `input()` no cuentan, y se compara por líneas o por números. La conformidad está compartida (`deckard-python` §3.3).
- **En el harness,** `input` ya separa el mensaje. Falta un modo `casos`, que no pause en breakpoints y que devuelva la salida sin los mensajes.

## 5. Seguridad del código que llega por enlace

- El código de `#codigo=` corre aislado: el fragmento lo puede armar cualquiera.
- El código de un ejercicio abierto desde el catálogo de `VITE_BANCO_URL` viene del banco configurado, así que puede correr sin aislamiento. Es la única fuente que se trata como propia.
- Con cuentas (§6), el alumno corre código en una página que tiene su sesión. Eso se trata en §6.5.

## 6. Cuenta, guardado y envío al docente

### 6.1 Qué tiene que poder hacer cada uno

| Quién | Qué |
| :- | :- |
| Alumno sin cuenta | Todo lo de hoy, más el catálogo y los casos. Lo guardado queda en el navegador. |
| Alumno con cuenta | Su trabajo sincronizado entre equipos; enviar un ejercicio o una guía; ver sus envíos y las devoluciones. |
| Docente | Crear un curso y sus comisiones; asignar guías con fecha; ver las entregas por guía, ejercicio y alumno; abrir una en hijitus con la consigna; escribir la devolución; exportar a Moodle. |

**Principio:** la cuenta es opcional para practicar y necesaria para enviar. Nada de lo que hoy funciona sin conexión deja de funcionar.

### 6.2 Modelo de datos

```
cursos      (id, nombre, banco, codigo_inscripcion, creado_por)
miembros    (curso, usuario, rol: alumno|docente, comision)
asignaciones(curso, guia | ejercicio, desde, hasta, comision?)
trabajos    (usuario, banco, ejercicio, codigo, actualizado, version)   -- el guardado: uno por ejercicio
entregas    (id, usuario, curso, banco, ejercicio, guia?, codigo, sha256, enviado_en,
             casos: json, pistas_vistas, comentario,
             estado: enviada|corregida, devolucion_md?, nota?, corregido_por?)
```

- **Los `trabajos` se sincronizan:**
  - IndexedDB sigue siendo la fuente local y se sube con debounce.
  - Si hay conflicto (`version` distinta), se guardan las dos y se pregunta cuál usar.
- **Las `entregas` son inmutables:** volver a enviar crea otra fila. El docente ve la última y puede ver las anteriores.
- **El comprobante:** al enviar, hijitus muestra la hora del servidor y los primeros 8 dígitos del `sha256`.
- **Permisos (RLS):**
  - el alumno lee y escribe sus `trabajos` y crea `entregas` propias;
  - solo lee sus `entregas`;
  - el docente lee las entregas de sus cursos y escribe `devolucion_md`, `nota` y `estado`.

### 6.3 Interfaz

- **Barra de menús, a la derecha:** «Ingresar» o el nombre del usuario. Su menú tiene «Mis entregas», «Mis cursos» (o inscribirse con el código del curso) y «Cerrar sesión».
- **Archivo › Enviar al docente… (Ctrl+Shift+E)** abre un diálogo con:
  - el ejercicio y el curso;
  - el resultado de los casos (enviar con casos en rojo pide confirmación, pero se permite);
  - un comentario opcional;
  - «Enviar».
  - El comprobante queda en Mis entregas.
- **Mis entregas:** la lista con estado. La devolución se muestra en el visor de Markdown que ya existe, con «Abrir lo que envié» (solo lectura, al lado del código actual).
- **Panel docente (`docente.html`, misma build):**
  - tabla curso × guía × alumno con las marcas de §4.1;
  - «Abrir» carga la entrega en hijitus en modo corrección: consigna, código, casos y editor de devolución en Markdown;
  - exportar la planilla para Moodle.
- **Barra de estado:** «Guardado en el navegador» o «Guardado en tu cuenta».

### 6.4 Proveedor

| | Supabase (recomendado) | Moodle LTI 1.3 | GitHub Classroom |
| :- | :- | :- | :- |
| Servidor propio | No: BaaS con Auth, Postgres y RLS, como en `administracion/gestion` | Sí: el lanzamiento LTI necesita backend | No para guardar; sí para canjear el token OAuth (GitHub no da CORS) |
| Cuenta del alumno de ingreso | Correo (enlace mágico) o Google institucional | La del campus | Hay que crear una de GitHub: difícil en el ingreso |
| Funciona con COEP | Sí (fetch con CORS) | Abierto en ventana nueva. Dentro de un iframe de Moodle se pierde el aislamiento y hijitus cae a los modos B o C. | Sí |
| Corrección y notas | `deckard-python corregir` → `deckard exercise rubric` → planilla Moodle | Nota directa al libro de calificaciones (AGS) | sulaco y dredd ya existentes |

**Recomendación:** Supabase detrás de una interfaz `Almacen`, con métodos `ingresar`, `guardar`, `enviar`, `entregas` y `devolver`. Hay dos implementaciones:

- **`AlmacenLocal`**: IndexedDB, la de hoy.
- **`AlmacenSupabase`**.

Moodle queda como destino de las notas, con la planilla que deckard ya genera. Más adelante, LTI puede ser otra implementación de `Almacen` sin tocar la UI. GitHub Classroom sigue siendo el camino de P1 y P2.

### 6.5 Seguridad y datos personales

**La sesión y el código del alumno comparten página.**

- El Worker de Pyodide no ve `localStorage`, pero sí IndexedDB y `fetch` del mismo origen.
- Por eso, la sesión va en `localStorage` o en memoria, nunca en IndexedDB.
- El cliente de Supabase vive solo en el hilo principal.
- El código externo ya corre en el `iframe` de origen opaco.
- §5 de SPEC se actualiza con este límite, y una prueba e2e intenta leer la sesión desde el código del alumno.

**Flujo OAuth/PKCE con el código en la query, no en el fragmento.** El fragmento ya lo usan los enlaces (`applyShareHash`), así que tiene que ignorar `#access_token=`.

**Datos mínimos:**

- se guardan el correo, el nombre visible y la comisión;
- nada de telemetría fuera de lo que viaja con la entrega (casos y pistas vistas);
- hace falta un aviso de privacidad (Ley 25.326) y un borrado de cuenta que elimine los `trabajos`.

**Lo que se valida en el servidor:**

- el tamaño del código (≤ 1 MB);
- la frecuencia de envíos;
- que el alumno pertenezca al curso.

El cliente no es de confianza.

## 7. Fases

| Fase | Qué | Cuándo está |
|:--|:--|:--|
| **1. Piloto** | <ul><li>`enunciados-python` con los 16 de `programacion.md`.</li><li>deckard `lenguaje: python` mínimo, `.hijitus.md` y botones.</li><li>hijitus §4.2 y §4.3.</li></ul> | Del sitio publicado a hijitus y de vuelta; cerrar la pestaña y reabrir desde el sitio conserva el código. |
| **2. Banco** | <ul><li>Migración del gimnasio con diagramas de dibu.</li><li>`deckard-python casos`; `deckard verify` en CI.</li><li>`export apunte`; el gimnasio sale del apunte.</li></ul> | ~135 ejercicios publicados y verificados; el apunte enlaza al sitio. |
| **3. Entorno** | hijitus §4.1 (catálogo) y §4.4 (probar casos), con la conformidad compartida. | Se elige, resuelve y prueba un ejercicio sin salir de hijitus. |
| **4. Cuentas** | §6: `Almacen`, Supabase, ingresar, sincronizar, enviar, mis entregas. | Un alumno envía desde dos equipos y ve su comprobante. |
| **5. Corrección** | Panel docente, `deckard-python corregir` con casos ocultos, devolución y planilla Moodle. | Una comisión de prueba corrige una guía entera. |

## 8. Decisiones abiertas

1. **Proveedor de cuentas.** Recomendación: Supabase (§6.4).
2. **Identidad del alumno.** ¿La UNRN tiene Google Workspace institucional? Si lo tiene, «Ingresar con Google» limitado al dominio. Si no, enlace mágico por correo.
3. **Casos ocultos.** ¿Se usan en la corrección del ingreso, o alcanza con los públicos más la mirada del docente?
4. **¿Quién crea los cursos?** Solo docentes cargados a mano en `miembros`, o un rol de coordinación.
