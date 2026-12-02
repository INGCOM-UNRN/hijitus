# Rendimiento: métricas de SPEC §6.1

## Cómo se mide

```sh
node tools/bench.mjs --cpu 4 --mbps 10 --latency 40 [--profile] [--cpuprofile] [--out archivo.md]
```

El benchmark hace todo esto solo:
- compila un build de producción con el gancho de pruebas (`HIJITUS_TEST_HOOK=1`, en `dist-bench/`);
- lo sirve con `uv run hijitus-serve`, con gzip y con el ancho de banda y la latencia simulados en el servidor;
- lo abre en Chrome con la CPU de la página ralentizada por CDP (`Emulation.setCPUThrottlingRate`).

Cada métrica sigue la definición "desde → hasta" de la tabla de §6.1:

- **Editor usable / Pyodide listo:** tiempo desde la navegación (`performance.now()` de la página) hasta que el texto y los bloques son editables, o hasta que "Ejecutar" queda habilitado. La primera visita arranca sin caché; la visita con caché es una recarga con el Service Worker activo.
- **Texto → bloques:** desde el fin del debounce hasta los bloques dibujados, en un programa de 316 líneas, con 15 ediciones de una línea. Se toma el p95.
- **Bloques → texto:** desde que llega el evento de Blockly hasta que CodeMirror aplicó la transacción, con 20 ediciones de un campo. Se mide dentro de la app (`profile().blocks`). Se toma el p95.
- **Paso del depurador:** desde el comando hasta que el resaltado cambió en el texto y en los bloques, en Modo A. Se toma el p95 de 20 pasos.
- **Stop:** desde el pedido hasta que se puede ejecutar de nuevo, sobre un bucle infinito.

### Límites de la emulación

- **No es hardware real.** Es un equipo de escritorio con la CPU ralentizada, no la Chromebook de 4 núcleos y 4 GB de §6. La ralentización ×4 es la que usa Lighthouse para equipos móviles de gama media/baja; por eso se muestra la curva entera (×1 a ×6) en lugar de una sola cifra. La validación final en el equipo de referencia sigue pendiente.
- **La ralentización alcanza a la página.** No está verificado que alcance también al Worker de Pyodide. Las cifras de carga de Pyodide pueden ser optimistas en ese punto.
- **La red se limita en el servidor, no en el navegador.** Así alcanza también a los pedidos del Worker, que la emulación de red de Chrome no cubre. El servidor comprime con gzip, como cualquier hosting estático real.

## Resultados (10 Mbps, 40 ms de latencia por pedido)

| Métrica | Objetivo | CPU ×1 | CPU ×2 | CPU ×4 | CPU ×6 |
| --- | --- | --- | --- | --- | --- |
| Editor usable, primera visita | < 3 s | 1,09 s | 1,43 s | 2,09 s | 2,74 s |
| Pyodide listo, primera visita | < 20 s | 6,82 s | 7,32 s | 7,96 s | 8,56 s |
| Pyodide listo, visita con caché | < 4 s | 2,49 s | 2,81 s | 3,51 s | 3,78 s |
| Texto → bloques (300 líneas) | < 50 ms | 10,6 ms | 23,0 ms | 34,6 ms | **52,9 ms** |
| Bloques → texto | < 16 ms | 5,7 ms | 9,9 ms | **18,2 ms** | **29,7 ms** |
| Paso del depurador (Modo A) | < 100 ms | 16,9 ms | 25,5 ms | 53,2 ms | 81,3 ms |
| Stop | < 1,5 s | 5,2 ms | 5,6 ms | 12,3 ms | 18,1 ms |

Hasta CPU ×2 se cumplen todas. Con ×4 se cumplen todas salvo bloques → texto (18,2 ms contra 16). Con ×6 tampoco se cumple texto → bloques.

## Qué se optimizó (CPU ×4)

| Métrica | Antes | Después | Qué lo explica |
| --- | --- | --- | --- |
| Editor usable, primera visita | 3,36 s | 2,09 s | Compresión gzip en el servidor (la medición original era pesimista: ningún hosting real sirve sin compresión) y Pyodide arranca recién cuando el editor ya es usable |
| Texto → bloques | 110,8 ms | 34,6 ms | Parseo incremental de Tree-sitter; memo de la conversión por sentencia; claves del redibujo por texto; parche de campos en el lugar en vez de recrear el bloque; layout que solo mueve lo que cambió |
| Bloques → texto | 197,2 ms* | 18,2 ms | Sincronización en una microtarea; caché de pilas (solo se serializa y compara la pila tocada); re-parseo diferido a después de pintar |

\* La primera medición arrancaba en `setFieldValue` y no en el evento de Blockly, y detectaba el cambio con un `setTimeout`. Las dos cosas sumaban esperas que no son parte de la métrica. Corregida la medición, el valor de partida comparable era de ~91 ms.

De paso apareció una fuga de memoria: los árboles de Tree-sitter viven en la memoria del WASM y nunca se liberaban (`tree.delete()`). Ahora se liberan.

## Lo que queda

- **Bloques → texto con CPU ×4 o más.** Unos 10 ms (a ×4) son el `dispatch` de CodeMirror, y el perfil de CPU (`--cpuprofile`) muestra que la mayor parte es el parser Lezer del resaltado de sintaxis, que reparsea la región editada de forma sincrónica. Bajarlo requeriría tocar la integración de lenguaje de CodeMirror.
- **Texto → bloques con CPU ×6.** Lo que sigue pesando es la conversión `B` y la reconciliación de las ~240 sentencias.
- **Medición en el equipo de referencia,** y en Firefox y Safari. La suite funcional sí corre en Firefox; ver `test/e2e/browser.ts`.
