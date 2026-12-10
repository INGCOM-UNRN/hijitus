# Grabadora de actividad: análisis

Estado: **análisis**. `ROADMAP.md` la lista para R3 como «Grabadora de actividad», sin más detalle. Este
informe propone qué sería, qué de lo que ya existe sirve, cómo se implementaría y qué hay que decidir
antes de empezar.

## 1. Qué sería

Un registro del **proceso** de resolver un ejercicio, no solo del resultado:
- las ediciones;
- las ejecuciones y sus errores;
- las sesiones de depuración;
- las pruebas;
- las pistas.

El registro tiene que poder **reproducirse**: ver el programa crecer, paso a paso, como un video del
código.

Para qué sirve, según quién lo mire:

| Quién | Para qué |
| :- | :- |
| Docente | Entender cómo llegó el alumno a la solución: dónde se trabó, qué errores repitió, cuánto probó antes de entregar. Evaluación formativa y devoluciones más precisas. |
| Docente | Señales de integridad: un ejercicio que aparece entero de una vez (pegado) frente a uno construido de a poco. Es una señal para conversar, no una prueba (§6). |
| Alumno | Revisar su propia sesión: volver a un estado anterior, ver qué cambió entre una ejecución que andaba y una que no. |
| Cátedra | Analíticas del curso (qué ejercicios generan más errores, de qué tipo, cuánto tiempo llevan), con datos agregados y anónimos. |

## 2. Qué existe hoy

Varias piezas ya capturan parte de esto, pero ninguna sirve para reproducir:

| Pieza | Qué guarda | Límite para esta función |
| :- | :- | :- |
| Historial de versiones (`src/app/storage.ts`, almacén `versions`) | Una copia del texto en cada autoguardado (`AUTOSAVE_MS = 2000`), por archivo | Tope de 50 con poda (`MAX_VERSIONS`): solo los últimos minutos de trabajo. Copias completas, no cambios. Sin eventos de ejecución. |
| Historial de CodeMirror | Cada transacción, con su `userEvent` (`input.type`, `input.paste`, `undo`…) y las que vienen de bloques (`fromBlocks`) | Vive en memoria y se pierde al recargar. |
| `Runner` (`src/app/run.ts`) | Cada ejecución, depuración, error (tipo, mensaje, posición) y «Probar casos» | No se guarda: solo se muestra. |
| `Ejercicio` (`src/app/project.ts`) | Las pistas vistas y el último «Probar casos» (`probado`, con el `sha256` del código) | Solo el último estado. |
| Entrega (`src/app/entrega.ts`, docs/banco-ejercicios.md §6) | El código con su `sha256`, las pistas, los veredictos | Una foto final. |

## 3. Qué registrar

Un **registro de eventos que solo crece** (append-only), por archivo:

| Evento | Datos | Origen |
| :- | :- | :- |
| `edicion` | El `ChangeSet` de CodeMirror en JSON (`ChangeSet.toJSON()`), el tiempo y el origen: tecleado, pegado, deshacer, desde bloques, formatear | `EditorView.updateListener` / `dispatch` |
| `ejecucion` | Modo (run, debug, terminal), resultado, tipo de error y línea | `Runner` |
| `depuracion` | Inicio y fin de la sesión, cantidad de pasos y breakpoints. No cada paso: con el resumen alcanza. | `Runner` |
| `prueba` | Veredictos de «Probar casos» (sin los datos de las pruebas opacas) | `probarCasos` |
| `pista` | Qué pista se abrió | `setupPistas` |
| `sesion` | Abrir y cerrar el archivo, y la pestaña visible u oculta (`visibilitychange`), para estimar el tiempo activo | `main.ts` |
| `instantanea` | El texto completo cada N eventos | La grabadora misma |

**Reproducir** es aplicar los `ChangeSet` en orden, desde la última instantánea anterior al punto
buscado. CodeMirror ya trae `ChangeSet.fromJSON` y `apply`, así que el texto de cualquier momento se
reconstruye exacto.

**No se registra:**
- lo que imprime el programa;
- lo que se escribe en `input()`;
- la terminal `>>>` más allá del tipo de error;
- nada fuera del editor.

Son datos que no hacen falta y pueden ser personales.

**Tamaño estimado** (a confirmar con mediciones):
- Una edición de una tecla ocupa unas decenas de bytes en JSON.
- Agrupando las ediciones seguidas en lotes de ~1 s, como ya hace el autoguardado, una hora de trabajo
  serían del orden de algunos miles de eventos.
- Eso da cientos de KB sin comprimir, y bastante menos con `deflate`, que ya usa el zip.

## 4. Diseño propuesto

### 4.1 Grabación

- **Un módulo nuevo** (`src/app/grabadora.ts`, puro y probado en Node) arma los eventos y los agrupa.
- **El cableado** en `main.ts` y `run.ts` llama a la grabadora.
- **Rendimiento:** no tiene que tocar los caminos calientes de SPEC §6.1.
  - Por transacción solo encola `changes.toJSON()`.
  - Escribe en IndexedDB en lotes, con el mismo ritmo que el autoguardado.
  - Lo cubre el benchmark (`tools/bench.mjs`).
- **Almacenamiento:** un almacén `actividad` en IndexedDB, por clave estable de archivo. Necesita la
  versión 3 de la base, con migración.
