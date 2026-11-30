# Resultados de F0: prototipos de riesgo

SPEC §7.1 pide validar cuatro supuestos con prototipos antes de construir, porque si alguno falla cambia la arquitectura. La salida esperada es que los cuatro funcionen o que se documente la alternativa.

**Resultado: los cuatro funcionan.** No hace falta cambiar la arquitectura de la spec.

## Condiciones de medición

Todas las cifras salen de las pruebas automatizadas de `test/e2e/` y de `test/`, con estas condiciones:

- **Equipo:** de escritorio, no el de referencia de §6 (Chromebook de 4 núcleos y 4 GB). Las cifras de tiempo hay que volver a medirlas ahí.
- **Navegador:** Google Chrome 156 sin interfaz. Firefox y Safari **no se probaron todavía**, y §6.2 exige las últimas dos versiones de ambos.
- **Servidor:** el de desarrollo de Vite, en local.
- **Runtime:** Pyodide 314.0.8 con Python 3.14.2.

## F0(a): round-trip Tree-sitter ↔ bloques con reconciliación de IDs

| Qué | Resultado |
| --- | --- |
| Contratos de §1.2 sobre el corpus (`test/corpus/`, 14 programas) | Se cumplen en el 100% |
| Pruebas basadas en propiedades | 10.000 workspaces aleatorios × 5 semillas, sin fallas |
| Texto → bloques, editar una línea en 316 líneas | ~20 ms en total, recreando 1 bloque y reutilizando 74 (objetivo: < 50 ms) |
| Bloques → texto | Edición, movimiento, alta y baja de bloques producen un único cambio de texto local |

**Hallazgo:** tree-sitter-python 0.25 agrupa distinto que CPython una asignación de tupla seguida de una línea que empieza con `[` o `(`. Está documentado en `bugs/tree_sitter.md`, con la mitigación aplicada (detección y paréntesis en el generador). La prueba de conformidad de parsers de §2.1 es la que tiene que detectar casos así.

## F0(b): pausa con `Atomics.wait` + `sys.monitoring` (Modo A)

| Qué | Resultado | Objetivo (§6.1) |
| --- | --- | --- |
| Pyodide listo (servidor local) | ~2,6 s | < 20 s en la primera visita, < 4 s con caché |
| Paso del depurador (comando → pausa en la UI) | p95 ≈ 0,7 ms | < 100 ms |
| Stop con interrupt buffer (bucle infinito) | 0–100 ms | < 1,5 s |
| Stop con `terminate()` + Worker de reserva precargado | 1000 ms (el segundo de espera de §4.6) | < 1,5 s |

También se verificó:

- *Step Into*, *Over* y *Out*, y la pausa al retornar con el valor devuelto.
- El inspector con aliasing detectado por `id()`.
- `input()` síncrono.
- Columnas PEP 657 convertidas a UTF-16 con tildes, `ñ` y emojis.
- Que la recursión infinita da `RecursionError` sin romper el intérprete, con límite 1000.

Detalles que conviene saber:

- **No hay un segundo `LINE`:** CPython no emite otro evento `LINE` al volver de una llamada a la mitad de una línea. Después de la pausa de retorno, la siguiente pausa es la línea siguiente.
- **`jsnull`:** en Pyodide, un `null` de JS llega a Python como `jsnull`, no como `None`.
- **COEP:** con COEP activo se bloquea todo recurso de otro origen. Por eso Pyodide y los medios de Blockly se sirven desde el mismo origen.
- **La reserva tarda en cargar:** el Worker de reserva tarda unos segundos en estar listo después del activo. Un `terminate()` en ese lapso cae en una carga completa de Pyodide.

## F0(c): Modo B con XHR síncrono por Service Worker

| Qué | Resultado | Objetivo (§6.1) |
| --- | --- | --- |
| Paso del depurador | p95 ≈ 2–3 ms | < 250 ms |
| Stop corriendo (`terminate()` + reserva) | ~40 ms | < 1,5 s |

También se verificó:

- `input()` interactivo y depuración paso a paso sin `crossOriginIsolated`.
- El long-polling por tramos: con tramos de 200 ms y una respuesta que tarda 1,1 s, el Worker vuelve a preguntar y la respuesta llega.
- La caída al **Modo C** (entrada precargada, `EOFError` en español al agotarse, sin depuración) cuando el navegador bloquea los Service Workers.

## F0(d): variante JSPI (modo J)

| Qué | Resultado |
| --- | --- |
| Paso del depurador | p95 ≈ 0,6–1,1 ms |
| Requisitos | Ni memoria compartida ni Service Worker; se verificó con los Service Workers bloqueados |

También se verificó: `input()` interactivo, paso a paso, entrar en funciones, `Stop` en pausa y `RecursionError`.

**Recomendación: mantener el Modo B como respaldo por defecto y dejar J como opción (`?jspi=1`).** J es más simple y más rápido que B, pero todavía no reúne las condiciones para sustituirlo:

- Solo se probó en Chrome 156. Falta verificar Firefox, Safari y ChromeOS (§6.2).
- Pyodide marca `callPromising` y `run_sync` como experimentales ("not yet stable").
- No probé cómo interactúa con recursiones profundas cerca del límite, ni con salida masiva.

Si esas verificaciones dan bien, J podría reemplazar a B y eliminaría el Service Worker como requisito del canal síncrono. El Service Worker seguiría haciendo falta para el caché PWA (§3.1).

## Pendiente para F1 y F2

Hecho después de F0:

- **Inyección de COOP/COEP desde el Service Worker y caché PWA.** En un servidor estático sin esos headers, la página llega al Modo A tras una recarga. Con caché, "Ejecutar" queda habilitado en ~3,0 s (objetivo: < 4 s); en la primera visita, Python estuvo listo en 3,3–5,7 s después de la recarga (`test/e2e/static.e2e.test.ts`).
- **`iframe` `sandbox` con origen opaco para entregas de terceros, en Modo A.** Una ruta indirecta (`importlib`) llega a `js`, pero IndexedDB y la red hacia afuera quedan bloqueadas (`test/e2e/security.e2e.test.ts`). También están el gancho de importación y el watchdog de 10 s.
- **Prueba de conformidad Tree-sitter vs. CPython.** Encontró que Tree-sitter acepta errores de sangría, `print "x"` y `012`; ahora los detecta `src/sync/lint.ts`.

Sigue pendiente:

- **Medición en el equipo de referencia** de §6 y en Firefox y Safari.
- **CORS para el `iframe` aislado en hostings estáticos:** el Worker y Pyodide tienen que servirse con `Access-Control-Allow-Origin`. Si el hosting no lo envía, la UI pide confirmación antes de ejecutar sin aislamiento.

También quedaron hechos, después de F0:

- la pausa ante excepciones sin atrapar y los breakpoints desde los bloques;
- de F3: el formateador, la vista de memoria y el módulo `lienzo`.
