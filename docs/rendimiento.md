# Rendimiento: métricas de SPEC §6.1

## Cómo se mide

```sh
node tools/bench.mjs --cpu 4 --mbps 10 --latency 40 [--samples 40] [--profile] [--cpuprofile] [--out archivo.md]
```

El benchmark hace todo esto solo:
- compila un build de producción con el gancho de pruebas (`HIJITUS_TEST_HOOK=1`, en `dist-bench/`);
- lo sirve con `uv run hijitus-serve`, con gzip y con el ancho de banda y la latencia simulados en el servidor;
- lo abre en Chrome con la CPU de la página ralentizada por CDP (`Emulation.setCPUThrottlingRate`).

Cada métrica sigue la definición "desde → hasta" de la tabla de §6.1:

- **Editor usable / Pyodide listo:** tiempo desde la navegación (`performance.now()` de la página) hasta que el texto y los bloques son editables, o hasta que "Ejecutar" queda habilitado. La primera visita arranca sin caché; la visita con caché es una recarga con el Service Worker activo.
- **Texto → bloques:** desde el fin del debounce hasta los bloques dibujados, en un programa de 316 líneas, con 40 ediciones de una línea (`--samples`). Se toma el p95.
- **La barra de estado:** el benchmark abre la página con `?perf=1`, que hace que el aviso de cada sincronización traiga sus milisegundos y el detalle del redibujo (M107; sin ese parámetro el aviso es solo «Sincronizado · N sentencias»).
- **Bloques → texto:** desde que llega el evento de Blockly hasta que CodeMirror aplicó la transacción, con 40 ediciones de un campo. Se mide dentro de la app (`profile().blocks`). Se toma el p95. Incluye el re-parseo de la edición anterior si todavía no había terminado (`re-parseo pendiente` en el perfil).

Antes eran 15 y 20 muestras: con 15, el p95 era la muestra más lenta, y una sola pausa de recolección de basura decidía el resultado. Con 40, el p95 es la 38.ª. `--profile` muestra todas las muestras y el desglose de las tres peores.
- **Paso del depurador:** desde el comando hasta que el resaltado cambió en el texto y en los bloques, en Modo A. Se toma el p95 de 20 pasos.
- **Stop:** desde el pedido hasta que se puede ejecutar de nuevo, sobre un bucle infinito.
- **Consola: 100.000 líneas (M79):** no es de §6.1. Es el cuadro más largo de la página mientras un programa imprime 100.000 líneas; el objetivo es < 100 ms.

### Límites de la emulación

- **No es hardware real.** Es un equipo de escritorio con la CPU ralentizada, no la Chromebook de 4 núcleos y 4 GB de §6. La ralentización ×4 es la que usa Lighthouse para equipos móviles de gama media/baja; por eso se muestra la curva entera (×1 a ×6) en lugar de una sola cifra. La validación final en el equipo de referencia sigue pendiente.
- **La ralentización alcanza a la página.** No está verificado que alcance también al Worker de Pyodide. Las cifras de carga de Pyodide pueden ser optimistas en ese punto.
- **La red se limita en el servidor, no en el navegador.** Así alcanza también a los pedidos del Worker, que la emulación de red de Chrome no cubre. El servidor comprime con gzip, como cualquier hosting estático real.

## Resultados (10 Mbps, 40 ms de latencia por pedido)

| Métrica | Objetivo | CPU ×1 | CPU ×2 | CPU ×4 | CPU ×6 |
| --- | --- | --- | --- | --- | --- |
| Editor usable, primera visita | < 3 s | 1,14 s | 1,56 s | 2,23–2,32 s | 2,96 s |
| Pyodide listo, primera visita | < 20 s | 6,97 s | 7,69 s | 8,28–8,42 s | 9,08 s |
| Pyodide listo, visita con caché | < 4 s | 2,63 s | 2,98 s | 3,44–3,84 s | **4,05 s** |
| Texto → bloques (300 líneas) | < 50 ms | 7,4 ms | 16,5 ms | 24,7–26,3 ms | 37,0 ms |
| Bloques → texto | < 16 ms | 3,6 ms | 7,7 ms | 12,3–14,2 ms | **25,9 ms** |
| Paso del depurador (Modo A) | < 100 ms | 16,8 ms | 35,5 ms | 61,0–65,0 ms | 97,9 ms |
| Stop | < 1,5 s | 7,0 ms | 6,7 ms | 6,8–15,1 ms | 17,2 ms |

Con ×4 hay tres corridas (rango) y en las otras columnas, una.

Hasta CPU ×4 se cumplen todas. Con ×6 no se cumplen bloques → texto ni Pyodide con caché (por 50 ms), y el paso del depurador queda justo debajo del límite.