- **Tope por archivo y poda por antigüedad:** a diferencia de `versions`, no se descartan los primeros
  eventos (sin ellos no hay reproducción). Si se llena, se condensa el tramo más viejo en una
  instantánea.

### 4.2 Entrega

- **El zip de la entrega suma `actividad/<id>.jsonl.gz`** por ejercicio, y `entrega.json` gana un campo
  opcional con su resumen.
- **Es un cambio aditivo:** dredd y las entregas anteriores siguen funcionando. Por la política de
  versiones (AGENTS.md) es un cambio MENOR, sin `formato: 2`.
- **Coherencia:** el último texto reconstruido desde la grabación tiene que dar el mismo `sha256` que el
  `.py` entregado. Si no, la grabación está incompleta o no corresponde.

### 4.3 Reproducción

- **En hijitus:** abrir una entrega (o un archivo propio) en un **modo reproducción**.
  - El editor y los bloques quedan de solo lectura.
  - Una línea de tiempo con los eventos marcados (ejecuciones, errores, pruebas, pistas, pegados).
  - Velocidad ajustable y saltos entre eventos.
  - Los bloques se redibujan a partir del texto como siempre, así que la reproducción muestra las dos
    vistas sin trabajo extra.
- **En dredd:** un resumen por ejercicio en el informe del docente:
  - tiempo activo y cantidad de ejecuciones;
  - errores por tipo;
  - proporción de texto pegado frente a tecleado;
  - si hubo pruebas antes de entregar.

  La reproducción completa queda para hijitus.

## 5. Seguridad

- **El código del alumno puede leer y modificar el registro.**
  - El Worker de Pyodide corre en el mismo origen y tiene acceso a IndexedDB; ya lo advierte
    docs/banco-ejercicios.md §8.4.
  - El aislamiento real es el iframe con origen opaco (SPEC §5), que hoy se usa solo para archivos de
    afuera.
  - Hay dos opciones: aceptarlo (el registro es una señal, no una prueba) o ejecutar siempre aislado
    cuando la grabación está activa.
- **Un registro hecho en el navegador se puede falsificar.**
  - Una cadena de hashes (cada evento lleva el hash del anterior) detecta ediciones torpes del
    archivo, nada más.
  - Solo un servidor que reciba los eventos a medida que ocurren (la parte remota de §8, o la
    infraestructura de `realtime.md`) da garantías más fuertes. Aun así, el alumno controla el cliente.
- **Consecuencia:** la grabación sirve para la evaluación formativa y para abrir conversaciones, no
  para sancionar automáticamente. Hay que decirlo en la documentación y en las devoluciones.

## 6. Privacidad y ética

- **Datos personales** (Ley 25.326): el ritmo de escritura y los tiempos de actividad son datos del
  comportamiento de una persona.
  - Se graba lo mínimo (§3).
  - Las ediciones se agrupan por segundo, no por tecla, para no guardar la cadencia del tecleo, que
    funciona casi como una huella.
- **Transparencia:**
  - Un indicador visible cuando se graba.
  - El alumno puede ver y reproducir su propio registro antes de entregarlo.
  - Lo que va en el zip se lista en `resumen.md`.
- **Activación explícita:**
  - Por guía, con un campo `grabar: true` en el front matter o el catálogo. Que lo decida el docente.
  - O por elección del alumno.
  - Nunca por defecto en la práctica libre.
- **Uso:** escribir en la consigna o la guía para qué se usa la grabación y quién la ve.

## 7. Relación con otras funciones del roadmap

- **Colaboración en tiempo real (`docs/realtime.md`):** si se adopta Yjs, su historial de
  actualizaciones también es un registro de ediciones. Conviene decidir las dos juntas, para no tener dos
  formatos de historia del texto.
- **Imports entre archivos:** la grabación es por archivo, así que no se ve afectada. La reproducción
  de un proyecto completo necesitaría sincronizar las líneas de tiempo de varios archivos.
- **Backend de entregas (R4):** con servidor, la grabación podría subirse de a poco en lugar de en el
  zip, que es lo que le da valor como evidencia (§5).

## 8. Fases sugeridas

1. **Grabar y reproducir localmente:** eventos de edición y ejecución, almacén en IndexedDB, modo
   reproducción para el propio alumno. Sin entrega. Valida el formato, el tamaño y el rendimiento.
2. **En la entrega:** `actividad/` en el zip, el campo en `entrega.json`, la verificación de coherencia
   con el `sha256` y el resumen en dredd.
3. **Reproducción para el docente:** abrir una entrega en modo reproducción, con la línea de tiempo y
   sus marcas.
4. **Con servidor** (R4): subida incremental y analíticas agregadas del curso.

## 9. Decisiones pendientes

| Tema | Opciones |
| :- | :- |
| Activación | Por guía (el docente), por alumno, o siempre en las guías |
| Granularidad | Por segundo (propuesta) o por tecla |
| Ejecución con grabación activa | Igual que hoy, o siempre aislada (§5) |
| Formato de la historia del texto | Propio (`ChangeSet` de CodeMirror) o el de Yjs, si se adopta la colaboración |
| Reproducción en dredd | Solo el resumen (propuesta), o también un HTML reproducible |
| Retención | Cuánto tiempo se guarda en el navegador y en las entregas |