## Qué se optimizó (CPU ×4)

| Métrica | Antes | Después | Qué lo explica |
| --- | --- | --- | --- |
| Editor usable, primera visita | 3,36 s | 2,09 s | Compresión gzip en el servidor (la medición original era pesimista: ningún hosting real sirve sin compresión) y Pyodide arranca recién cuando el editor ya es usable |
| Texto → bloques | 110,8 ms | 24,7–26,3 ms | Parseo incremental de Tree-sitter; memo de la conversión por sentencia (guardada serializada: un acierto cuesta un `JSON.parse`); claves del redibujo por texto; parche de campos en el lugar en vez de recrear el bloque; layout que solo mueve lo que cambió; avisos y marcas de breakpoint que solo tocan los bloques que cambian |
| Bloques → texto | 197,2 ms* | 12,3–14,2 ms | Sincronización en una microtarea; caché de pilas (solo se serializa y compara la pila tocada); re-parseo diferido a después de pintar; buffers de Lezer de 128 nodos |

\* La primera medición arrancaba en `setFieldValue` y no en el evento de Blockly, y detectaba el cambio con un `setTimeout`. Las dos cosas sumaban esperas que no son parte de la métrica. Corregida la medición, el valor de partida comparable era de ~91 ms.

### Parser de Lezer (bloques → texto)

El resaltado de CodeMirror reparsea con Lezer dentro de cada `dispatch`. Lezer empaqueta los nodos chicos en `TreeBuffer`s de hasta 1024 nodos, y al reparsear reutiliza árboles enteros, nunca el interior de un buffer. En un programa con muchas sentencias cortas a nivel de módulo, cambiar un carácter volvía a parsear casi todo el archivo; en `x0 = 0` … `x299 = 299` no se reutilizaba nada. `src/app/pylang.ts` configura el parser con `bufferLength: 128`.

- **En Node:** una edición cuesta de 5 a 14 veces menos y el parseo completo no cambia.
- **En el benchmark con ×4 (20 muestras):** la mediana de bloques → texto bajó de ~14,5 a ~10,5 ms y el p95 de 21,5–25,6 a ~16,5 ms.

`test/pylang.test.ts` verifica la reutilización.

De paso apareció una fuga de memoria: los árboles de Tree-sitter viven en la memoria del WASM y nunca se liberaban (`tree.delete()`). Ahora se liberan.

## Presupuesto de rendimiento en CI (M47)

La línea de base en condiciones de referencia emuladas (CPU ×4, 10 Mbps, 40 ms de latencia, build de producción) se guarda en `tools/bench-baseline.json` (generada el 2026-12-18):

| Métrica | Objetivo | Línea de base (CPU ×4) | Límite CI (+30 %) |
| --- | --- | --- | --- |
| Editor usable, primera visita | < 3 s | 2,91 s | 3,78 s |
| Pyodide listo, primera visita | < 20 s | 10,66 s | 13,86 s |
| Pyodide listo, visita con caché | < 4 s | 4,62 s | 6,01 s |
| Texto → bloques (300 líneas) | < 50 ms | 31,7 ms | 41,2 ms |
| Bloques → texto | < 16 ms | 15,9 ms | 20,9 ms |
| Paso del depurador (Modo A) | < 100 ms | 98,0 ms | 127,5 ms |
| Stop | < 1,5 s | 25,6 ms | 33,2 ms |
| Consola: 100.000 líneas (M79) | < 100 ms | 45,7 ms | 59,4 ms |

CI corre `node tools/bench.mjs --cpu 4 --mbps 10 --latency 40 --samples 20 --check tools/bench-baseline.json` y falla si alguna métrica empeora más de un 30 % respecto de la línea de base (con un piso mínimo de 5 ms para métricas muy chicas). Para regenerar la línea de base tras una mejora deliberada: `--save-baseline tools/bench-baseline.json`.

## Lo que queda

- **Bloques → texto con CPU ×6.** Con ×4, el `dispatch` de CodeMirror bajó de ~10,7 a ~6,3 ms. Lo que queda es el reparseo de Lezer, el redibujo del resaltado, los márgenes y la lectura de la selección del DOM.
- **Texto → bloques.** Lo que más pesa es el redibujo en Blockly, la conversión `B` y la reconciliación de las ~240 sentencias. El lint de sangría (`lint.ts`) vuelve a tokenizar todo el texto en cada sincronización (~2 ms con ×4).
- **Medición en el equipo de referencia,** y en Firefox y Safari. La suite funcional sí corre en Firefox; ver `test/e2e/browser.ts`.
