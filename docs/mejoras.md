# Mejoras: plan de implementación

Las mejoras propuestas en diciembre de 2026, sobre la versión 0.2.0, en el formato en que se
implementan: una ficha por mejora, con un criterio de terminado que se puede verificar. Este archivo es
la fuente de verdad del estado de cada una. M01–M50 salen del diagnóstico del anexo A; M51–M100 son
mejoras de calidad de vida: fricciones del uso diario, casi todas chicas y sin dependencias. M101–M106
cubren el Apunte integrado y perfiles de ventanas. M107–M122 son una segunda tanda de calidad de vida
de la interfaz en general. M123–M222 reúnen 100 mejoras adicionales organizadas en 10 categorías.

## Cómo se trabaja con este plan

1. **Elegir** la próxima mejora de la ola en curso (§1), cuyas dependencias estén `hecha`. Dentro de una
   ola, primero las de prioridad alta.
2. **Marcarla** `en curso` en su ficha, en el mismo commit que empieza el trabajo o en uno aparte.
3. **Implementar** hasta cumplir el «Hecho cuando» completo. Si en el camino aparece algo que la ficha
   no prevé, se anota en la ficha. Si es grande, se agrega como ficha nueva al final (M101, M102…).
4. **Cerrar** en el commit que termina el trabajo:
   - la ficha pasa a `hecha`, con el hash del commit;
   - las pruebas del criterio están en la suite y pasan en CI;
   - CHANGELOG `[Sin publicar]` si el cambio se ve (regla de AGENTS.md);
   - AGENTS.md si cambia un comando o una invariante, y su documento de `docs/arquitectura/` si cambia
     cómo funciona un área o aparece una trampa.
5. **Commits:** semánticos, sin coautoría, con el ID en el cuerpo (`Mejora: M09`). El tipo sigue las
   reglas de versiones de AGENTS.md: `feat` para lo que agrega algo al alumno o al docente; `test`,
   `ci`, `refactor`, `docs` y `chore` para lo demás.
6. **No mezclar** dos mejoras en un commit, salvo que una sea dependencia directa de la otra.

**Estados:** `pendiente`, `en curso`, `hecha`, `descartada` (con el motivo), `bloqueada` (con lo que
falta).

**Prioridad:** alta, media, baja. **Esfuerzo:** S (días), M (semanas), L (más de un mes).

## 1. Olas

| Ola                | Objetivo                                                                                        | Mejoras                                                                                                                                                                                                                                                                      |
| :----------------- | :---------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Consolidar      | Red de seguridad y deudas baratas. Sin dependencias                                             | M02, M03, M09, M10, M11, M13, M16, M20, M45, M46, M47, M48, M49, M50                                                                                                                                                                                                         |
| 2. Estructura      | Separar `main.ts` y medir lo que hoy no se mide                                                 | M17, M18, M01, M12, M14, M15, M19, M21                                                                                                                                                                                                                                       |
| 3. Producto        | Lo que más pide el aula                                                                         | M22, M43, M29, M30, M33, M32, M37, M35, M06, M04, M05, M24, M25, M26, M34, M44, M31                                                                                                                                                                                          |
| 4. Docente y banco | Herramientas para autores y correctores                                                         | M38, M39, M40, M41, M42                                                                                                                                                                                                                                                      |
| 5. Largo plazo     | Alto costo o valor más acotado                                                                  | M07, M08, M23, M27, M28, M36                                                                                                                                                                                                                                                 |
| 6. Calidad de vida | Fricciones del uso diario. Casi todas sin dependencias: se pueden intercalar con las otras olas | Alta: M55, M75, M77, M81, M92, M64, M98, M107, M109, M111. Media: M51, M52, M54, M57, M58, M59, M61, M65, M66, M68, M70, M71, M72, M73, M74, M76, M78, M79, M82, M83, M84, M87, M91, M93, M95, M96, M97, M108, M110, M112, M113, M114, M115, M116, M119, M122. Baja: M53, M56, M60, M62, M63, M67, M69, M80, M85, M86, M88, M89, M90, M94, M99, M100, M117, M118, M120, M121 |
| 7. Apunte integrado | Leer y estudiar el apunte del curso dentro de hijitus sin frontera de confianza, con perfiles de ventanas | M101, M102, M103, M104, M105, M106 |
| 8. Expansión | 100 mejoras nuevas categorizadas en 10 áreas (bloques, editor, runtime, depurador, lienzo, proyectos, bancos, apunte, accesibilidad y operación) | M123–M222 |

## 2. Fichas

### Sincronización y edición

#### M01 · Prueba generativa de sincronización en Node

- **Prioridad / esfuerzo:** alta · M · **Ola:** 2 · **Depende de:** M17
- **Qué:** correr las operaciones aleatorias de `test/e2e/sincronizacion.e2e.test.ts` sobre el
  `SyncController` con Blockly en jsdom, con miles de casos por corrida.
- **Dónde:** `test/sync-lienzo.test.ts` (nuevo), `src/app/sync/` (de M17).
- **Hecho cuando:**
  - la suite unitaria corre al menos 2.000 operaciones con los mismos invariantes que la e2e (texto
    válido, bloques = texto, impresión sin cachés = texto, IDs estables, deshacer y rehacer);
  - si Blockly no alcanza en jsdom para `WorkspaceSvg`, se documenta por qué en esta ficha y queda
    `descartada`.
- **Estado:** pendiente

#### M02 · Corrida semanal de la prueba generativa ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** un workflow programado que corre la prueba de sincronización con semilla aleatoria y
  `E2E_SYNC_ALL=1` en Chrome.
- **Dónde:** `.github/workflows/sync-semanal.yml`.
- **Hecho cuando:**
  - corre una vez por semana y a pedido (`workflow_dispatch`);
  - si falla, abre un issue con la semilla, el programa y las operaciones (el mensaje de la prueba);
  - no abre un issue repetido si ya hay uno abierto con la misma etiqueta.
- **Estado:** hecha. `.github/workflows/sync-semanal.yml` corre todos los lunes (`0 6 * * 1`) y por `workflow_dispatch` con semilla aleatoria (o manual) y `E2E_SYNC_ALL=1` en Chrome; si falla, verifica si ya hay un issue abierto con etiqueta `sync-generativa` antes de abrir uno nuevo con la semilla, el comando para reproducir y el mensaje del fallo.

#### M03 · Más operaciones en la prueba generativa ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** sumar operaciones al generador: crear un bloque desde la paleta, editar el código de un
  opaco, renombrar una variable desde el menú, colapsar, formatear con ruff, pegar texto.
- **Dónde:** `test/e2e/sincronizacion.e2e.test.ts`.
- **Hecho cuando:**
  - cada operación nueva aparece en al menos una de cada cinco corridas con la semilla por defecto;
  - los bugs que aparezcan quedan corregidos, cada uno con su caso fijo en «regresiones»;
  - la corrida por defecto sigue debajo de 5 minutos en Chrome.
- **Estado:** hecha. Sumadas `crear`, `opaco`, `renombrar`, `colapsar`, `formatear` y `pegar` a `test/e2e/sincronizacion.e2e.test.ts` (con aserción de que todas aparecen en la corrida por defecto; duración medida: 4m 34s en Chrome). Encontró un bug en `menus.ts` (formatear un programa ya formateado dejaba la barra de estado en «Formateando…»), corregido con su caso fijo en «regresiones».

#### M04 · Menos sentencias opacas ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** medir qué construcciones del corpus caen en opaco y darle bloque a las más frecuentes (hoy,
  por ejemplo, `s.count(x)` y las tuplas dentro de listas).
- **Dónde:** `tools/opacos.py` o `.mjs` (nuevo, el informe), `src/sync/toBlocks.ts`, `model.ts`,
  `generate.ts`, `src/blocks/defs.ts`, `convert.ts`.
- **Hecho cuando:**
  - hay un informe reproducible con el ranking de construcciones opacas;
  - las tres primeras tienen bloque, con su caso en el corpus y en las pruebas de propiedades;
  - el porcentaje de sentencias opacas del corpus baja y el informe lo muestra.
- **Estado:** hecha. El informe es `docs/opacos.md` (`OPACOS_DIR=<clon del banco> npm run opacos`).
  En el banco (136 programas), las tres primeras construcciones convertibles eran los f-strings con
  expresiones en los campos, los métodos fuera de la lista y las listas por comprensión; las tres
  tienen bloque (corpus `56_comprensiones_metodos_fstrings.py`, generador de propiedades y prueba
  e2e). Sentencias con alguna parte opaca: banco de 13 (2,2 %) a 3 (0,5 %), que son los errores de
  sintaxis a propósito de los ejercicios de depurar; corpus escrito a mano de 33 de 518 (6,4 %) a
  17 de 533 (3,2 %).

#### M05 · Motivo de cada opaco ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** el bloque opaco dice qué parte impide convertirlo («`lambda` no tiene bloque»).
- **Dónde:** `toBlocks.ts` (guardar el nodo culpable en `Unsupported`), `model.ts`, `fieldcode.ts` o el
  tooltip del bloque.
- **Hecho cuando:**
  - cada opaco del corpus tiene un motivo no vacío;
  - el tooltip o un ícono del bloque lo muestra, en español;
  - una prueba e2e verifica el motivo de dos casos.
- **Estado:** hecha. Cada `fail()` de `toBlocks.ts` da su motivo; lo que no tiene bloque por tipo de
  nodo sale de `src/sync/opacity.ts`. Pruebas: `test/opacos.test.ts` y «el tooltip de un opaco dice
  por qué…» en `app.e2e.test.ts`.

#### M06 · Destello del bloque que cambió ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** después de una edición en el texto, los bloques recreados o parcheados destellan un
  instante.
- **Dónde:** `src/blocks/render.ts` (lista de bloques tocados), `main.ts`, `style.css`.
- **Hecho cuando:**
  - editar un número en el texto marca solo su bloque;
  - se respeta `prefers-reduced-motion` (M45);
  - una prueba e2e verifica la clase en el bloque tocado y no en los demás.
- **Estado:** hecha. `IncrementalRenderer.lastTouched()`, `flash()` en `canvas.ts` y la clase
  `hijitus-destello` en `style.css`. Con `prefers-reduced-motion`, la marca queda fija, sin
  animación. Prueba: «editar un número en el texto destella solo su bloque» en `app.e2e.test.ts`.

#### M07 · Botón «Ordenar el lienzo»

- **Prioridad / esfuerzo:** baja · S · **Ola:** 5 · **Depende de:** —
- **Qué:** reacomoda las pilas como el layout automático (`layout` en `main.ts`) a pedido, y se puede
  deshacer.
- **Dónde:** `main.ts` (menú Ver), `storage.ts` (layout).
- **Hecho cuando:** el texto no cambia, las pilas quedan en el orden del texto y el layout guardado se
  actualiza. Lo prueba una e2e.
- **Estado:** pendiente

#### M08 · Corregir el bug de tree-sitter-python

- **Prioridad / esfuerzo:** baja · M · **Ola:** 5 · **Depende de:** —
- **Qué:** corregir la gramática para la tupla sin paréntesis seguida de una línea con `[` o `(`
  (`bugs/tree_sitter.md`) y enviar el arreglo upstream.
- **Dónde:** fork o parche de `tree-sitter-python`, `src/sync/toBlocks.ts` (`hasBareNewline`).
- **Hecho cuando:**
  - hay un PR upstream;
  - con la gramática corregida, `13_divergencias.py` no reporta divergencias;
  - se decide si se quitan las defensas de `G` (`needsTupleParens`) o se dejan.
- **Estado:** pendiente

### Calidad y pruebas

#### M09 · Linter ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** Biome, o ESLint con `typescript-eslint` en modo con tipos (`no-floating-promises`,
  `no-unused-vars`, `consistent-type-imports`).
- **Dónde:** `package.json` (`npm run lint`), configuración, `.github/workflows/ci.yml`.
- **Hecho cuando:**
  - `npm run lint` existe y pasa sin errores en `main`;
  - CI lo corre antes de las pruebas;
  - las reglas desactivadas están justificadas en la configuración;
  - AGENTS.md lo menciona en Comandos y deja de decir «Todavía no hay linter».
- **Estado:** hecha. Biome 2.6 (`biome.jsonc`, versión fija), porque typescript-eslint pide
  `typescript <6.1` y el proyecto usa TypeScript 7. Se usa el preset recomendado más
  `noUnusedVariables`, `noUnusedImports` y `useImportType` como errores, y las reglas con tipos de
  nursery `noFloatingPromises` y `noMisusedPromises`. Biome infiere los tipos también entre módulos, y
  el código ya marcaba con `void` las promesas sueltas, así que no encontraron ninguna. Una prueba
  con una promesa sin `void` confirma que la regla salta.
  - Se apagan, con el motivo en la configuración, `noNonNullAssertion`, `useTemplate`,
    `useIterableCallbackReturn` y `noImportantStyles`. En CSS también `noDescendingSpecificity`,
    `noExplicitAny` en las pruebas y `noFocusedTests` fuera de ellas.
  - Lo demás se corrigió: imports de tipos, imports y variables sin usar, operadores coma,
    asignaciones dentro de expresiones y `let` sin tipo. Las pocas excepciones justificadas van con
    `biome-ignore`: los caracteres de control buscados a propósito y el `any` de la serialización de
    Blockly.

#### M10 · Validación profunda de los mensajes del Worker ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** `validate` revisa el contenido de `paused` (pila, variables, valores, subexpresiones) y de
  `finished.error`, con topes de tamaño y profundidad.
- **Dónde:** `src/runtime/protocol.ts`, `test/protocol.test.ts`.
- **Hecho cuando:**
  - un `Value` mal formado, una pila con un frame inválido o un `error` sin `type` se descartan o se
    sanean;
  - hay una prueba de mensajes hostiles con al menos 1.000 mensajes aleatorios: ninguno hace tirar
    `validate`, y lo que devuelve cumple el tipo;
  - la UI no cambia con los mensajes válidos (las e2e del depurador siguen pasando).
- **Estado:** hecha.
  - `validate` reconstruye `paused` con `validPaused`, que cubre `validFrame`, `validValue`,
    `validSubexpr` y `validPos`. `finished.error` se reconstruye con `validError`. Solo quedan los
    campos del tipo.
  - Topes en `VALIDATE_CAPS`: profundidad 32, 50.000 nodos por mensaje, textos de 20.000 caracteres,
    2.000 frames y 5.000 entradas.
  - Lo inválido de adentro de una pausa se descarta sin perderla: perderla dejaría al Worker
    esperando.
  - Un error sin `type` se descarta.
  - `test/protocol.test.ts` cubre:
    - el saneamiento, los topes (también con un valor cíclico);
    - 2.000 mensajes hostiles (`PBT_CASES` × 2), mutados desde mensajes válidos: ninguno hace tirar
      a `validate`, y lo aceptado cumple el tipo.
  - Las e2e del depurador, las trazas y los modos pasan igual.

#### M11 · Fallas de WebKit

- **Prioridad / esfuerzo:** alta · M · **Ola:** 1 · **Depende de:** —
- **Qué:** que la suite e2e pase completa en WebKit. Fallas en la corrida 48837338683:
  1. bloque opaco: la edición con el CodeMirror del bloque no llega al texto;
  2. error de sintaxis persistente: ruido de CSP que el filtro no reconocía;
  3. servidor local (Modo A) y 4. archivos externos aislados: el programa en el `iframe` aislado
     nunca pide la entrada;
  4. abrir un `.md`: WebKit informa como error de la página el bloqueo de la consigna sin CORS, que
     la prueba provoca a propósito.
- **Dónde:** `test/e2e/*.ts`, `src/runtime/sandbox.ts`, `src/blocks/fieldcode.ts`.
- **Hecho cuando:**
  - el job de WebKit pasa en CI;
  - la sección «Problemas conocidos» del CHANGELOG se actualiza.
- **Notas:** WebKit no corre en Fedora (faltan ICU 74 y WPE de Ubuntu). Se depura en CI, o en un
  contenedor de Ubuntu.
- **Estado:** en curso. 2 y 5 se verificaron en CI (corrida 49344392771). Las demás se depuraron en un
  contenedor de Ubuntu (`mcr.microsoft.com/playwright:v1.65.1-noble`, con el repositorio montado):
  - 1 y M04: el cambio llega al texto, pero tarde: Blockly entrega sus eventos en un
    `requestAnimationFrame`, y WebKit sin interfaz deja de pintar cuadros hasta 2 s después de cerrar el
    editor del opaco. Las pruebas esperan el texto en lugar de un tiempo fijo.
  - 3 y 4: WebKit no deja aislado un iframe de origen opaco, así que un archivo externo corre en el
    Modo C. Las pruebas usan la entrada precargada, y el aviso del Modo C ya no dice que recargar lo
    arregla (`modeCHint`).
  - M49/M50: en una página aislada, lo que se le pone a `navigator.storage` no llega a la página; la
    prueba envuelve `StorageManager.prototype.persist`.
  - Service Worker (`static.e2e`): en la primera visita toma la página mientras baja la gramática, y
    WebKit informa ese corte como error de una página que se recarga enseguida; se ignora solo ahí.
  - Pendiente: la latencia del depurador falló una vez en CI por un error del Service Worker al cargar
    `worker.ts` («FetchEvent.respondWith … Load failed»), que no se reproduce en el contenedor. Falta
    ver el job de WebKit en verde.

#### M12 · Firefox lento con más de 1000 líneas

- **Prioridad / esfuerzo:** media · M · **Ola:** 2 · **Depende de:** —
- **Qué:** en esta máquina, «Sincronizar» con 1.100 líneas tarda más de 30 s en Firefox. La prueba
  «más de 1000 líneas» falla, y arrastra a la siguiente. Pasa igual antes de los cambios de diciembre
  de 2026.
- **Dónde:** `src/blocks/render.ts`, `main.ts` (`render`, `layout`), `tools/bench.mjs`.
- **Hecho cuando:**
  - hay un perfil de Firefox que muestra dónde se va el tiempo;
  - la sincronización manual de 1.100 líneas tarda menos de 10 s en Firefox en el equipo de
    referencia;
  - la prueba pasa en Firefox de forma estable (tres corridas seguidas).
- **Estado:** pendiente

#### M13 · Umbral de tiempo de `static.e2e`

- **Prioridad / esfuerzo:** baja · S · **Ola:** 1 · **Depende de:** —
- **Qué:** la visita con caché tiene que habilitar Ejecutar en menos de 4 s, y falla con la máquina
  cargada (4.283 ms).
- **Dónde:** `test/e2e/static.e2e.test.ts`.
- **Hecho cuando:** el umbral se compara contra una medición de referencia de la misma corrida (por
  ejemplo, la primera visita), o se toma la mejor de dos visitas. La prueba sigue detectando una caché
  rota.
- **Estado:** pendiente

#### M14 · Cobertura de las pruebas e2e

- **Prioridad / esfuerzo:** media · M · **Ola:** 2 · **Depende de:** —
- **Qué:** cobertura de V8 de Chrome por Playwright, convertida y unida a la de Node.
- **Dónde:** `test/e2e/browser.ts`, `package.json` (`npm run coverage:e2e`).
- **Hecho cuando:**
  - un informe HTML muestra la cobertura conjunta de `src/`;
  - la lista de los 10 archivos menos cubiertos queda en esta ficha como insumo.
- **Estado:** pendiente

#### M15 · Pruebas de mutación en `src/sync/`

- **Prioridad / esfuerzo:** baja · M · **Ola:** 2 · **Depende de:** —
- **Qué:** Stryker sobre `src/sync/` con la suite unitaria.
- **Dónde:** `stryker.config.json`, `package.json`.
- **Hecho cuando:**
  - hay una corrida con su puntaje;
  - los mutantes sobrevivientes de `print.ts` y `reconcile.ts` están revisados y, los que lo merecen,
    cubiertos con pruebas nuevas.
- **Estado:** pendiente

#### M16 · Casillas de SPEC §6.3 ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** marcar los criterios de aceptación cumplidos, cada uno con el enlace a su prueba.
- **Dónde:** `SPEC.md` §6.3, `test/version.test.ts` o una prueba nueva.
- **Hecho cuando:**
  - cada casilla marcada nombra el archivo de prueba que la sostiene;
  - una prueba falla si una casilla marcada nombra un archivo que no existe;
  - las que no se cumplen (corpus real, estados de §2.5) dicen qué falta.
- **Estado:** hecha. Marcadas las 6 casillas cumplidas en `SPEC.md` §6.3 (incluyendo estados incompletos, ahora cubiertos fila por fila en `test/e2e/estados.e2e.test.ts`); la de corpus real queda sin marcar indicando qué falta (M38). `test/version.test.ts` verifica que cada casilla marcada nombra archivos existentes.

### Arquitectura

#### M17 · Separar `main.ts` ✅

- **Prioridad / esfuerzo:** alta · L · **Ola:** 2 · **Depende de:** M09
- **Qué:** sacar de `main.ts` (3.000 líneas) al menos:
  - `SyncController`: el estado de la sincronización y una interfaz chica (`onTextChange`,
    `onBlocksChange`, `flush`), que recibe la vista y el workspace por parámetro;
  - los proyectos y archivos;
  - las guías y las entregas;
  - los menús.
- **Dónde:** `src/app/sync/`, `src/app/files.ts`, `src/app/guias.ts`, `src/app/menus.ts`.
- **Hecho cuando:**
  - `main.ts` queda debajo de 1.000 líneas y solo cablea;
  - el `SyncController` no importa nada del DOM fuera de lo que recibe;
  - la suite e2e completa pasa sin cambios de comportamiento;
  - AGENTS.md describe la estructura nueva.
- **Notas:** hacerlo en varios commits `refactor`, un módulo por vez, con la suite e2e en verde en cada
  uno.
- **Estado:** hecha. `main.ts` pasó de 4.000 líneas a 200, que crean las
  piezas, conectan los módulos y arrancan:
  - El `SyncController` (`src/app/sync/controller.ts`) recibe la vista, el workspace y los `SyncHooks`
    de la interfaz, y no toca el DOM.
  - Los proyectos y archivos están en `files.ts` y `tabs.ts`, las guías y los enlaces en `guias.ts`,
    las entregas en `entregaui.ts` y los menús en `menus.ts`.
  - Además salieron `editor.ts`, `canvas.ts`, `canvaskeys.ts`, `blockcmds.ts`, `theme.ts`,
    `dialogs.ts`, `ejecucion.ts`, `consignaui.ts` y `probar.ts`.
  - Lo compartido va por `ctx.ts`, y cada módulo registra sus oyentes en un `init*`.

  Las fichas escritas antes dicen `main.ts` en «Dónde»: ahora es el módulo de esa área (la lista está
  en AGENTS.md, «Mapa del código»).

  Se hizo en tres commits `refactor` (`43d31da`, `e96c227` y el que cierra la ficha), con la suite e2e
  entera en verde en cada uno. M09 (el linter)
  todavía no estaba: los imports sin usar se controlaron con `tsc --noUnusedLocals`.

#### M18 · Máquina de estados de la sincronización  ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 2 · **Depende de:** M17
- **Qué:** reemplazar las banderas sueltas (`rendering`, `pendingReparse`, `dirtyTops`, `blocksStale`)
  por estados explícitos con transiciones válidas.
- **Dónde:** `src/app/sync/`.
- **Hecho cuando:**
  - una transición inválida tira una excepción en desarrollo;
  - hay pruebas unitarias de cada transición;
  - la prueba generativa (M01 o la e2e) pasa.
- **Estado:** hecha. `src/app/sync/state.ts` (`SyncState`) reemplaza `rendering`, `pendingReparse`,
  `dirtyTops`, `blocksStale` y `blocksScheduled` por varias máquinas chicas (texto → bloques, bloques →
  texto, re-parseo diferido, cambios al lienzo y pilas sucias). En desarrollo una transición inválida
  tira `InvalidTransition`; `test/syncstate.test.ts` prueba cada evento desde cada estado y la suite
  e2e completa (con la generativa) pasa. Se hizo antes de M17: el estado ya vive en `src/app/sync/`, y
  el `SyncController` de M17 lo va a usar.

#### M19 · Carga diferida de módulos

- **Prioridad / esfuerzo:** media · M · **Ola:** 2 · **Depende de:** M17
- **Qué:** cargar con `import()` el depurador, la vista de memoria, Markdown y consignas, YAML de pruebas
  y la entrega cuando se usan.
- **Dónde:** `main.ts` y los módulos afectados, `vite.config.ts`.
- **Hecho cuando:**
  - el JS inicial (gzip) baja al menos un 25 % respecto de 0.2.0, medido en el build;
  - el tiempo hasta «Sincronizado» no empeora (`tools/bench.mjs`);
  - una prueba verifica el tope de tamaño del JS inicial.
- **Estado:** pendiente

#### M20 · AGENTS.md al día ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** corregir el estado («Fase en curso: F0(a)») y partir las secciones largas en documentos por
  área (`docs/arquitectura/*.md`), dejando en AGENTS.md el índice, los comandos y las invariantes.
- **Dónde:** `AGENTS.md`, `docs/`.
- **Hecho cuando:**
  - el estado coincide con lo implementado;
  - ninguna sección de AGENTS.md pasa de 40 líneas;
  - todo lo que se movió está enlazado.
- **Estado:** hecha. El estado dice lo implementado (0.2.0, F0–F3 y v2). La sección «Estructura del
  núcleo» (102 líneas) pasó a `docs/arquitectura/` (sincronización, interfaz, ejecución, proyectos,
  bancos y pruebas), y AGENTS.md la reemplaza por el «Mapa del código», que enlaza cada documento. La
  sección más larga tiene 25 líneas.

#### M21 · Despliegue de vista previa por PR

- **Prioridad / esfuerzo:** baja · S · **Ola:** 2 · **Depende de:** —
- **Qué:** cada PR publica su build en una ruta propia y comenta el enlace.
- **Dónde:** `.github/workflows/`.
- **Hecho cuando:** un PR de prueba recibe su enlace y la página funciona en Modo A (Service Worker con
  el alcance correcto).
- **Estado:** pendiente

### Runtime y depurador

#### M22 · Imports entre archivos del proyecto ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 3 · **Depende de:** —
- **Qué:** `import otro` entre archivos del proyecto (R3 de `ROADMAP.md`): escribir los archivos en el
  sistema de archivos de Pyodide antes de ejecutar, y que el depurador y los tracebacks digan de qué
  archivo es cada línea.
- **Dónde:** `src/runtime/harness.py`, `protocol.ts` (`StartMsg` con los archivos), `run.ts`,
  `debugui.ts`, `positions.ts`.
- **Hecho cuando:**
  - un proyecto con `main.py` y `util.py` corre, depura (Step Into entra a `util.py` y cambia de
    pestaña) y muestra el traceback con el archivo correcto;
  - en Probar casos también funciona;
  - hay trazas de referencia nuevas en `traces.e2e.test.ts`;
  - el zip de la entrega incluye los archivos importados.
- **Estado:** hecha.
  - `StartMsg.files` lleva los otros `.py` del proyecto.
  - En el harness, un finder (`_Proyecto`) los compila con su nombre. El depurador y el traceback los siguen, y el error dice el archivo.
  - Los breakpoints y las condiciones de otros archivos viajan como `índice × 10⁶ + línea`, por el mismo canal del Modo A.
  - El Runner tiene un texto congelado por archivo. Una pausa, un error, un enlace del traceback o una cabecera de la pila de otro archivo cambian de pestaña. En una pausa también se puede cambiar a mano; corriendo, no.
  - Probar casos también los recibe.
  - La entrega suma los que importa cada ejercicio, en la raíz del zip, con `importa` en `entrega.json` (campo opcional, sigue siendo `formato: 1`). dredd tiene que copiarlos al correr el ejercicio (§6.1 de `docs/banco-ejercicios.md`).
  - Hay 4 trazas nuevas (61 en total).
  - Las e2e están en `imports.e2e`, en `runtime.e2e`, que también prueba Probar casos, y en `modes.e2e`, con B y J.
  - Límites:
    - un archivo con el nombre de un módulo ya cargado (p. ej. `random.py`) no lo tapa;
    - el programa no puede importarse a sí mismo por su nombre.
  - El plan nombraba `positions.ts` y `debugui.ts`: no hizo falta tocarlos.

#### M23 · `class` con bloque propio ✅

- **Prioridad / esfuerzo:** media · L · **Ola:** 5 · **Depende de:** M04
- **Qué:** clases simples (atributos y métodos con `self`) con bloque. Hoy van a opaco
  (`class_definition`).
- **Dónde:** `model.ts`, `toBlocks.ts`, `generate.ts`, `print.ts`, `scope.ts` (ámbito de clase),
  `defs.ts`, `convert.ts`, `render.ts`.
- **Hecho cuando:**
  - el corpus tiene al menos tres programas con clases que pasan los contratos de round-trip;
  - el generador de propiedades produce clases;
  - el análisis de ámbitos respeta la regla de clase de Python.
- **Estado:** hecha.
  - `class` simple con bloque propio (`py_class`): a lo sumo una base que es un nombre, docstring, métodos y atributos de clase, en su propia pila como un `def`. `self.x` y `p.nombre` son `py_getattr`, también como destino de `=` y `+=`.
  - Quedan opacas, con su motivo: varias bases, `metaclass=`, `class C():` y las decoradas.
  - Ámbito: lo del cuerpo de la clase no se ve desde sus métodos ni desde una clase anidada; lo respetan el análisis, el renombrado y «ir a la definición». Esquema (M68) con las clases. «Extraer función» rechaza tramos en el cuerpo de una clase, los que contienen una clase y los que usan `super()`.
  - Corpus: `57_clases_punto`, `58_clases_cuenta` y `59_clases_herencia` pasan los contratos de round-trip. El generador de propiedades produce clases, y pasan las 10.000.
  - Arreglo de paso: el impresor perdía la línea en blanco después del docstring (también la de un `def`).
  - SPEC §1.1 actualizada: las clases simples y `obj.attr` pasan a tener bloque.

#### M24 · Breakpoints condicionales y «ejecutar hasta el cursor» ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Dónde:** `debugui.ts`, `run.ts`, `harness.py`, `protocol.ts` (breakpoints con condición).
- **Hecho cuando:**
  - un breakpoint con condición pausa solo cuando la condición es verdadera, en los modos A, B y J;
  - un error en la condición se muestra y no corta el programa;
  - «Ejecutar hasta el cursor» pausa en la sentencia del cursor;
  - hay trazas de referencia de los dos.
- **Estado:** hecha.
  - **Condición del breakpoint:**
    - se edita con el botón derecho en el margen, desde el menú del bloque o desde Ejecutar;
    - se rechaza lo que tiene efectos, con el mensaje de M25;
    - viaja en `start.conditions` y, si cambia en una pausa, con `Cmd.CONDITIONS`;
    - el harness no pausa si es falsa; en RUN, además, no apaga la línea;
    - si da error, pausa y lo muestra en la consola.
  - **Ejecutar hasta el cursor** (Ctrl+F10 y Ejecutar):
    - es un breakpoint de un solo uso en la sentencia del cursor o del bloque con el foco;
    - sin ejecución, depura empezando con Continuar.
  - **Pruebas:**
    - 5 trazas de referencia nuevas en `traces.e2e`;
    - en Modo A, `debugui.e2e`: el diálogo, el cambio en la pausa y el error;
    - en B y J, `modes.e2e`.

#### M25 · Expresiones vigiladas ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M10
- **Qué:** una lista de expresiones que se evalúan en cada pausa, sin efectos (la misma regla que
  `_subexprs`: sin llamadas).
- **Dónde:** `harness.py`, `protocol.ts`, `run.ts`, inspector.
- **Hecho cuando:**
  - las expresiones persisten por archivo;
  - una con llamadas se rechaza con un mensaje claro;
  - hay prueba e2e en Modo A.
- **Estado:** hecha.
  - La lista está arriba del inspector.
  - `watches.ts` rechaza al agregarla una expresión con efectos (llamadas, `:=`, lambda,
    comprensiones), con un mensaje que dice qué tiene. El harness repite la regla
    (`_compile_watch`).
  - Se guarda por archivo en `localStorage`, con la clave del archivo, estable al renombrar.
  - Viaja en `start.watches` y vuelve en `paused.watches`. `validate` la sanea (M10).
  - Cambiarla en una pausa la evalúa enseguida con `Cmd.WATCH`, sin seguir, en A, B y J.
  - Pruebas:
    - unitarias en `test/watches.test.ts`;
    - e2e en Modo A en `runtime.e2e` y `debugui.e2e`;
    - en B y J, en `modes.e2e`.

#### M26 · Valores sobre los bloques al pausar ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** en una pausa, las variables de la sentencia actual se muestran como globos sobre sus
  bloques.
- **Dónde:** `debugui.ts`, `main.ts` (posiciones de los bloques).
- **Hecho cuando:** los globos aparecen y desaparecen al seguir, no tapan los controles, y una prueba
  e2e los verifica.
- **Estado:** hecha.
  - `BlockValues`, en `blockvalues.ts`, pone una capa HTML sobre el lienzo con un globo
    `nombre = valor` sobre cada variable de la sentencia pausada:
    - los bloques `py_name` de la cabecera y de las expresiones;
    - los campos de las variables de un `for`.
  - El valor sale del frame de la pausa o de las globales.
  - La capa no recibe el mouse. Un globo que caería sobre un control (zoom, papelera, barras, caja
    de bloques) no se muestra.
  - Los globos siguen a su bloque al desplazar o hacer zoom, y se van al seguir.
  - El plan decía `debugui.ts` y `main.ts`: quedó en un módulo propio que usa el Runner.
  - La e2e está en `debugui.e2e`.

#### M27 · Paso atrás ✅

- **Prioridad / esfuerzo:** media · L · **Ola:** 5 · **Depende de:** M18
- **Qué:** guardar las instantáneas del inspector en cada pausa y poder volver a las anteriores (solo
  la vista, sin deshacer efectos).
- **Dónde:** `run.ts`, `debugui.ts`.
- **Hecho cuando:**
  - «Paso atrás» muestra la posición y las variables de la pausa anterior, hasta 500 pausas;
  - queda claro en la interfaz que el programa no retrocede.
- **Estado:** hecha.
  - El Runner guarda las pausas de la sesión, hasta 500.
  - «Paso atrás» (botón, Ctrl+Shift+F10, Ejecutar) y «Paso adelante» (Ctrl+Shift+F11) muestran la posición, las variables (con lo que cambió en esa pausa), las vigiladas y los globos de una pausa anterior.
  - Es solo la vista. Un aviso en el inspector dice que el programa no retrocede, el resaltado pasa a punteado (no solo cambia el color), y cualquier comando sigue desde la pausa actual.
  - No dependió de M18: el historial es del Runner, no de la sincronización.
  - e2e en `debugui.e2e`, con el tope de 500.

#### M28 · Paquetes de Pyodide a pedido

- **Prioridad / esfuerzo:** baja · M · **Ola:** 5 · **Depende de:** —
- **Qué:** `import numpy` o `matplotlib` los descarga con aviso de peso, y matplotlib dibuja en el
  lienzo.
- **Dónde:** `harness.py` (`_guarded_import`), `wheels.ts`, `public/hijitus-sw.js` (caché).
- **Hecho cuando:** los dos funcionan en los modos A y B, quedan cacheados para trabajar sin conexión,
  y se respeta la seguridad de §5 (no se habilita `micropip` al alumno).
- **Estado:** pendiente

### Alumno y pedagogía

#### M29 · Grabadora de actividad

- **Prioridad / esfuerzo:** alta · L · **Ola:** 3 · **Depende de:** —
- **Qué:** lo que define `docs/grabadora.md`, por fases (§8 de ese documento).
- **Hecho cuando:** se cumplen las fases 1 y 2 de `docs/grabadora.md` y las decisiones de su §9 están
  tomadas y anotadas.
- **Estado:** pendiente

#### M30 · Modo examen

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M29
- **Qué:** `docs/proctoring.md` §5.2: reloj, señales visibles para el alumno y restricciones opcionales,
  activado por la consigna (`examen: true`).
- **Hecho cuando:**
  - las señales viajan en el zip y se listan en `resumen.md`;
  - el alumno ve un aviso de lo que se registra antes de empezar;
  - dredd las resume en su informe.
- **Estado:** pendiente

#### M31 · Recorrido de primer uso

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** un recorrido de cinco pasos que muestra que bloques y texto son el mismo programa, y cómo
  ejecutar y depurar.
- **Dónde:** `src/app/recorrido.ts` (nuevo), `localStorage` (visto).
- **Hecho cuando:**
  - aparece solo la primera vez, se puede saltar y se puede repetir desde Ayuda;
  - se maneja con teclado y pasa axe.
- **Estado:** pendiente

#### M32 · Ayuda en cada bloque de la paleta ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** tooltip con la sintaxis Python y un ejemplo corto (§0: sintaxis, no lenguaje natural).
- **Dónde:** `src/blocks/defs.ts`.
- **Hecho cuando:** todos los bloques `py_*` tienen tooltip, y una prueba unitaria falla si un bloque
  nuevo no lo tiene.
- **Estado:** hecha

#### M33 · Autocompletado por ámbito

- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** el autocompletado del editor ofrece los nombres visibles en la posición del cursor
  (`visibleNames` de `scope.ts`) antes que las palabras del documento.
- **Dónde:** `src/app/pylang.ts`, `main.ts`.
- **Hecho cuando:** dentro de una función se ofrecen sus parámetros y locales y no los locales de otra
  función. Lo prueba una e2e.
- **Estado:** pendiente

#### M34 · Evaluación animada de subexpresiones

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M26
- **Qué:** al pausar, los valores de `paused.subexprs` se muestran sobre los bloques de cada
  subexpresión, en orden de evaluación.
- **Hecho cuando:**
  - se ven en el bloque y en el texto;
  - una prueba e2e verifica un caso con cortocircuito;
  - se respeta `prefers-reduced-motion`.
- **Estado:** pendiente

#### M35 · Historial de versiones con diferencias ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** un panel que lista las versiones guardadas (`versions`, hasta 50), muestra la diferencia con
  la actual y permite restaurar una.
- **Dónde:** `storage.ts`, panel nuevo en `dock.ts`.
- **Hecho cuando:** restaurar es una transacción de CodeMirror (se puede deshacer). Lo prueba una e2e.
- **Estado:** hecha

#### M36 · Exportar los bloques como imagen ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 5 · **Depende de:** —
- **Qué:** Archivo › Exportar bloques como SVG o PNG.
- **Hecho cuando:** la imagen incluye todas las pilas con el tema actual. Lo prueba una e2e.
- **Estado:** hecha

#### M37 · El caso mínimo que falla ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** en Pruebas, destacar el primer caso fallido con la diferencia de salida marcada desde el
  primer carácter distinto.
- **Dónde:** `src/app/casosui.ts`, `casos.ts`.
- **Hecho cuando:**
  - los casos con `huella` no muestran la salida esperada (deckard-python §3.4);
  - hay prueba unitaria de la diferencia y e2e de la vista.
- **Estado:** hecha

### Docente y banco

#### M38 · Corpus real

- **Prioridad / esfuerzo:** alta · M · **Ola:** 4 · **Depende de:** decisión de anonimización
- **Qué:** sumar al corpus de round-trip entregas reales anonimizadas, hasta 300 (SPEC §6.3).
- **Dónde:** `test/corpus/real/`, una herramienta de anonimización (nombres, legajos, comentarios
  personales).
- **Hecho cuando:**
  - hay al menos 300 programas reales en el corpus y pasan los contratos;
  - el proceso de anonimización está documentado y acordado con la cátedra.
- **Estado:** pendiente

#### M39 · Abrir una entrega en hijitus

- **Prioridad / esfuerzo:** media · M · **Ola:** 4 · **Depende de:** —
- **Qué:** abrir el zip de una entrega (`formato: 1`) en modo de solo lectura, con su código, sus
  pruebas y, con M29, su grabación.
- **Dónde:** `entrega.ts` (lectura), `main.ts`.
- **Hecho cuando:**
  - se ve el código de cada ejercicio y se pueden correr sus pruebas sin modificar el proyecto del
    usuario;
  - el código corre aislado (§5: es de un tercero).
- **Estado:** pendiente

#### M40 · Validador de consignas para autores

- **Prioridad / esfuerzo:** media · M · **Ola:** 4 · **Depende de:** —
- **Qué:** abrir una consigna `.hijitus.md` y su `pruebas.yaml` y ver los errores de formato con los
  mensajes de deckard-python, más una vista previa.
- **Dónde:** `markdown.ts`, `pruebas.ts`, menú nuevo.
- **Hecho cuando:** los errores coinciden con los de deckard-python en los casos de conformidad.
- **Estado:** pendiente

#### M41 · Variantes de ejercicio por alumno

- **Prioridad / esfuerzo:** media · M · **Ola:** 4 · **Depende de:** —
- **Qué:** consignas parametrizadas que deckard instancia por legajo; hijitus muestra la variante del
  alumno.
- **Dónde:** deckard-python (primero la especificación), `entrega.ts`, la ficha del catálogo.
- **Hecho cuando:** la especificación está en deckard-python, con caso de conformidad, y una guía de
  prueba la usa de punta a punta.
- **Estado:** pendiente

#### M42 · Vista docente del progreso

- **Prioridad / esfuerzo:** media · L · **Ola:** 4 · **Depende de:** backend R4, o dredd
- **Qué:** progreso por guía y ejercicio a partir de las entregas.
- **Hecho cuando:** se decidió dónde vive (dredd o backend) y la primera versión muestra el estado por
  alumno y ejercicio de una guía real.
- **Estado:** bloqueada: depende de la decisión de backend (R4)

### Accesibilidad y dispositivos

#### M43 · Lienzo con teclado ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 3 · **Depende de:** —
- **Qué:** navegación por teclado de Blockly (plugin `@blockly/keyboard-navigation` o el soporte de
  Blockly 13) sin chocar con los atajos de hijitus (F5, F10, F11).
- **Hecho cuando:**
  - se puede recorrer, editar, mover y borrar bloques sin mouse, y el texto se sincroniza;
  - axe pasa;
  - una e2e hace una edición completa solo con teclado.
- **Estado:** hecha. Blockly 13 trae la navegación en el núcleo (sin el plugin) y no choca con F5,
  F10 ni F11; mover, eliminar, editar, insertar desde la caja, copiar, deshacer y el menú ya
  sincronizaban. Faltaba: las ~160 etiquetas, avisos y atajos que `msg/es` no traduce
  (`src/blocks/msg-es.ts`, con `test/msg-es.test.ts` contra la próxima versión), Ctrl+Alt+B para pasar
  del texto al bloque de la línea y de vuelta (también en Ver), y los atajos del lienzo en Ayuda.
  Prueba: `test/e2e/teclado.e2e.test.ts` (edición completa, foco después de un redibujo, etiquetas en
  español y axe sobre el lienzo), en Chrome y Firefox.

#### M44 · Tablets

- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M11
- **Qué:** arrastre, zoom con dos dedos y menú contextual con pulsación larga en el lienzo.
- **Hecho cuando:** una e2e con emulación táctil (Chrome y WebKit) mueve un bloque y abre su menú, y se
  probó en un iPad real.
- **Estado:** en curso. Blockly 13 ya maneja el arrastre, el zoom con dos dedos y el menú con pulsación
  larga; se agregó lo de Safari en iPad (sin selección ni menú del sistema al mantener apretado, sin
  zoom de la página con doble toque) y `test/e2e/tactil.e2e.test.ts` (arrastre, menú y zoom), que pasa
  en Chrome con toques reales, en Firefox y en WebKit (CI, corrida 49344392771). Falta probarlo en un
  iPad real.

#### M45 · `prefers-reduced-motion`

- **Prioridad / esfuerzo:** baja · S · **Ola:** 1 · **Depende de:** —
- **Qué:** sin transiciones decorativas. La tortuga anima igual, porque es la salida del programa,
  pero los destellos y paneles no.
- **Dónde:** `style.css`, `main.ts`.
- **Hecho cuando:** una e2e con `reducedMotion: 'reduce'` verifica que no hay transiciones.
- **Estado:** en curso. Parcialmente cubierto: `.hijitus-destello`, `.dock-tab.waiting` y `.apunte-spinner` ya tienen `@media (prefers-reduced-motion: reduce)` en `src/app/style.css`, y `test/e2e/app.e2e.test.ts` verifica el destello con `reducedMotion: 'reduce'`. Falta cubrir las transiciones restantes (`transition` en `style.css` y `apunte-aparece`) y la prueba e2e general que verifique que no quedan transiciones decorativas.

#### M46 · Aviso antes de cerrar ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** `beforeunload` si hay una ejecución en curso o un guardado pendiente (`saveNow`).
- **Dónde:** `main.ts`.
- **Hecho cuando:** sin nada pendiente no hay aviso, y con un programa corriendo sí. Lo prueba una
  e2e.
- **Estado:** hecha

### Rendimiento, seguridad y privacidad

#### M47 · Presupuesto de rendimiento (§6.1) ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** medir con `tools/bench.mjs` en el equipo de referencia de §6.1 y fijar umbrales en CI.
- **Dónde:** `docs/rendimiento.md`, `tools/bench.mjs`, `ci.yml`.
- **Hecho cuando:**
  - `docs/rendimiento.md` tiene la medición en el equipo de referencia;
  - CI falla si una métrica empeora más de un 30 % respecto de la línea de base guardada.
- **Estado:** hecha. `tools/bench.mjs` suma `--save-baseline` y `--check` (falla con código 1 si una métrica empeora > 30 % respecto de `tools/bench-baseline.json`), `docs/rendimiento.md` documenta la línea de base emulada de referencia (CPU ×4, 10 Mbps, 40 ms) y `.github/workflows/ci.yml` agrega el job `perf`. (La validación en hardware Chromebook real sigue anotada en `docs/rendimiento.md`.)

#### M48 · CSP en la página principal ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** una Content-Security-Policy estricta para la página (hoy solo el `iframe` aislado tiene la
  suya), entregada por el Service Worker, por `<meta>` y por `hijitus-serve`.
- **Hecho cuando:**
  - la suite e2e pasa sin violaciones de CSP;
  - la prueba de seguridad verifica que un `<script>` inyectado no corre.
- **Estado:** hecha.
  - CSP estricta sin `'unsafe-inline'` en `script-src` (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; ...`) entregada en `<meta>` (`index.html`), en el Service Worker (`public/hijitus-sw.js`, navegaciones) y en `hijitus-serve` (`devserver/hijitus_devserver/server.py`, `.html` y `/`).
  - El puente del iframe aislado pasó a `public/hijitus-sandbox.js` (`<script crossorigin="anonymous" src="…">`), eliminando `'unsafe-inline'` también del sandbox.
  - Lo prueban `devserver/tests/test_server.py`, `test/e2e/security.e2e.test.ts` (M48: `<script>` inyectado bloqueado + 0 violaciones) y `test/e2e/a11y.e2e.test.ts` (con `bypassCSP: true` para `axe-core`).

#### M49 · Almacenamiento persistente ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** pedir `navigator.storage.persist()` al guardar el primer proyecto, y mostrar en Ayuda si se
  concedió.
- **Dónde:** `storage.ts`, `main.ts`.
- **Hecho cuando:** se pide una sola vez, no bloquea si se rechaza, y una e2e verifica la llamada.
- **Estado:** hecha. `requestPersistence` en `storage.ts` (antes se pedía al abrir la base, en cada
  visita, sin informar la respuesta), y Ayuda › Tus datos en este navegador. Pruebas:
  `test/persistencia.test.ts` y `test/e2e/datos.e2e.test.ts`.

#### M50 · «Borrar todos mis datos» ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** un ítem en Ayuda que borra IndexedDB, `localStorage`, `sessionStorage` y la caché del
  Service Worker, con confirmación. Además, un texto breve de qué se guarda y dónde (Ley 25.326).
- **Hecho cuando:** después de borrar y recargar, hijitus arranca como en la primera visita. Lo prueba
  una e2e.
- **Estado:** hecha. `eraseAll` en `src/app/datos.ts` (todas las bases del origen, la caché y el
  registro del Service Worker, y al final `localStorage` y `sessionStorage`); Ayuda › Borrar todos mis
  datos y el botón de Ayuda › Tus datos en este navegador, que dice qué se guarda y dónde. Pruebas:
  `test/datos.test.ts` y `test/e2e/datos.e2e.test.ts`, que compara con una primera visita en Chrome y
  Firefox.

### Calidad de vida: editor de texto

Las ediciones de esta sección son transacciones de CodeMirror: un solo paso de deshacer y la
sincronización de siempre hacia los bloques. `basicSetup` ya trae, por línea, mover (Alt+↑/↓), copiar
(Alt+Shift+↓), comentar (Ctrl+/), ampliar la selección (Ctrl+I) y plegar.

#### M51 · Convertir en borrador y volver ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Ctrl+Shift+/ convierte las sentencias seleccionadas en líneas `# [borrador]` y, si ya lo
  son, las vuelve a código. Es lo mismo que deshabilitar en el lienzo, sin escribir el prefijo a mano.
- **Dónde:** `src/app/textcmds.ts` (nuevo, puro), `main.ts` (atajo y menú Editar), `src/sync/` para el
  prefijo de cada línea física (`draftCanon`).
- **Hecho cuando:**
  - un `if` con su cuerpo va y vuelve igual, incluido un string de varias líneas;
  - el bloque queda deshabilitado y, al volver, habilitado con el mismo ID;
  - es un solo paso de deshacer; lo prueban una unitaria y una e2e.
- **Estado:** hecha. `toggleDraft` en `src/app/textcmds.ts` (y `toggleDraftLines` si el texto no parsea);
  el prefijo de las líneas de un string sale del texto y no de `draftCanon`. Ctrl+Shift+/ se toma por la
  tecla física (`e.code`); en los teclados en español `/` es Shift+7 y el atajo es Ctrl+Alt+D. El ID se
  conserva porque `reconcile` empareja un borrador de una sentencia con esa sentencia (`pairOutsideGaps`).
  Pruebas: `test/textcmds.test.ts`, `test/sync.test.ts` y `test/e2e/editor.e2e.test.ts`.

#### M52 · Mover una sentencia entera ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Alt+↑/↓ sobre la cabecera de una sentencia compuesta mueve la sentencia con su cuerpo y
  la re-sangra si cambia de nivel; dentro de una sentencia simple sigue moviendo la línea.
- **Dónde:** `textcmds.ts`, el árbol de Lezer o el modelo (`parsed`, rangos), `main.ts`.
- **Hecho cuando:**
  - mover un `for` por encima de un `def` deja el programa válido y el `for` entero;
  - los breakpoints y el ID del bloque se conservan;
  - lo prueba una e2e que compara con el lienzo (`snapshot`).
- **Estado:** hecha. `moveStmt` en `textcmds.ts`; en el borde de un cuerpo sale del padre y re-sangra.
  `relocateBreakpoints` (`debugui.ts`) lleva los breakpoints con la sentencia, y `reconcile` conserva
  los IDs de las dos sentencias intercambiadas. Con un error de sintaxis rige el movimiento por línea.

#### M53 · Duplicar una sentencia entera ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** M52
- **Qué:** Alt+Shift+↓ sobre la cabecera de una sentencia compuesta la duplica con su cuerpo, como
  «Duplicar» en el lienzo.
- **Dónde:** `textcmds.ts`, `main.ts`.
- **Hecho cuando:** duplicar un `while` deja dos bloques iguales con IDs distintos, en un solo paso de
  deshacer (e2e).
- **Estado:** hecha. `duplicateStmt` en `textcmds.ts`; e2e en `editor.e2e.test.ts`.

#### M54 · Saltar entre huecos con Tab ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** si hay huecos `___` en el texto, Tab selecciona el siguiente y Shift+Tab el anterior; en el
  lienzo, el mismo atajo lleva al próximo hueco vacío.
- **Dónde:** `textcmds.ts` (usa el árbol de Lezer, como `reserved.ts`), `main.ts`, `src/blocks/`.
- **Hecho cuando:**
  - sin huecos, Tab sigue sangrando como hoy;
  - un `___` dentro de un string o un comentario no cuenta;
  - lo prueba una e2e en las dos vistas.
- **Estado:** hecha, con un cambio: hoy Tab no sangra en el editor (no está `indentWithTab`, para que
  Tab saque el foco del editor), así que sin huecos Tab sigue haciendo eso. Con huecos, Tab queda en el
  editor y se sale con Ctrl+Alt+B (al lienzo), como dice Ayuda › Atajos de teclado. En el lienzo es un atajo de
  `Blockly.ShortcutRegistry` sobre entradas vacías y nombres `___` (`canvasHoles` en `canvaskeys.ts`).

#### M55 · Guías de sangría y aviso de tabs y espacios mezclados ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** líneas verticales tenues en cada nivel de sangría. Si el archivo mezcla tabs y espacios, la
  barra de estado lo dice y ofrece convertir todo a la unidad del archivo (`indentUnit`) con un clic.
- **Dónde:** `main.ts` (extensión de CodeMirror), `style.css`, `src/sync/lint.ts` (ya detecta la
  inconsistencia).
- **Hecho cuando:**
  - las guías se ven en los dos temas con contraste suficiente (a11y.e2e);
  - la conversión es un solo paso de deshacer y deja el programa con el mismo AST (juez CPython);
  - lo prueba una e2e.
- **Estado:** hecha. `indentGuides`, `refreshIndentWarn` y `convertIndent` en `editor.ts`; `mixedIndent` y
  `normalizeIndent` en `textcmds.ts` (juez CPython en `test/textcmds.test.ts`). El aviso también aparece
  con un `TabError`, que es cuando más sirve. Las guías no son texto: axe no las audita, y el color es
  tenue a propósito.

#### M56 · Plegado sincronizado con el lienzo ✅

- **Prioridad / esfuerzo:** baja · M · **Ola:** 6 · **Depende de:** —
- **Qué:** plegar un `def` en el texto colapsa su bloque, y colapsar el bloque pliega el texto.
- **Dónde:** `main.ts` (efectos de plegado de CodeMirror y evento de colapso de Blockly),
  `src/blocks/render.ts` (el colapsado sobrevive al redibujo, como el layout).
- **Hecho cuando:**
  - plegar y desplegar en cualquiera de las dos vistas se refleja en la otra;
  - editar otra parte del texto no despliega nada;
  - lo prueba una e2e.
- **Estado:** hecha. `applyFoldsToBlocks` y `foldFromBlock` en `canvas.ts`, para toda sentencia compuesta (no solo
  `def`). `render.ts` no cambió: el colapsado se vuelve a aplicar desde los plegados del texto después de
  cada redibujo.

#### M57 · Ir a la definición ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** F12 o Ctrl+clic sobre un nombre lleva al `def` o a la primera asignación en su ámbito, en el
  texto y en el lienzo.
- **Dónde:** `src/sync/scope.ts` (`bindingScope` más la sentencia que liga), `main.ts`.
- **Hecho cuando:**
  - un nombre local de una función va a su asignación local, no a la global del mismo nombre;
  - un nombre sin definición muestra un aviso en la barra de estado;
  - lo prueban una unitaria de `scope.ts` y una e2e.
- **Estado:** hecha. `firstBinding` y `definitionSite` en `scope.ts`; `src/app/names.ts` (puro) resuelve el
  nombre del cursor, con las comprensiones y las lambdas, y `goToDefinition` en `editor.ts`. Pruebas:
  `test/scope.test.ts`, `test/names.test.ts` y `editor.e2e`.

#### M58 · Apariciones por ámbito ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** con el cursor sobre una variable se resaltan sus apariciones en el mismo ámbito (y en los
  bloques), no las del mismo texto en otra función, como hace hoy `highlightSelectionMatches`.
- **Dónde:** `scope.ts` (lista de rangos de un nombre en un ámbito), `main.ts`, `style.css`.
- **Hecho cuando:** con `x` local en dos funciones, el cursor en una no resalta la otra (unitaria y
  e2e).
- **Estado:** hecha. `occurrences` en `names.ts` y el plugin `scopedNames` en `editor.ts`. Se resalta solo con el
  texto sincronizado (no fuerza la sincronización con cada movimiento del cursor, por §6.1).

#### M59 · Renombrar con F2 desde el texto ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** M58
- **Qué:** F2 sobre una variable en el editor abre el diálogo de renombrar y usa `renameInScope`,
  como el menú del bloque. Hoy F2 solo renombra archivos desde la pestaña.
- **Dónde:** `main.ts`.
- **Hecho cuando:**
  - renombra en su ámbito y respeta las comprensiones y las funciones anidadas;
  - un nombre que choca con otro visible pide confirmación;
  - es un solo paso de deshacer (e2e).
- **Estado:** hecha. F2 en el editor usa `renameVariable`, que ahora comparte con el menú del bloque (diálogo
  propio en lugar de `window.prompt`, y confirmación si el nombre choca). Se encontró y corrigió que
  renombrar no redibujaba los bloques. Una variable de comprensión o de lambda se renombra en el texto.

#### M60 · Pegar re-sangrando ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** el código pegado se re-sangra al nivel de la línea del cursor y a la unidad del archivo.
- **Dónde:** `textcmds.ts` (puro), `main.ts` (manejador de pegado).
- **Hecho cuando:**
  - pegar un bloque sangrado con tabs dentro de un `for` con 4 espacios da un programa válido;
  - las líneas de adentro de un string multilínea no se tocan;
  - lo prueban unitarias y una e2e.
- **Estado:** hecha. `reindentPaste` en `textcmds.ts` y `pasteReindented` en `editor.ts`: actúa solo al pegar
  en una línea vacía (o con solo sangría) fuera de strings y comentarios.

### Calidad de vida: bloques

Las ediciones desde el lienzo siguen el camino de siempre: `printModule` y una transacción mínima.

#### M61 · Buscador en la paleta ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un campo arriba de la caja de herramientas. Escribir `append` o `while` muestra los bloques
  que coinciden por tipo, texto o tooltip.
- **Dónde:** `src/blocks/defs.ts` (`toolbox`), `main.ts`, `style.css`.
- **Hecho cuando:**
  - buscar «lista» muestra los bloques de datos de listas;
  - se maneja con el teclado (Enter agrega el primero al lienzo);
  - lo prueba una e2e, también en a11y.e2e.
- **Estado:** hecha. `src/app/paleta.ts`: el índice se arma una vez con un workspace sin dibujo, a partir de
  la caja de herramientas, y busca por el texto del bloque, por `SEARCH_WORDS` (cómo se llama en
  castellano: «lista», «mientras»), por la categoría y por el tooltip, en ese orden y sin tildes. El
  campo va sobre el toolbox pero fuera de su árbol (si no, Blockly le pasa el foco a una categoría).
  Enter agrega el primero, Escape limpia y ↓ pasa a los resultados. Pruebas: `test/paleta.test.ts`,
  `bloques.e2e` y `a11y.e2e`.

#### M62 · Categoría «Recientes» ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** una categoría con los últimos ocho tipos de bloque usados, guardada en `localStorage`.
- **Dónde:** `defs.ts` (toolbox dinámico), `main.ts`.
- **Hecho cuando:** después de usar `py_while`, aparece primero en Recientes, también tras recargar
  (e2e).
- **Estado:** hecha. La categoría `custom: 'RECIENTES'` la arma `setupPalette`; cuenta como usado un bloque de la
  paleta que se crea en el lienzo (soltado, buscado o pegado), no lo que crea la sincronización. Se
  guardan los bloques (con sus preparados, M63), no solo los tipos, en `hijitus-recientes`.

#### M63 · Bloques preparados en la paleta ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** variantes armadas de los bloques más usados: `for x in range(___)`, `print(___)`,
  `x = int(input("…"))`, `if __name__ == "__main__":`.
- **Dónde:** `defs.ts` (`toolbox`).
- **Hecho cuando:** cada variante, soltada en el lienzo, produce exactamente el texto previsto (e2e).
- **Estado:** hecha. `PRESETS` en `defs.ts`. El `if __name__ == "__main__":` ya estaba (el bloque `py_main`
  con `main()` adentro). Prueba en `bloques.e2e`.

#### M64 · Escribir una expresión en un hueco ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 6 · **Depende de:** —
- **Qué:** doble clic (o Enter) en un hueco vacío abre un editor chico. Lo que se escribe (`len(xs) - 1`)
  se parsea y entra como bloques, sin armar cada pieza a mano.
- **Dónde:** `src/blocks/fieldcode.ts` (el mini editor existe para los opacos), `defs.ts`, `main.ts`
  (sub-parseo con el `SnippetParser`).
- **Hecho cuando:**
  - una expresión válida entra como bloques; una inválida no cambia nada y lo dice;
  - una sentencia (`x = 1`) en un hueco de valor se rechaza con un mensaje;
  - es un solo paso de deshacer (e2e).
- **Estado:** hecha. `parseHoleExpr` en `src/app/hueco.ts` (puro, `test/hueco.test.ts`) convierte el texto
  con el parser y `toBlocks` de la sincronización: lo inválido, lo vacío, más de una expresión y
  las sentencias se rechazan con un mensaje, y lo que está fuera del subconjunto queda opaco. El
  editor (`#hole-editor` en `canvaskeys.ts`) se abre con doble clic sobre el hueco (`holeAtPoint`) o con
  Enter con el foco en él (atajo `hijitus-escribir-hueco`, antes que `perform_action`). Los bloques
  se agregan y conectan en un grupo de eventos, así que la sincronización deja un solo cambio del
  texto. Prueba en `bloques.e2e`.

#### M65 · Envolver en… ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** el menú contextual de un bloque de sentencia ofrece «Envolver en if / for / while / def /
  try»: la sentencia y las que le siguen seleccionadas quedan en el cuerpo.
- **Dónde:** `defs.ts` (`customContextMenu`), `main.ts`.
- **Hecho cuando:**
  - envolver deja la condición o el iterable como hueco `___`;
  - es un solo paso de deshacer y los IDs de lo envuelto se conservan;
  - lo prueba una e2e, y la operación entra en la prueba generativa (M03).
- **Estado:** hecha. `wrapStmts` en `textcmds.ts` (puro, `test/wrap.test.ts`). El menú del bloque llega por
  `setStmtServices` (`defs.ts`) y abre un diálogo con la construcción y cuántas sentencias. Las
  cabeceras son `if ___:`, `for x in ___:`, `while ___:`, `def funcion():` (el nombre queda
  seleccionado: un `___` como nombre sería un identificador válido y no un hueco) y `try:` con
  `except ___:`. Si lo envuelto son solo comentarios, el cuerpo lleva `...`. Los IDs se conservan
  porque la reconciliación compara la lista aplanada de sentencias. `envolver` está en las
  `BLOCK_OPS` de `sincronizacion.e2e` (y en `KEEP_IDS`).

#### M66 · Desenvolver ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** «Quitar el if (conservar el cuerpo)» en el menú de las sentencias compuestas: el cuerpo
  queda en su lugar, un nivel menos sangrado.
- **Dónde:** `defs.ts`, `main.ts`.
- **Hecho cuando:**
  - funciona con `if` (sin `elif`/`else`), `for`, `while`, `with` y `try` sin manejadores;
  - en los otros casos la opción no aparece;
  - es un solo paso de deshacer (e2e).
- **Estado:** hecha. `unwrappable` y `unwrapStmt` en `textcmds.ts`; la opción del menú es «Quitar el if
  (conservar el cuerpo)», y lo mismo para `for`, `while` y `try`. **Desvío:** `with` no está en
  el modelo (siempre es opaco), así que no se ofrece. Un `try` sin `except` conserva también el
  cuerpo del `finally`, y el comentario de la cabecera queda como línea propia. `desenvolver`
  está en las `BLOCK_OPS` de `sincronizacion.e2e`. Esa prueba ya no cuenta como bloque un `...`
  que queda solo en su cuerpo, porque ahí es el cuerpo vacío (§2.5).

#### M67 · Extraer una función ✅

- **Prioridad / esfuerzo:** baja · M · **Ola:** 6 · **Depende de:** M65
- **Qué:** sobre una sentencia y las que le siguen, «Extraer a una función…» crea un `def` con ese
  cuerpo y deja la llamada en su lugar. Los parámetros son los nombres que se leen y se asignan
  antes; si se asigna algo que se usa después, va en el `return`.
- **Dónde:** `src/sync/refactor.ts` (nuevo, puro, sobre el modelo y `scope.ts`), `main.ts`.
- **Hecho cuando:**
  - en el corpus, extraer cualquier tramo de sentencias simples da un programa con la misma salida
    (prueba con CPython);
  - un tramo con `return`, `break` o `continue` se rechaza con un mensaje;
  - es un solo paso de deshacer.
- **Estado:** hecha. `extractFunction` en `src/sync/refactor.ts`. El `def` va antes de la sentencia de
  arriba del todo que contiene el tramo, y la llamada queda en su lugar. Los parámetros salen de lo
  que el tramo lee antes de asignarlo seguro y que el ámbito ya ligó (antes en el texto, o en el
  bucle que lo contiene). El `return` lleva lo que asigna y se lee afuera: en el módulo, en
  cualquier lado (las funciones leen globales), y en un bucle, también lo que lee el propio tramo.
  Se rechazan con un mensaje `return`, `break` o `continue` que escapan del tramo, el código opaco,
  una función anidada, un nombre ocupado y las sentencias que comparten línea. En el corpus,
  `test/refactor.test.ts` extrae 3166 tramos de una a tres sentencias simples. Todos compilan y dan
  la misma salida y el mismo tipo de error en CPython (`tools/pyrun.py`). El menú del bloque ofrece
  «Extraer a una función…» (nombre y cuántas sentencias), en un paso de deshacer (`bloques.e2e`).

#### M68 · Esquema del programa ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un panel nuevo del dock con las funciones (anidadas, sangradas) y el código principal. Un
  clic lleva al texto y al bloque.
- **Dónde:** `src/app/outline.ts` (nuevo), `dock.ts`/`docklayout.ts` (panel `esquema`), `main.ts`.
- **Hecho cuando:**
  - se actualiza con cada sincronización, sin redibujar si no cambió;
  - se maneja con el teclado (patrón `tree` de ARIA);
  - lo prueban una e2e y a11y.e2e.
- **Estado:** hecha. `src/app/outline.ts`: `outlineOf` (puro, `test/outline.test.ts`) arma las funciones
  del modelo, también las que están dentro de un if o un for, y el «Código principal» (la primera
  sentencia que corre). `Outline` lo dibuja con el patrón `tree` (flechas, Inicio, Fin, Enter, foco
  itinerante) y compara una clave antes de tocar el DOM. Se actualiza en `report`, al final de cada
  sincronización. Un clic pone el cursor del texto en la cabecera, y la selección cruzada lleva al
  bloque. Una función que no entra en el modelo (con `*args`, decoradores…) es opaca y no aparece.
  Pruebas en `bloques.e2e`, `a11y.e2e` y `paneles.e2e`.

#### M69 · Colapsar todo salvo la función actual ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en Ver, «Enfocar la función actual» colapsa en el lienzo todas las pilas salvo la que
  contiene el cursor del texto, y «Expandir todo» lo deshace.
- **Dónde:** `main.ts`.
- **Hecho cuando:** con tres funciones y el cursor en la segunda, solo esa queda expandida (e2e).
- **Estado:** hecha. `focusCurrentFunction` y `expandAll` en `canvas.ts`: colapsan o abren los bloques
  compuestos de arriba del todo; con el plegado sincronizado (M56) el texto se pliega igual.
  Prueba en `bloques.e2e`.

#### M70 · Centrar el lienzo en el bloque seleccionado ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cuando el cursor del texto selecciona un bloque que está fuera de la vista, el lienzo se
  desplaza para mostrarlo (sin zoom y sin animación si `prefers-reduced-motion`).
- **Dónde:** `main.ts` (`showSelected`).
- **Hecho cuando:**
  - un bloque visible no mueve el lienzo;
  - mientras se arrastra un bloque, no se desplaza;
  - lo prueba una e2e.
- **Estado:** hecha. Al final de `showSelected`, `ws.scrollBoundsIntoView` con el rectángulo de la cabecera:
  no hace nada si ya se ve, no cambia el zoom ni anima, y no corre mientras se arrastra ni con el
  panel oculto. Prueba en `bloques.e2e`. La e2e encontró una carrera (un cambio del lienzo que
  llegaba después de reemplazar el texto lo rompía), corregida en `syncBlocksToText`.

### Calidad de vida: ejecución y consola

#### M71 · Enviar la selección a la terminal ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Shift+Enter en el editor manda la selección (o la sentencia del cursor) a la terminal `>>>`,
  como si se escribiera ahí.
- **Dónde:** `main.ts`, `src/app/run.ts` (`submitRepl`).
- **Hecho cuando:**
  - una sentencia compuesta se manda entera, con la línea en blanco que la cierra;
  - durante una sesión de depuración el atajo está deshabilitado y lo dice;
  - lo prueba una e2e.
- **Estado:** hecha

#### M72 · Historial de la terminal persistente y Ctrl+R ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** ↑/↓ ya recorren las líneas anteriores de la sesión. Este historial pasa a guardarse por
  proyecto (con tope) y Ctrl+R busca hacia atrás, como en una terminal.
- **Dónde:** `run.ts`, `src/app/storage.ts` o `localStorage`.
- **Hecho cuando:**
  - el historial sobrevive a una recarga;
  - «Borrar todos mis datos» (M50) también lo borra;
  - lo prueba una e2e.
- **Estado:** hecha

#### M73 · Separador entre ejecuciones ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cada ejecución empieza con una línea tenue («Ejecución 3 · 14:02») y una preferencia permite
  limpiar la consola al ejecutar.
- **Dónde:** `run.ts`, `style.css`.
- **Hecho cuando:**
  - el separador no entra en lo que se copia como salida (M74) ni en Probar casos;
  - los lectores de pantalla lo anuncian como separador;
  - lo prueba una e2e.
- **Estado:** hecha

#### M74 · Copiar o descargar la salida ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** botones en la terminal para copiar la salida de la última ejecución y descargar toda la
  consola como `.txt`.
- **Dónde:** `run.ts`, `main.ts`.
- **Hecho cuando:** lo copiado es exactamente el `stdout` y `stderr` de la ejecución, sin los
  mensajes de la interfaz (e2e con el portapapeles).
- **Estado:** hecha

#### M75 · Errores clicables ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en el traceback y en el mensaje amigable, «línea 12» es un enlace que lleva a la línea y
  selecciona su bloque.
- **Dónde:** `run.ts` (la consola se arma con nodos, nunca con HTML), `main.ts` (`showSelected`).
- **Hecho cuando:**
  - funciona con Enter desde el teclado;
  - si el texto cambió después de la ejecución, la línea se traslada con `toCurrent`;
  - un traceback de un archivo que no es `<alumno>` no genera enlace;
  - lo prueba una e2e.
- **Estado:** hecha

#### M76 · Entradas guardadas y «repetir la última» ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 6 · **Depende de:** —
- **Qué:** lo que el alumno escribió en los `input()` de una ejecución se puede volver a usar: «Repetir
  con la misma entrada», y una lista de entradas con nombre por archivo para la entrada precargada.
- **Dónde:** `run.ts`, `main.ts`, `project.ts` (`FileEntry`).
- **Hecho cuando:**
  - repetir da la misma salida sin escribir nada;
  - las entradas guardadas viajan en el zip del proyecto sin romper su formato;
  - lo prueba una e2e.
- **Estado:** hecha.
  - **Repetir con la misma entrada** (botón de la terminal, Ctrl+Shift+F5, Ejecutar):
    - si en la última ejecución se escribió la entrada, responde cada `input()` con eso y lo
      muestra igual que si se escribiera: la salida es la misma;
    - si fue precargada, precarga la misma.
  - **Entradas con nombre** por archivo para la entrada precargada:
    - están en `FileEntry.entradas`, un campo opcional (el esquema anterior sigue valiendo);
    - la UI está en `entradasui.ts`;
    - viajan en el zip como `<programa>.entradas.json`, al lado de `.pruebas.yaml`.
  - El plan decía `main.ts`: quedó en `run.ts`, `project.ts` y `entradasui.ts`.
  - Unitarias en `test/project.test.ts`; e2e en `debugui.e2e`, que lee el zip con `zipfile`.

#### M77 · «Esperando entrada» bien visible ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** mientras el programa espera un `input()`, la pestaña de la terminal y la barra de estado lo
  marcan, y el foco va al campo de entrada si estaba en el editor. Hoy un programa que espera parece
  colgado.
- **Dónde:** `run.ts`, `dock.ts` (marca en la pestaña), `style.css`.
- **Hecho cuando:**
  - la marca aparece en los modos A, B y J, y desaparece al responder;
  - sin animación si `prefers-reduced-motion`;
  - lo prueba una e2e por modo.
- **Estado:** hecha

#### M78 · Watchdog con «seguir esperando» ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cuando se cumple el límite de tiempo, en lugar de cortar, la consola pregunta «¿Sigue
  esperando?» durante unos segundos; si nadie responde, corta como hoy.
- **Dónde:** `src/runtime/host.ts`, `run.ts`.
- **Hecho cuando:**
  - «Seguir» duplica el límite para esa ejecución;
  - en Probar casos no pregunta (sigue el tope de 5 s);
  - lo prueba una e2e con un bucle largo.
- **Estado:** hecha.
  - Al cumplirse el límite en RUN, `Runtime` emite `watchdog_ask` y espera `watchdogGraceMs`
    (8 s) antes de cortar. El programa sigue corriendo mientras tanto.
  - La consola muestra la pregunta con su cuenta regresiva y dos botones, «Seguir esperando» y
    «Cortar ahora».
  - `keepWaiting()` duplica el límite de esa ejecución. La siguiente ejecución vuelve al límite
    elegido.
  - En Probar casos no pregunta.
  - Hay e2e en `runtime.e2e` (doble pregunta, fin durante la pregunta, Probar casos) y en
    `debugui.e2e` (la consola).

#### M79 · Consola para salidas largas ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 6 · **Depende de:** —
- **Qué:** el desplazamiento automático se pausa si el alumno sube, con un botón «Ir al final»; la
  consola se virtualiza para no ralentizar la página con decenas de miles de líneas.
- **Dónde:** `run.ts` (hoy fuerza `scrollTop` al final en cada lote), `style.css`.
- **Hecho cuando:**
  - imprimir 100.000 líneas no traba la página (medido en el benchmark de §6.1);
  - subir durante la salida no salta al final;
  - lo prueba una e2e.
- **Estado:** hecha.
  - La salida del Worker se escribe una vez por cuadro.
  - La consola son bloques de 500 líneas: los cerrados llevan `content-visibility: auto`, que es la virtualización.
  - Subir pausa el seguimiento, con «Ir al final» en la barra de la terminal.
  - 100.000 líneas: antes 11,3 s, ahora 0,6 s. El cuadro más largo es de 33–55 ms con CPU ×4. Es una fila nueva en `tools/bench.mjs`.
  - Hay una e2e en `debugui.e2e`.

#### M80 · Tiempo de ejecución ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** al terminar, la barra de estado dice «Terminó en 0,8 s», sin contar el tiempo esperando
  entrada ni las pausas.
- **Dónde:** `run.ts`, `host.ts` (los mensajes `sleep` ya marcan las esperas).
- **Hecho cuando:** con un `time.sleep(1)` y un `input()`, el tiempo informado no los incluye (e2e).
- **Estado:** hecha

### Calidad de vida: depurador

#### M81 · Variables que cambiaron ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en el inspector, las variables nuevas o que cambiaron de valor en el último paso se
  resaltan (y dicen el valor anterior en su tooltip).
- **Dónde:** `src/app/debugui.ts` (el inspector compara con la pausa anterior), `style.css`.
- **Hecho cuando:**
  - un cambio por aliasing (una lista modificada desde otra variable) también se marca;
  - la marca no depende solo del color (a11y.e2e);
  - lo prueba una e2e.
- **Estado:** hecha.
  - `src/app/varsdiff.ts` (puro, `test/varsdiff.test.ts`) compara con la pausa anterior. Los frames
    se identifican por su altura desde el módulo, y los valores se comparan con las referencias
    resueltas, así que un cambio por aliasing marca las dos variables.
  - Una variable nueva lleva la etiqueta «nueva» y una que cambió lleva «cambió», con el valor
    anterior en el tooltip.
  - La primera pausa y un frame recién llamado no marcan nada.
  - Pruebas: la e2e está en `debugui.e2e`, y el contraste en los dos temas en `a11y.e2e`.
  - La vista de memoria todavía no marca los cambios.

#### M82 · F9 en las dos vistas ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** F9 pone o quita el breakpoint de la línea del cursor en el texto, o del bloque seleccionado
  en el lienzo. Se suma a la lista de atajos.
- **Dónde:** `main.ts`, `debugui.ts` (`setBreakpoint`).
- **Hecho cuando:** el breakpoint puesto desde una vista se ve en la otra y detiene la ejecución (e2e).
- **Estado:** hecha.
  - `toggleBreakpointHere` en `canvas.ts`. Con el foco en el lienzo actúa sobre el bloque
    seleccionado; si es una expresión, sobre su sentencia. Con el foco en el texto, sobre la línea
    del cursor.
  - Se llama desde el atajo global de `ejecucion.ts` y desde Ejecutar › Poner o quitar breakpoint;
    el menú usa la línea del cursor.
  - Está en la lista de atajos. La e2e está en `debugui.e2e`.

#### M83 · Valor al pasar el mouse por el texto ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en una pausa, pasar el mouse por un nombre del editor muestra su valor en el frame actual,
  con el formato del inspector. Complementa a M26, que los muestra sobre los bloques.
- **Dónde:** `debugui.ts` (`hoverTooltip` de CodeMirror), `scope.ts` (qué frame corresponde).
- **Hecho cuando:**
  - un nombre de otra función que no está en la pila no muestra nada;
  - sale de los datos de la pausa, sin pedirle nada nuevo al Worker;
  - lo prueba una e2e.
- **Estado:** hecha.
  - `hoverTooltip` en `editor.ts` (`pauseValues`). El frame sale de `frameOf` (`names.ts`, puro,
    `test/names.test.ts`): el ámbito que liga el nombre, ya sea el módulo o la función.
  - `Runner.valueIn` busca el frame más interno de esa función en la última pausa y usa el formato
    del inspector, con sus etiquetas `#n`. No le pide nada al Worker.
  - Un nombre de una comprensión o de una lambda no muestra nada, y tampoco uno libre.
  - La e2e está en `debugui.e2e`.

#### M84 · Pila de llamadas navegable ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** las cabeceras del inspector («En f() · línea 7») son clicables: llevan a esa línea del
  texto y marcan el bloque de la llamada.
- **Dónde:** `run.ts` (las cabeceras de frame), `main.ts`.
- **Hecho cuando:**
  - en una recursión de tres niveles, cada cabecera lleva a su llamada;
  - con el texto editado durante la sesión, la línea se traslada (`toCurrent`);
  - lo prueba una e2e.
- **Estado:** hecha.
  - Las cabeceras de los frames en el inspector son botones (`.frame-link`). `goToFrameLine` lleva
    el cursor a la línea del frame, trasladada a las ediciones con `toCurrent`, y selecciona su
    bloque con `showSelected` (M70), que también lo pone a la vista.
  - En los frames de afuera, esa línea es la de la llamada.
  - La e2e, en `debugui.e2e`, usa una recursión de tres niveles y edita en la pausa.
  - La vista de memoria no tiene las cabeceras clicables.

#### M85 · Ir a la línea actual ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en una pausa, un botón (y un atajo) vuelve a mostrar la línea y el bloque donde está
  detenido el programa, si el alumno se desplazó.
- **Dónde:** `debugui.ts`, `main.ts`.
- **Hecho cuando:** después de desplazar las dos vistas, el botón muestra la línea pausada en ambas
  (e2e).
- **Estado:** hecha.
  - Hay un botón `#btn-here` junto a los de paso a paso, se activa solo en pausa. También está en
    Ejecutar › Ir a la línea actual, con Alt+F5.
  - Lo hace `Runner.showCurrent`, que repite `showPosition` con la última pausa.
  - En el camino se corrigió `showPosition`: usaba `centerOnBlock`, que mide el bloque con los que le
    siguen en su pila, y en una pila larga dejaba la sentencia pausada fuera de la vista. Ahora
    desplaza hasta el contorno propio del bloque (`scrollBoundsIntoView`, como M70).
  - La e2e está en `debugui.e2e`.

### Calidad de vida: archivos y proyectos

#### M86 · Duplicar un proyecto ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** en el diálogo de proyectos, «Duplicar» copia el proyecto con sus archivos, layouts y pruebas
  propias (Archivo › Duplicar archivo ya existe para un archivo).
- **Dónde:** `src/app/project.ts` (puro), `storage.ts`, `main.ts`.
- **Hecho cuando:**
  - la copia tiene claves nuevas y no comparte nada con el original;
  - un proyecto de guía duplicado no se marca como la guía (no cuenta para la entrega);
  - lo prueban una unitaria y una e2e.
- **Estado:** hecha.
  - `duplicateWorkspace` en `src/app/project.ts` genera un `id` y claves nuevas por archivo, copia `pruebas` y `entradas` y omite `guia`, `banco`, `entrega` y `ejercicio`.
  - En `files.ts`, el diálogo de Proyectos suma el botón «Duplicar» (`duplicateWorkspaceAction`), que copia textos, metadatos y layouts en IndexedDB y abre la copia.
  - Lo prueban `test/project.test.ts` (M86) y `test/e2e/files.e2e.test.ts` (M86).

#### M87 · Arrastrar un `.py` o un `.zip` a la ventana ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** soltar archivos sobre la página los agrega al proyecto, como Ctrl+O. Un `.zip` de proyecto
  se abre como proyecto nuevo.
- **Dónde:** `main.ts`, `src/app/zip.ts` (lectura), `project.ts`.
- **Hecho cuando:**
  - un `.py` de afuera se marca como externo, igual que al abrirlo con el menú (§5);
  - el zip que genera hijitus vuelve a abrirse igual;
  - lo prueba una e2e.
- **Estado:** hecha.
  - `readZip` en `src/app/zip.ts` (sin dependencias, `DecompressionStream('deflate-raw')` + stored + CRC32).
  - En `files.ts`, `dragover`/`dragleave`/`drop` sobre la ventana agregan `.py` como externos (§5) y abren un `.zip` (con sus `.py`, `.pruebas.yaml` y `.entradas.json`) como proyecto nuevo.
  - Lo prueban `test/project.test.ts` (round-trip `makeZip`/`readZip`) y `test/e2e/files.e2e.test.ts` (M87).

#### M88 · Plantillas de archivo nuevo ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Nuevo archivo pregunta el punto de partida: vacío, con `main()`, con `lienzo` o con `turtle`.
- **Dónde:** `main.ts` (`newFile`), `src/app/templates.ts` (nuevo).
- **Hecho cuando:** cada plantilla corre sin errores y se convierte en bloques sin opacos (unitaria
  con el corpus de plantillas).
- **Estado:** hecha.
  - `src/app/templates.ts` define las cuatro plantillas (`vacio`, `main`, `lienzo` con la bandera argentina y `turtle`).
  - `newFile` en `files.ts` agrega el selector `#ask-template` (con «Vacío» por omisión) al diálogo de Nuevo archivo.
  - Lo prueba `test/templates.test.ts` (M88): sin opacos, round-trip y ejecución en CPython.

#### M89 · Buscar en todo el proyecto ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Ctrl+Shift+F busca un texto en todos los archivos del proyecto y lista los resultados por
  archivo; un clic abre el archivo en esa línea.
- **Dónde:** `main.ts` (los textos están en `fileStates` o en `storage`), un panel o diálogo.
- **Hecho cuando:** encuentra en archivos con pestaña cerrada y no bloquea la página con diez
  archivos de mil líneas (e2e).
- **Estado:** hecha.
  - `src/app/buscar.ts` abre el diálogo `#search-dialog` con `Ctrl+Shift+F` (o Editar › Buscar en el proyecto…), busca sin distinguir mayúsculas en todos los archivos del proyecto (incluso con pestaña cerrada) cediendo el hilo entre archivos y cancelando búsquedas viejas al seguir escribiendo.
  - Un clic en un resultado reabre el archivo y lleva el cursor a esa línea y columna.
  - Lo prueba `test/e2e/files.e2e.test.ts` (M89, con 10 archivos de 1001 líneas y pestaña cerrada).

#### M90 · Papelera ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un archivo o proyecto eliminado va a una papelera durante 30 días, desde donde se
  restaura. Hoy eliminar no tiene vuelta atrás.
- **Dónde:** `project.ts`, `storage.ts` (marca de borrado, sin cambiar de versión de IndexedDB si se
  puede; si no, con migración), `main.ts`.
- **Hecho cuando:**
  - restaurar devuelve el texto, el historial y el layout;
  - pasados 30 días se borra solo;
  - «Borrar todos mis datos» (M50) vacía la papelera;
  - lo prueban unitarias y una e2e.
- **Estado:** hecha.
  - `src/app/papelera.ts` guarda la lista en `localStorage` (`hijitus-papelera`, sin cambiar la versión de IndexedDB) mientras texto, historial y layout permanecen bajo su clave original en IndexedDB; `storage.removeWorkspaceRecord` quita solo el registro del proyecto.
  - Archivo › Papelera… (y desde Proyectos) permite restaurar, borrar ya o vaciar; `purgeExpiredTrash()` al arrancar elimina definitivamente los elementos con >= 30 días; «Borrar todos mis datos» (M50) limpia `localStorage` e IndexedDB.
  - Lo prueban `test/papelera.test.ts` y `test/e2e/files.e2e.test.ts` (M90).

#### M91 · Indicador de guardado en la pestaña ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cada pestaña muestra ● mientras tiene cambios sin guardar en el navegador. Hoy solo lo
  dice la barra de estado, y para el archivo activo.
- **Dónde:** `main.ts` (`renderTabs`, `saveNow`), `style.css`.
- **Hecho cuando:**
  - el ● aparece al escribir y se va con el guardado;
  - tiene texto accesible («sin guardar»), no solo el símbolo;
  - lo prueba una e2e.
- **Estado:** hecha.
  - `isDirty` en `files.ts` y `refreshDirtyTabs` en `tabs.ts` marcan la pestaña con `.dirty` (`●` en `::before` en `style.css` para no alterar `textContent`) y `aria-label="archivo.py, sin guardar"` al escribir, y lo quitan al completarse `saveNow()`.
  - Lo prueba `test/e2e/files.e2e.test.ts` (M91).

### Calidad de vida: ejercicios y pruebas

#### M92 · Diferencias con caracteres invisibles ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cuando un caso falla, la salida esperada y la obtenida se muestran una al lado de la otra,
  con el primer carácter distinto marcado y los espacios y saltos de línea visibles (`·`, `↵`). Es el
  clásico «pero sale igual».
- **Dónde:** `src/app/casosui.ts`, `src/app/casos.ts` (la comparación ya existe), `style.css`.
- **Hecho cuando:**
  - un espacio de más al final de una línea se ve marcado;
  - los casos de verificación (con `huella`) siguen sin mostrar la salida;
  - lo prueban una unitaria del cálculo de diferencias y una e2e.
- **Estado:** hecha.
  - En un caso distinto, las dos salidas muestran los espacios, las tabulaciones y los fines de línea (`·`, `→`, `↵`, atenuados), con una leyenda. La marca va desde la primera diferencia, y el primer carácter distinto se marca más fuerte.
  - `diffSalida` ahora mira el modo de comparación y da una posición por lado: en `lineas` no cuentan los espacios del final (si no, marcaría uno que no es la causa) y en `numeros` busca la primera palabra distinta. `visibles` arma los tramos; los dos son puros (`test/casos.test.ts`).
  - Los casos de verificación siguen sin mostrar la salida.
  - e2e en `pruebas.e2e` (un espacio de más con `comparar: exacto`); se ajustaron `banco.e2e` y la de M37.

#### M93 · Atajo de Probar casos y resumen en la barra ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Ctrl+Shift+Enter corre Probar casos, y al terminar la barra de estado dice «4/5 casos»
  (clic: pestaña Pruebas).
- **Dónde:** `main.ts`, `casosui.ts`.
- **Hecho cuando:** el atajo figura en el menú y en la lista de atajos, y el resumen coincide con la
  pestaña Pruebas (e2e).
- **Estado:** hecha.
  - Ctrl+Shift+Enter corre Probar casos si el archivo tiene pruebas (del ejercicio o propias); figura en Ejecutar y en Ayuda › Atajos de teclado.
  - El resumen va en un botón propio del pie (`#casos-resumen`), no en `#status`: la sincronización reescribe el estado a cada rato y lo taparía. Muestra los resultados de esta sesión para el archivo activo, igual que la pestaña, y avisa si el programa cambió desde la prueba. Un clic abre la pestaña Pruebas.
  - e2e en `pruebas.e2e`.

#### M94 · Copiar el ejemplo de la consigna a la entrada ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un bloque de código de la consigna marcado como entrada (por ejemplo, ` ```entrada `) tiene
  un botón «Usar como entrada precargada».
- **Dónde:** `src/app/markdown.ts` (sin `innerHTML`), `main.ts`, `run.ts`; el formato se acuerda
  primero con deckard (es interfaz pública: AGENTS.md).
- **Hecho cuando:** el botón activa la entrada precargada con ese texto, y una consigna sin ese
  bloque no cambia (e2e).
- **Estado:** hecha, con el formato propuesto del lado de hijitus.
  - Un bloque ` ```entrada ` de la consigna se ve como «Entrada del ejemplo», con el botón «Usar como entrada precargada» (`renderMarkdown` con `onEntrada`, sin `innerHTML`). El botón activa la entrada precargada con ese texto, la muestra en la terminal y lo avisa (`Runner.usePreload`).
  - El formato está en `docs/banco-ejercicios.md` §4.3 como propuesto: falta que deckard lo adopte en los ejercicios. Es un agregado, y otro visor lo muestra como un bloque de código común.
  - Una consigna sin ese bloque no cambia. Lo prueban `markdown.test` y `share.e2e` (precargar y ejecutar).

#### M95 · Recordar el cursor y el desplazamiento por archivo ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** al volver a un archivo (o recargar la página), el cursor, la selección y el desplazamiento
  del texto quedan donde estaban.
- **Dónde:** `main.ts` (`fileStates` ya conserva el estado en la sesión), `storage.ts` o
  `localStorage` para después de recargar.
- **Hecho cuando:** después de recargar, el cursor está en la misma línea y columna (e2e).
- **Estado:** hecha.
  - En la sesión, el cursor y la selección ya iban en el `EditorState` de cada archivo. Ahora el desplazamiento también se conserva (`view.scrollSnapshot()` al dejar el archivo).
  - Para después de recargar, `cursores.ts` (puro, `test/cursores.test.ts`) guarda en `localStorage` (`hijitus-cursores`) la selección y la primera línea visible de los últimos 100 archivos, ajustadas si el texto cambió. Se escribe medio segundo después de mover el cursor o desplazarse, al cambiar de archivo y al irse de la página.
  - Figura en Ayuda › Tus datos en este navegador. La e2e en `files.e2e` cambia de archivo y recarga.

### Calidad de vida: general

#### M96 · Paleta de comandos ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Ctrl+Shift+P abre una lista filtrable con todas las acciones de los menús, con su atajo.
- **Dónde:** `src/app/commands.ts` (nuevo), `menubar.ts` (se arma desde los mismos `Menu`), `main.ts`.
- **Hecho cuando:**
  - toda acción de los menús está, y una deshabilitada se ve deshabilitada;
  - se maneja solo con el teclado (patrón `combobox` de ARIA, a11y.e2e);
  - lo prueba una e2e.
- **Estado:** hecha.
  - `src/app/commands.ts` arma la lista desde los mismos `Menu` que la barra (`menuModel` de `menus.ts`). `filterCommands` es pura (`test/commands.test.ts`): busca sin tildes en el menú, el nombre y el atajo, y pone primero lo que empieza con la búsqueda.
  - Se abre con Ver › Paleta de comandos, Ctrl+Shift+P o F1. F1 se agregó porque Firefox no deja tomar Ctrl+Shift+P (es la ventana privada).
  - Es un diálogo modal con el patrón `combobox`. Una acción deshabilitada se ve deshabilitada y Enter solo avisa que no está disponible.
  - Pruebas: `ide.e2e` (todas las acciones de los menús, teclado y ratón) y `a11y.e2e` (axe y los atributos del combobox, en ambos temas).

#### M97 · Atajos generados desde los menús ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** Ayuda › Atajos de teclado (hoy la lista `SHORTCUTS`, escrita a mano) se genera de los menús
  y de los atajos del editor y la terminal, y se abre con Ctrl+?.
- **Dónde:** `main.ts`, `menubar.ts`.
- **Hecho cuando:** una prueba verifica que todo atajo declarado en los menús aparece en la ayuda, y
  que la ayuda no lista atajos que no existen.
- **Estado:** hecha.
  - La ayuda se arma con `shortcutHelp` (`shortcuts.ts`, puro) desde los menús: un grupo por menú con los ítems que tienen atajo, descritos con su `ayuda` o su nombre. Después van los atajos sin menú, que dependen del foco (`KEYBOARD_ONLY`: texto, bloques, pestañas, terminal). La lista escrita a mano ya no existe.
  - Se abre con Ctrl+?. En un teclado en inglés eso es Ctrl+Shift+/, que en el texto convierte en borrador: ahí gana el borrador.
  - `test/shortcuts.test.ts` verifica que cada atajo de un ítem aparece y que no hay otros, y que las teclas sin menú tienen quién las atienda. `ide.e2e` compara la ayuda con lo que muestran los menús.

#### M98 · Tamaño de letra único y modo proyector ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 6 · **Depende de:** —
- **Qué:** Ctrl+= y Ctrl+- agrandan y achican juntos el editor, los bloques (zoom de Blockly), la
  terminal y el inspector. Ver › Modo proyector suma alto contraste y deja solo editor, bloques y
  terminal.
- **Dónde:** `main.ts`, `style.css` (variables de tamaño), `dock.ts` (disposición del modo).
- **Hecho cuando:**
  - el tamaño se recuerda y el zoom del navegador sigue funcionando aparte;
  - el modo proyector pasa axe-core y vuelve a la disposición anterior al salir;
  - lo prueban pantallas.e2e y a11y.e2e;
  - el tamaño es una preferencia más del diálogo de M99 (`prefs.ts`), y se exporta con las demás.
- **Estado:** hecha.
  - La preferencia `tamanoLetra` (`prefs.ts`) va en el diálogo de M99 y se exporta con las demás. Escala, con `--escala`, el texto, la terminal, la entrada, las variables, las expresiones vigiladas y el valor sobre el texto. Los bloques se escalan con `ws.scale`, conservando el zoom que puso el alumno.
  - Ctrl+= (o Ctrl++), Ctrl+- y Ctrl+0 recorren los escalones de 70 % a 250 %. Ver tiene los mismos ítems. El zoom del navegador queda aparte, con Ctrl+rueda o su menú.
  - Ver › Modo proyector (`vista.ts`) suma alto contraste en ambos temas y deja código y bloques arriba y la terminal abajo. Los demás paneles se ocultan con `dock.setOnly`. Al salir vuelve la disposición de antes, también si se recargó la página en el medio.
  - Pruebas: `pantallas.e2e` (escala, recarga, diálogo, proyector y vuelta) y `a11y.e2e` (axe WCAG A/AA en ambos temas con letra grande).
  - axe encontró que el área del código no tenía nombre accesible: ahora tiene `aria-label`.

#### M99 · Preferencias en un diálogo ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** M98
- **Qué:** un diálogo reúne lo que hoy está repartido (tema, entrada precargada, límite de tiempo,
  tamaño) y lo nuevo (sangría preferida para archivos nuevos, limpiar la consola al ejecutar), con
  exportar e importar.
- **Dónde:** `src/app/prefs.ts` (nuevo, puro: lectura con valores por defecto), `main.ts`.
- **Hecho cuando:**
  - las claves viejas de `localStorage` se migran sin perder valores;
  - un archivo de preferencias inválido se rechaza sin tocar nada;
  - lo prueban unitarias y una e2e.
- **Estado:** hecha, sin el tamaño, que no existe hasta M98 (queda en su ficha).
  - `prefs.ts` (puro, `test/prefs.test.ts`), `prefstore.ts` y `prefsui.ts`. El diálogo está en
    Ver › Preferencias… y se abre con Ctrl+,. La e2e es `test/e2e/prefs.e2e.test.ts`.
  - El límite de tiempo aparece en el diálogo pero no se exporta: SPEC §5 lo hace por sesión
    (`sessionStorage`).
  - La sangría preferida rige en los archivos sin bloques sangrados.
  - En el camino aparecieron dos bugs, que se corrigieron en commits `fix` aparte:
    - CodeMirror sangraba con dos espacios aunque el archivo usara cuatro.
    - `ask()` (`dialogs.ts`) tomaba el aviso de cierre atrasado de un diálogo anterior como el del
      nuevo. Así, cerrar con Escape y volver a abrir dejaba el segundo diálogo sin efecto. La e2e lo
      reproduce cerrando y abriendo en la misma tarea.

#### M100 · Historial de mensajes de estado ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un clic en la barra de estado muestra los últimos 20 avisos con su hora. Hoy un aviso se
  reemplaza antes de poder leerlo.
- **Dónde:** `main.ts` (`status`).
- **Hecho cuando:** los avisos de error quedan en la lista aunque el siguiente los tape, y la lista
  se lee con lector de pantalla (región `log`) (e2e).
- **Estado:** hecha.
  - Todo `status()` queda en `statusLog` (`statuslog.ts`, puro, `test/statuslog.test.ts`), con su hora y su nivel. Un aviso repetido suma «(n veces)».
  - De lo que la sincronización informa a cada tecla solo quedan las advertencias y los errores, y el último reemplaza al anterior.
  - Como mucho 20: al pasarse, se va el aviso más viejo que no es un error.
  - Un clic en la barra de estado, o en «Avisos», abre la lista (`statusui.ts`). Es una región `log` que se actualiza sin rehacer lo anterior.
  - e2e: `ide.e2e` (un error que tapa la sincronización sigue en la lista; teclado y clic afuera) y `a11y.e2e` (axe en ambos temas).

### Apunte integrado y perfiles de vista

Origen: propuesta «el apunte dentro de hijitus» (diciembre de 2026), con las decisiones fijadas:
apéndices de profundización/referencia incluidos y rúbrica/IA excluidos (Q1), vista en el dock con
botón «Modo lectura» a ventana completa sin Fullscreen API (Q2), diagramas `mermaid` prerenderizados
a SVG en el exportador (Q3) y soluciones con desbloqueo progresivo tras un intento `◐` (Q4).

#### M101 · Contrato del Apunte v1 y confianza por dirección fija ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 7 · **Depende de:** —
- **Qué:** definir el contrato versionado `apunte-v1` (`indice.json`, `paginas/<slug>.json`,
  `figuras/*.svg`), fijar la dirección del apunte en build (`HIJITUS_APUNTE`), sumar la fila en la
  tabla de amenazas de `SPEC.md` §5, exportar desde `apunte-ingreso` con prerenderización de
  `mermaid`, validar contrato y ejemplos en CI, y enlazar cada capítulo del sitio estático a
  `#apunte=<slug>`.
- **Dónde:** `SPEC.md` (§5, §5.1), `vite.config.ts`, `src/app/env.d.ts`, `src/app/share.ts`,
  `src/app/apunte_types.ts`; en `apunte-ingreso`: `herramientas/esquema_apunte.json`,
  `herramientas/exportar_hijitus.py`, `plugins/hijitus-link-myst.mjs`, `.github/workflows/deploy.yml`.
- **Hecho cuando:**
  - `SPEC.md` documenta el contrato `1.0` y el riesgo de confianza por origen/ruta fija;
  - ningún parámetro de URL puede cambiar la base del apunte (`#apunte=` solo elige slug y ancla);
  - `apunte-ingreso` exporta los 7 capítulos y apéndices `A`–`G`, prerenderiza los `mermaid`, valida
    el contrato y verifica con CPython todos los bloques ejecutables en CI.
- **Estado:** hecha (`c3466fe`, `1ecbab8`; en `apunte-ingreso`: `4126292`, `c7a8d3f`, `7b627b3`,
  `bdc33c2`). Exportadas 14 páginas, 141 términos de glosario, 404 entradas de búsqueda y 532/532
  ejemplos ejecutables verificados con CPython.
- **Desvíos respecto a la propuesta:**
  - La validación de esquema en `exportar_hijitus.py` implementa el validador del contrato en Python
    sin dependencia externa (`jsonschema`), manteniendo `esquema_apunte.json` como especificación.
  - En el sitio estático de `apunte-ingreso`, el enlace «Estudiar esta sección en Hijitus» se inyecta
    una vez al inicio de cada capítulo/apéndice, no en cada subsección individual.
  - Los nombres de archivo del proyecto «Apunte» no usan subcarpetas (`cap3/contador.py`) porque
    `project.ts` (`NAME_RE`) no admite `/`; se usan nombres planos estables con prefijo de capítulo
    (`lazos_contador-01.py`) y clave estable `slug/id`.

#### M102 · Panel «Apunte»: renderizador v1, navegación, búsqueda, glosario y modo lectura ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 7 · **Depende de:** M101
- **Qué:** agregar el panel `apunte` al dock con un renderizador DOM puro del contrato `apunte-v1`
  (separado de `markdown.ts`, nunca `innerHTML`, figuras SVG como `<img>`), navegación por capítulos
  y secciones, búsqueda, glosario en `{term}`, tamaño de letra configurable, persistencia de posición
  de lectura, tarjetas claras para figuras en tema oscuro y botón «Modo lectura» (Q2).
- **Dónde:** `src/app/apunte_render.ts`, `src/app/apunte_ui.ts`, `src/app/main.ts`, `index.html`,
  `src/app/style.css`.
- **Hecho cuando:**
  - el panel renderiza el subconjunto del contrato sin `innerHTML` y pasa axe-core contraste AA en
    tema claro y oscuro;
  - `#apunte=<slug>&seccion=<ancla>` abre el panel en la sección indicada;
  - «Modo lectura» expande el panel a toda la ventana sin Fullscreen API y sale con Escape.
- **Estado:** hecha (`0525b32`, `3f81408`). Verificado con `test/apunte.test.ts` y
  `test/e2e/apunte.e2e.test.ts` (axe-core AA en ambos temas).
- **Desvíos respecto a la propuesta:**
  - Las definiciones del glosario en `{term}` se muestran con el tooltip nativo `title` al pasar el
    mouse (y navegan a la definición al hacer clic); todavía no hay un popover flotante propio
    activable también por foco de teclado.
  - El índice de búsqueda se construye por sección en `exportar_hijitus.py` (`indice.busqueda`) en
    lugar de consumir `myst.search.json`.

#### M103 · Acciones sobre bloques de código del Apunte y proyecto «Apunte» ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 7 · **Depende de:** M102
- **Qué:** ofrecer en cada bloque ejecutable del apunte las cinco acciones: **Ejecutar** (efímero,
  sin tocar los archivos del estudiante), **Paso a paso** (pausado en la primera línea), **Al editor**
  (copia con nombre estable al proyecto «Apunte» sin aislamiento), **Ver en bloques** (diálogo de
  solo lectura con `src/sync` e `IncrementalRenderer`) y **Memoria** (ejecuta con la vista de memoria
  abierta). Los fragmentos no muestran acciones.
- **Dónde:** `src/app/run.ts` (`startEphemeral`), `src/app/ejecucion.ts` (`runApunteSnippet`),
  `src/app/project.ts` (`apunteWorkspace`), `src/app/apunte_blocks.ts`, `src/app/apunte_render.ts`,
  `src/app/apunte_ui.ts`.
- **Hecho cuando:**
  - las cinco acciones funcionan sin marcar el código del apunte como externo;
  - Ejecutar no modifica el documento activo del estudiante;
  - Ver en bloques usa el mismo parser/renderer que hijitus en modo solo lectura.
- **Estado:** hecha (`1ecbab8`, `0525b32`, `3f81408`).
- **Desvíos respecto a la propuesta:**
  - En **Paso a paso** efímero (`startEphemeral`), el depurador pausa y permite avanzar con F10 y ver
    Variables/Terminal sin tocar el editor, pero no resalta la línea actual en un visor de código
    efímero (para ver la línea resaltada en el editor hay que usar **Al editor**).
  - En **Memoria**, se ejecuta en modo `'run'` con la vista de memoria abierta; no pausa
    automáticamente en una línea intermedia salvo que se use **Paso a paso**.

#### M104 · Ejercicios del Apunte con soluciones progresivas y enlaces al banco ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 7 · **Depende de:** M103
- **Qué:** en cada `exercise`, botón **Resolver** (crea/reabre el archivo estable en el proyecto
  «Apunte» con el enunciado en Consigna) e insignia `○`/`◐`; en cada `solution`, desbloqueo
  progresivo al tener código guardado distinto al inicial (`◐`, Q4) con **Ejecutar solución** y
  **Comparar con mi solución** (`diffLines`); enlaces al banco `enunciados-python` abiertos directo
  con `openExercise`/`openGuide`.
- **Dónde:** `src/app/apunte_render.ts`, `src/app/apunte_ui.ts`, `src/app/guias.ts` (`openBankRef`),
  `src/app/files.ts`.
- **Hecho cuando:**
  - un ejercicio arranca en `○` con la solución bloqueada y pasa a `◐` desbloqueando la solución al
    escribir código;
  - «Comparar con mi solución» muestra el diff contra el código guardado;
  - los enlaces al banco abren el ejercicio o guía sin pasar por la ficha HTML.
- **Estado:** hecha (`0525b32`, `3f81408`).
- **Desvíos respecto a la propuesta:**
  - **Ejecutar solución** y **Comparar con mi solución** solo se muestran si la solución incluye un
    bloque de código Python (`codigoPrincipal`); los ejercicios conceptuales/de papel muestran solo
    el desplegable tras `◐`.
  - El paso `○ → ◐` se refleja cuando corre el autoguardado (`hijitus:saved`, debounce de 2 s), no
    en cada pulsación de tecla.

#### M105 · Rendimiento, modo sin conexión y verificación multi-navegador del Apunte

- **Prioridad / esfuerzo:** media · S · **Ola:** 7 · **Depende de:** M102
- **Qué:** diferir la carga de Pyodide cuando se abre en modo apunte (`#apunte=`) para mostrar el
  texto de inmediato, cachear `hijitus-apunte/` en el Service Worker para estudiar sin conexión,
  medir el arranque con `tools/bench.mjs`, verificar las pruebas e2e en Chrome, Firefox y WebKit, y
  unificar «lazo» en lugar de «bucle» en la interfaz de hijitus.
- **Dónde:** `src/app/ejecucion.ts`, `public/hijitus-sw.js`, `test/e2e/apunte.e2e.test.ts`,
  `tools/bench.mjs`, textos de la UI.
- **Hecho cuando:**
  - en modo apunte el texto se muestra antes de terminar de bajar Pyodide y la mejora queda medida en
    `docs/rendimiento.md` con `tools/bench.mjs`;
  - el apunte se lee sin conexión una vez visitado (probado en e2e);
  - `test/e2e/apunte.e2e.test.ts` pasa en Chromium, Firefox y WebKit;
  - la terminología de la UI usa «lazo» de forma consistente.
- **Estado:** en curso (`1ecbab8`, `0b6cf6c`, `3f81408`).
  - Ya hecho: carga diferida de Pyodide en `#apunte=` (`ejecucion.ts`, 1,5 s o a la primera
    ejecución), caché network-first con respaldo offline en `public/hijitus-sw.js` y
    `test/e2e/apunte.e2e.test.ts` (6/6 OK en Chromium con axe-core AA).
  - Pendiente: medición con `tools/bench.mjs`, corrida de `apunte.e2e.test.ts` en Firefox y WebKit,
    prueba e2e explícita de lectura offline vía Service Worker y auditoría «bucle» → «lazo» en la UI.

#### M106 · Perfiles de disposición de ventanas en el menú «Ver» ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 7 · **Depende de:** M102
- **Qué:** ofrecer cinco perfiles predefinidos de layout en el menú «Ver» y con `Alt+1`–`Alt+5`
  (Inicial, Estudiar con el apunte, Practicar ejercicios, Depurar paso a paso, Solo código y
  terminal) para ayudar al principiante y alternar rápido entre modos de operación sin arrastrar
  pestañas.
- **Dónde:** `src/app/layoutprofiles.ts`, `src/app/dock.ts` (`setLayout`), `src/app/menus.ts`,
  `src/app/main.ts`, `src/app/shortcuts.ts`, `test/layoutprofiles.test.ts`,
  `test/e2e/perfiles.e2e.test.ts`.
- **Hecho cuando:**
  - todos los perfiles contienen exactamente los 11 paneles sin duplicados y el menú «Ver» marca el
    perfil activo (o ninguno si el usuario personalizó los paneles);
  - cambiar de perfil desde el menú o con `Alt+1`–`Alt+5` persiste tras recargar (unitarias + e2e).
- **Estado:** hecha (`1611a4b`).

### Calidad de vida: interfaz general (segunda tanda)

Origen: revisión de la interfaz después de la barra de actividad, los paneles que se cierran y el
diálogo de configuración (diciembre de 2026), con capturas a 1300, 820 y 390 px. Son fricciones de
toda la página, no de una vista. Lo que ya está resuelto por otra ficha se cita.

#### M107 · Barra de estado con lugares fijos ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** hoy la barra de estado es un solo texto que cambia a cada tecla. Por ejemplo, «Sincronizado ·
  11 sentencias · 96.6 ms (redibujo: 11 nuevos, 0 actualizados, 0 reutilizados)», que a un alumno no le
  dice nada y a 390 px ocupa dos renglones. Pasa a tener lugares fijos:
  - **a la izquierda,** el aviso (el último de M100), corto;
  - **a la derecha,** cada uno con su clic:
    - «Lín 12, Col 5», que abre Ir a la línea;
    - la sangría («4 espacios»), que abre Configuración en Editor;
    - el estado de la sincronización con un ícono y un texto corto: ✓ sincronizado, ⟳ sincronizando,
      ⚠ con borradores u opacos (que lleva a la primera), ✖ error de sintaxis (que lleva a la línea);
    - el modo (A, B, C o J), con un `title` que explica qué significa;
    - la versión, que abre Acerca de.
  - **Los tiempos y el detalle del redibujo** quedan para `?perf=1` o para la herramienta de
    rendimiento (`docs/rendimiento.md`), no para la barra.
- **Dónde:** `index.html` (`footer`), `ctx.ts` (`status`), `main.ts` (los `SyncHooks` y `report`),
  `statusui.ts`, `style.css`.
- **Hecho cuando:**
  - a 320 px la barra entra en un renglón (los lugares menos importantes se ocultan antes, con
    `container`);
  - cada lugar es un botón con nombre accesible, y la posición del cursor se actualiza sin anunciarse
    (fuera de la región `status`);
  - el benchmark de §6.1 no empeora;
  - lo prueban `pantallas.e2e` y `a11y.e2e`.
- **Estado:** hecha.
  - `src/app/statusbar.ts`: a la izquierda queda el aviso (`#status`), y a la derecha, `.sb-right`, cada lugar con su acción:
    - la sincronización (`#sb-sync`): «✓ Bloques», o «◌ 1 borrador · 2 opacos», que lleva al primero, o «✖ Error en la línea N», que lleva a ella, o «⏸ Bloques en pausa», que sincroniza;
    - «Lín, Col» (`#sb-pos`): la columna cuenta caracteres, no unidades UTF-16, y abre Ir a la línea;
    - la sangría del archivo (`#sb-indent`): abre Configuración;
    - el modo (`#run-mode`), con un `title` que lo explica, y la versión (`#version`), que abre Acerca de.
  - Nuevo: Editar › Ir a la línea… (Ctrl+G). Acepta línea o línea:columna. En el editor gana sobre el «buscar siguiente» del `searchKeymap` de `basicSetup`.
  - El aviso de la sincronización es «Sincronizado · N sentencias». Los milisegundos y el redibujo van solo con `?perf=1`, que es lo que lee `tools/bench.mjs`.
  - El controlador avisa el error de sintaxis con un gancho nuevo, `syntaxError(line)`.
  - El pie es un contenedor (`pie`): debajo de 56rem se va la versión, debajo de 46rem el modo y la sangría, y debajo de 34rem la sincronización queda solo con el ícono (el texto sigue para el lector de pantalla).
  - Desvío: no hay «⟳ sincronizando», porque parpadearía a cada tecla.
  - Lo prueban `ide.e2e` (M107) y `pantallas.e2e` (el pie en una fila, de 1024 a 320 px).

#### M108 · El título de la pestaña del navegador dice qué pasa ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** hoy el título es siempre «hijitus — Python ↔ bloques». Pasa a ser «programa.py — Mi proyecto
  · hijitus», con un prefijo según el estado:
  - ▶ ejecutando;
  - ⏸ en pausa;
  - ⌨ esperando entrada;
  - ● sin guardar.

  Con la pestaña en segundo plano, un programa que espera un `input()` lo muestra también en el ícono
  de la pestaña (un punto), porque el alumno suele irse a leer la consigna a otra ventana y no se
  entera.
- **Dónde:** un módulo chico (`titulo.ts`) que escucha al `Runner` y al guardado; el ícono se dibuja
  en un `canvas` y se pone como `data:` en el `link rel=icon`.
- **Hecho cuando:**
  - el título cambia con el archivo, el proyecto y cada estado, y vuelve solo;
  - el ícono vuelve al original al terminar o al volver a la pestaña;
  - lo prueba una e2e.
- **Estado:** hecha.
  - `src/app/titulo.ts` actualiza `document.title` con el archivo activo, el proyecto y el prefijo del estado (`⌨`, `⏸`, `▶` o `●` si hay guardado pendiente).
  - Con `document.hidden` y `runState === 'input'`, dibuja un punto en un `canvas` y lo pone en `link[rel="icon"]`; vuelve al original al terminar o al volver la pestaña (`visibilitychange`).
  - Lo prueba `ide.e2e` (M108).

#### M109 · Maximizar un panel ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 6 · **Depende de:** —
- **Qué:** doble clic en la pestaña de un panel, o el botón ⤢ de la cabecera del grupo (junto a la ×),
  lo muestra en todo el lugar de los paneles. Lo mismo vuelve atrás, y Escape también. Sirve para leer
  la consigna, mirar el lienzo grande o depurar con los bloques solos, sin arrastrar divisores ni
  cambiar de perfil.
  - **La disposición guardada no cambia:** maximizar es un estado de la vista, que se pierde al
    recargar.
  - **Ejecutar con la terminal tapada** no saca al panel de su maximizado. La terminal avisa con su
    insignia (M115).
  - **Generaliza el «Modo lectura» del apunte,** que pasa a ser maximizar el panel Apunte.
- **Dónde:** `dock.ts` (un `maximized: PanelId | null` que `update` respeta), `style.css`,
  `apunte_ui.ts`. El atajo hay que elegirlo entre los libres; Ctrl+Alt+M lo está.
- **Hecho cuando:**
  - maximizar y volver deja los tamaños exactos de antes;
  - el foco queda en el panel;
  - `localStorage` no cambia;
  - lo prueba `paneles.e2e`.
- **Estado:** hecha.
  - En `dock.ts`: `maximize(id)`, `restore()`, `toggleMaximize(id)` y `maximized()`. Es un estado de la vista, que no se guarda. `applyMax` marca con `.max-path` el grupo y las divisiones que lo contienen, y pone `.dock-max` en el contenedor; el CSS oculta lo demás y le da todo el lugar al camino marcado. Por eso la disposición, los tamaños y `localStorage` no cambian.
  - Se maximiza con doble clic en la pestaña, con el botón ⤢ de la cabecera del grupo (`aria-pressed`, «Maximizar X» o «Restaurar X»), con Ver › Maximizar el panel o con Ctrl+Alt+M (el panel con el foco, o el código). Se vuelve con lo mismo, y con Escape en una pestaña.
  - `isShown` cuenta como tapado a un panel fuera del grupo maximizado. En la barra de actividad, elegir uno de esos pasa el maximizado a él.
  - `show` (por ejemplo, Ejecutar con la terminal) no saca del maximizado. Un maximizado que deja de verse se suelta, y `setLayout` también lo suelta.
  - Desvío: el «Modo lectura» del apunte no pasó a ser maximizar. Cubre toda la ventana, incluidas las barras, como se decidió en M102 (Q2), y maximizar actúa solo dentro del lugar de los paneles. Quedan como dos cosas distintas.
  - Escape vuelve solo desde las pestañas: en el editor, en los bloques o en la terminal, Escape ya tiene otros usos.
  - Lo prueba `paneles.e2e` (M109).

#### M110 · Pestañas que no entran en su grupo ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** con siete paneles en un grupo, a 820 px las últimas pestañas quedan cortadas («Esquema H…»)
  y solo se llega a ellas desplazando la barra. Pasa esto:
  - si no entran, la cabecera muestra «⌄», con la lista de las ocultas;
  - al activar una pestaña, la barra se desplaza hasta mostrarla.
- **Dónde:** `dock.ts` (un `ResizeObserver` por cabecera), `style.css`.
- **Hecho cuando:**
  - a 820 px se llega a todos los paneles con el mouse y con el teclado;
  - el menú sigue el patrón `menu` de ARIA;
  - lo prueban `paneles.e2e` y `a11y.e2e`.
- **Estado:** hecha.
  - En `dock.ts`, cada cabecera tiene un botón `⌄` (`.dock-more-btn`) controlado por un `ResizeObserver` y el evento `scroll` de `.dock-tabs`. Al activarlo abre un menú `role="menu"` (`.dock-more-menu`) con las pestañas cortadas u ocultas, navegable con flechas, Inicio, Fin, Enter y Escape.
  - Al activar una pestaña, `scrollTabIntoView` ajusta `scrollLeft` de la barra hasta mostrarla completa.
  - Lo prueban `paneles.e2e` (M110) y `a11y.e2e` (M110, axe-core en ambos temas).

#### M111 · Pantallas angostas: un panel por vez ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 6 · **Depende de:** M109
- **Qué:** a 390 px hoy entran cuatro paneles de 150 px, donde ninguno se puede usar. Por debajo de
  unos 40rem:
  - el dock muestra un solo panel, maximizado con el mecanismo de M109;
  - la barra de actividad pasa abajo, como la barra de navegación de una aplicación del teléfono, y
    elige cuál;
  - Ejecutar muestra la terminal, y al terminar sigue ahí;
  - la barra de herramientas deja solo Ejecutar, Depurar y los pasos, y el resto queda en los menús.

  La disposición de pantalla ancha no se toca: al volver a ensanchar, todo está donde estaba.
- **Dónde:** `dock.ts`, `actividad.ts`, `style.css` (`@media` o `container`), `vista.ts`.
- **Hecho cuando:**
  - de 320 a 600 px se puede escribir, ejecutar, responder un `input()` y depurar con las dos vistas;
  - rotar el teléfono no pierde nada;
  - lo prueban `pantallas.e2e` y `tactil.e2e`.
- **Estado:** hecha.
  - Por debajo de 40rem (`matchMedia` en `actividad.ts`), el body lleva `compacto` y el dock pasa a `setCompact(true)`. Siempre hay un panel maximizado, con el mecanismo de M109: al entrar, el código. `show` pasa a ese panel, así que Ejecutar muestra la terminal (y queda ahí al terminar), un dibujo muestra el lienzo y un `input()` muestra la terminal. `restore` no hace nada y el ⤢ no se ve.
  - La barra de actividad va abajo y horizontal (las flechas izquierda y derecha también la recorren). Sus botones pasan al panel y nunca cierran el que se ve.
  - En una pausa se vuelve a la última vista del código que se usó, texto o bloques (`mostrarCodigoEnPausa`, desde `onRunState`), porque es donde está la línea detenida.
  - La barra de herramientas deja solo Ejecutar, Depurar y los pasos; el resto está en los menús.
  - El explorador va encima de los paneles. Empieza cerrado, abrirlo o cerrarlo no cambia la preferencia de pantalla ancha (`setExplorerCompact`), y elegir un archivo lo cierra.
  - Al ensanchar (o rotar el teléfono), todo vuelve a la disposición de siempre, que nunca se tocó, y el explorador vuelve a como estaba.
  - Lo prueba `pantallas.e2e` (M111): a 390 px se escribe, se ejecuta, se responde un `input()` y se depura desde los bloques, y al volver a 1400 px la disposición guardada es la misma. `tactil.e2e` sigue pasando. Falta probarlo en un teléfono real.

#### M112 · Barra de la terminal en una fila ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** los cinco botones de la terminal ocupan dos filas a 650 px y cuatro a 390, y le quitan lugar
  a la salida.
  - Quedan a la vista Entrada precargada y Limpiar.
  - Repetir con la misma entrada, Copiar salida y Descargar .txt pasan a un menú «⋯».
  - Repetir sigue con Ctrl+Shift+F5 y en el menú Ejecutar.

  Los botones conservan la apariencia que se unificó en esta misma serie.
- **Dónde:** `index.html` (`#console`), `ejecucion.ts`, `style.css`.
- **Hecho cuando:**
  - la barra entra en una fila desde 320 px;
  - cada acción sigue alcanzable con el teclado;
  - lo prueban `debugui.e2e` (M76, M74) y `a11y.e2e`.
- **Estado:** hecha.
  - En `#console .panel-bar` quedan a la vista «Entrada precargada», «Limpiar» y el botón «⋯» (`#console-more-btn`), con `flex-wrap: nowrap`, así entra en una fila desde 320 px.
  - «Repetir con la misma entrada», «Copiar salida» y «Descargar .txt» pasan al menú ARIA `#console-more-menu` (`role="menu"`), manejado en `ejecucion.ts` con flechas, Inicio, Fin y Escape; Repetir sigue en Ctrl+Shift+F5 y Ejecutar.
  - Lo prueban `debugui.e2e` (apariencia + una fila a 320 px + M76), `ide.e2e` (M74) y `a11y.e2e` (M112).

#### M113 · Atajos para el explorador y los paneles ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** la barra de actividad no tiene atajos. Se proponen los de VS Code, que muchos docentes ya
  usan:
  - Ctrl+B muestra u oculta el explorador;
  - Ctrl+J muestra u oculta la terminal, con la lógica del botón de la barra (abrir, traer al frente
    o cerrar);
  - Ctrl+Shift+E pasa el foco a los archivos del explorador.

  Firefox usa Ctrl+B (marcadores) y Chrome Ctrl+J (descargas). Hay que verificar en los tres
  navegadores que `preventDefault` los toma; si alguno no se puede, se elige otro y se anota acá.
- **Dónde:** `menus.ts` (Ver › Explorador, Ver › Terminal), `actividad.ts`, `shortcuts.ts`.
- **Hecho cuando:**
  - los atajos figuran en el menú Ver, en Ayuda › Atajos de teclado (M97) y en el `title` de cada
    botón de la barra;
  - lo prueban `paneles.e2e` en Chrome y Firefox.
- **Estado:** hecha.
  - `Ctrl+B` (Ver › Archivos del proyecto), `Ctrl+Shift+E` (Ver › Ir al explorador, `focusExplorer` en `tabs.ts`) y `Ctrl+J` (Ver › Terminal, `togglePanel` en `actividad.ts`).
  - Figuran en el menú Ver, en Ayuda › Atajos de teclado (salen de `menuModel`) y en los `title` de `#explorer-toggle` y `#ab-terminal`.
  - Verificado en Chrome y Firefox con `paneles.e2e` (M113).

#### M114 · F6 recorre las regiones de la página ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** hoy, para ir con el teclado del editor a la barra de actividad o a otro panel hay que
  atravesar todo con Tab.
  - F6 pasa el foco a la región siguiente: menús, barra de herramientas, barra de actividad,
    explorador, cada grupo de paneles (a su pestaña activa) y barra de estado.
  - Shift+F6 va a la anterior.
  - Cada región recuerda dónde estaba el foco.

  Es el patrón de VS Code y de los navegadores.
- **Dónde:** un módulo `regiones.ts`, `index.html` (`role="region"` y nombres donde falten).
- **Hecho cuando:**
  - F6 recorre las regiones visibles y saltea las ocultas;
  - no choca con F6 dentro de Blockly ni de CodeMirror;
  - lo prueba `a11y.e2e`.
- **Estado:** hecha.
  - `src/app/regiones.ts` atiende `F6` y `Shift+F6` en captura para no chocar con CodeMirror ni Blockly (salvo con un diálogo abierto), recorre las regiones visibles (`#menubar`, `.toolbar`, `#activity-bar`, `#explorer`, cada `.dock-group` visible y `footer`) y recuerda el último foco de cada una (`WeakMap`).
  - Se agregó `aria-label="Barra de estado"` a `footer` y el atajo en `shortcuts.ts`.
  - Lo prueba `a11y.e2e` (M114).

#### M115 · Insignias en la barra de actividad ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** un panel cerrado o tapado no avisa lo que pasa adentro. La barra de actividad muestra, sobre
  el ícono:
  - **Terminal:** un punto si llegó salida nueva desde la última vez que se vio, y ⌨ si espera
    entrada (la marca de M77 en la pestaña no se ve si el panel está cerrado);
  - **Pruebas:** «3/5», o ✖ si hubo un error, con el resultado de la última corrida (M93);
  - **Consigna:** un punto si cambió al actualizarla.

  Cada insignia va también en el nombre accesible del botón («Terminal, espera entrada»).
- **Dónde:** `actividad.ts` (`setInsignia(id, texto, etiqueta)`), `ejecucion.ts`, `probar.ts`,
  `consignaui.ts`.
- **Hecho cuando:**
  - la insignia aparece y se va con el estado;
  - se lee con lector de pantalla;
  - lo prueba `paneles.e2e`.
- **Estado:** hecha.
  - `setInsignia(id, texto, etiqueta)` en `actividad.ts` agrega `.ab-badge` (o `.ab-badge-dot` para el punto) sobre el ícono y actualiza el texto `.ab-lbl` (`.sr-only`) y el `title` del botón.
  - Conectado en `ejecucion.ts` (`⌨` cuando espera entrada, punto cuando llega salida con la terminal oculta/tapada y se limpia al verla), `probar.ts` (`N/M` o `✖`) y `consignaui.ts` (punto si cambia al actualizarla oculta y se limpia al verla).
  - Lo prueba `paneles.e2e` (M115).

#### M116 · Explorador más útil ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:**
  - el borde del explorador se arrastra (con el teclado también, como un divisor del dock), y el ancho
    se guarda;
  - cada archivo tiene un menú contextual (clic derecho, Shift+F10 o la tecla de menú) con Renombrar,
    Duplicar, Descargar y Eliminar;
  - el explorador muestra las marcas de ejercicio de la guía (○ ◐ ✔ ✉) y el archivo que está
    corriendo, como ya hacen las pestañas.
- **Dónde:** `tabs.ts` (`renderExplorer`), `files.ts`, `style.css`.
- **Hecho cuando:**
  - las acciones del menú son las mismas que las de Archivo (mismo código);
  - el ancho sobrevive a recargar;
  - lo prueban `files.e2e` y `a11y.e2e`.
- **Estado:** hecha.
  - Divisor `#explorer-splitter` (`role="separator"`, mouse y teclado con flechas/Inicio/Fin), guardado en `hijitus-explorer-width`.
  - Menú contextual ARIA (`.efile-menu`) por clic derecho, Shift+F10 o tecla de menú con Renombrar, Duplicar (`duplicateActive(clave)`), Descargar (`downloadFile(clave)`) y Eliminar (`deleteFile(clave)`), compartiendo las mismas funciones que Archivo.
  - `renderExplorer` muestra las marcas de ejercicio (`○ ◐ ✔ ✉`, alimentadas desde `refreshGuide`) y el indicador `.running` en el archivo en ejecución.
  - Lo prueban `files.e2e` (M116) y `a11y.e2e` (M116).

#### M117 · Abrir rápido un archivo (Ctrl+P) ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** M96
- **Qué:** la paleta de comandos (M96) en modo archivos: una lista filtrable con los archivos del
  proyecto y, debajo, los proyectos recientes. Enter abre el archivo, o el proyecto con su último
  archivo. Escribir `>` pasa a los comandos, como en VS Code. Ctrl+P reemplaza a imprimir, que en
  hijitus no tiene uso.
- **Dónde:** `commands.ts` (una segunda fuente de ítems), `menus.ts`, `files.ts`.
- **Hecho cuando:**
  - filtra con la misma normalización que los comandos (sin tildes ni mayúsculas);
  - no deja cambiar de archivo durante una ejecución (`canSwitch`);
  - lo prueba `ide.e2e`.
- **Estado:** hecha.
  - `openQuickOpen` en `commands.ts` reutiliza el diálogo `combobox` de la paleta con `quickOpenItems()` de `files.ts` (archivos del proyecto actual y proyectos recientes de IndexedDB) y pasa a comandos al escribir `>`.
  - Conectado en `menus.ts` (Ver › Abrir rápido…, `Ctrl+P`). Durante una ejecución los demás archivos y proyectos quedan deshabilitados y `activate`/`openWorkspace` siguen pasando por `canSwitch`.
  - Lo prueba `ide.e2e` (M117).

#### M118 · Novedades de la versión ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cuando la versión cambia desde la última visita (`hijitus-version` en `localStorage`),
  aparece una vez un aviso discreto: «hijitus se actualizó a 0.3.0 · Qué cambió». El enlace abre un
  diálogo con las secciones del CHANGELOG desde la versión anterior, embebidas al construir. No aparece
  la primera vez que se entra, ni con un cambio que es solo de build (`+ee795c1`).
- **Dónde:** `vite.config.ts` (inyectar las secciones del CHANGELOG), `dialogs.ts`, `main.ts`.
- **Hecho cuando:**
  - aparece una sola vez por versión y se cierra con Escape;
  - el texto es el del CHANGELOG, con las mismas reglas de Markdown que la consigna (`markdown.ts`,
    sin `innerHTML`);
  - lo prueba una e2e.
- **Estado:** hecha.
  - `vite.config.ts` embebe las secciones publicadas de `CHANGELOG.md` en `__HIJITUS_CHANGELOG__`.
  - `src/app/novedades.ts` compara `hijitus-version` en `localStorage` ignorando el metadato `+build`, muestra una sola vez `#whats-new` (cerrable con Escape) y «Qué cambió» abre un diálogo con `renderMarkdown` (`markdown.ts`, sin `innerHTML`).
  - Lo prueba `ide.e2e` (M118).

#### M119 · Errores inesperados de la interfaz ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** hoy un error de la interfaz (no del programa del alumno) solo queda en la consola del
  navegador, y la página puede quedar a medias sin que nadie lo sepa. Pasa esto:
  - `error` y `unhandledrejection` del hilo principal van a la barra de estado como error, y quedan en
    Avisos (M100);
  - el aviso tiene «Copiar detalles»: versión, navegador, modo y pila, sin el código del alumno, para
    pegarlo en un reporte;
  - el mismo error repetido no inunda la barra (lo agrupa `statusLog`).
- **Dónde:** `main.ts` (los oyentes, lo primero que se registra), `statusui.ts`.
- **Hecho cuando:**
  - un error forzado desde el gancho de pruebas aparece en la barra y en Avisos, y los detalles no
    incluyen el texto del editor;
  - lo prueba una e2e.
- **Estado:** hecha.
  - `main.ts` registra al principio oyentes globales para `error` y `unhandledrejection`, que envían un aviso de error con `detalles` (versión, navegador, modo, tipo, mensaje y pila, sin el código del alumno) a `status()` y `statusLog` (que agrupa repetidos).
  - Tanto la barra como cada entrada en Avisos (`statusui.ts`) muestran el botón «Copiar detalles».
  - Lo prueba `ide.e2e` (M119) mediante `__hijitus.triggerUiError`.

#### M120 · Todos los botones dicen su atajo ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** M97
- **Qué:** los `title` de la barra de herramientas están escritos a mano, así que un atajo que cambie
  en el menú no se actualiza en el botón. Pasa esto:
  - el atajo del `title` sale del mismo modelo de menús que la lista de atajos (M97);
  - cada botón con atajo lleva `aria-keyshortcuts`;
  - el formato es uno solo: «Ejecutar (F5)».
  
  De paso, Depurar, la acción más usada después de Ejecutar, no tiene atajo. Se propone uno: Ctrl+F5
  está libre en hijitus, pero el navegador lo usa para recargar sin caché, así que hay que verificar
  que `preventDefault` lo toma. Si no, se elige otro.
- **Dónde:** `menus.ts` (`viaButton` ya une botón e ítem), `shortcuts.ts`, `index.html`.
- **Hecho cuando:**
  - una prueba recorre los botones con ítem de menú y verifica que el `title` y `aria-keyshortcuts`
    coinciden con el atajo del menú;
  - lo prueba `ide.e2e`.
- **Estado:** hecha.
  - `viaButton` y los ítems de `menuModel` vinculan cada botón en `MenuItem.button`; `syncButtonShortcuts` aplica `title` con formato «Acción (Atajo)» y `aria-keyshortcuts` (`ariaKeyShortcut` en `shortcuts.ts`) desde `menuModel`.
  - Depurar paso a paso lleva el atajo `Ctrl+F5` (atendido en captura en `ejecucion.ts`, verificado con `preventDefault` en Chrome y Firefox).
  - Lo prueba `ide.e2e` (M120).

#### M121 · Deshacer los cambios de la disposición ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 6 · **Depende de:** —
- **Qué:** cerrar un panel, cambiar de perfil (M106), Restablecer los paneles o mover un panel a otro
  grupo deja un aviso «Deshacer» por unos segundos, que devuelve la disposición anterior exacta. Hoy
  un perfil elegido sin querer pierde la disposición propia sin vuelta atrás.
- **Dónde:** `dock.ts` (`setLayout` guarda la anterior), `statusui.ts` o un aviso flotante.
- **Hecho cuando:**
  - Deshacer devuelve la disposición y los paneles cerrados;
  - el aviso no roba el foco y se alcanza con el teclado;
  - lo prueba `paneles.e2e`.
- **Estado:** hecha.
  - En `dock.ts`, `close`, `setLayout` (perfiles y `reset`), arrastrar y mover con teclado guardan un snapshot (`root`, `closed`, `max`) y muestran el aviso flotante `#dock-undo` (`role="status"`, sin robar el foco, alcanzable con teclado) con «Deshacer» durante 8 s.
  - `undoLayout()` restaura la disposición y los paneles cerrados exactos.
  - Lo prueba `paneles.e2e` (M121).

#### M122 · Paneles vacíos que dicen qué hacer ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 6 · **Depende de:** —
- **Qué:** varios paneles se ven vacíos sin explicar por qué, y cada uno pasa a mostrar un texto corto
  con una acción:
  - **Variables antes de depurar** (hoy solo se ve el campo de vigilar): «Las variables aparecen al
    depurar», con el botón Depurar;
  - **Lienzo** sin un programa que dibuje: «Este panel muestra lo que dibuja `import lienzo` o
    `import turtle`», con «Insertar un ejemplo»;
  - **Consigna** sin consigna: «Abrir una guía» y «Abrir una consigna»;
  - **Pruebas** sin ejercicio: qué son y «Escribir pruebas propias»;
  - **Esquema** de un archivo vacío.
- **Dónde:** cada panel (`debugui.ts`, `lienzo`, `consignaui.ts`, `casosui.ts`, `outline.ts`), con un
  componente común en `style.css`.
- **Hecho cuando:**
  - cada estado vacío tiene texto y acción;
  - desaparece en cuanto hay contenido;
  - pasa axe en los dos temas;
  - lo prueban `a11y.e2e` y una e2e por panel.
- **Estado:** hecha.
  - Componente común `.panel-empty` / `.panel-empty-actions` en `style.css`.
  - Variables (`#vars-empty`, botón «Depurar», sincronizado con `MutationObserver` sobre `#vars-body`), Lienzo (`#lienzo-empty`, botón «Insertar un ejemplo», se oculta al dibujar en `run.ts`), Consigna (`consignaui.ts`, «Abrir una guía» y «Abrir una consigna»), Pruebas (`probar.ts`, explicación y «Escribir pruebas propias`) y Esquema (`outline.ts` + `main.ts`, explicación y «Ir al código»).
  - Lo prueban `paneles.e2e` (M122, los 5 paneles) y `a11y.e2e` (M122, axe-core en ambos temas).

### Expansión categorizada (M123–M222)

Cien mejoras adicionales organizadas en diez categorías temáticas (diez por área), todas pensadas
sobre la arquitectura real de hijitus y sin superponerse con M01–M122.

#### Categoría 1 · Sincronización, parser y bloques (M123–M132)

#### M123 · Bloques para `with … as …:` (gestores de contexto)

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** representar `with expr as nombre:` y `with expr:` como bloque propio (incluyendo múltiples
  ítems separados por coma), sacando la lectura de archivos del bloque opaco.
- **Dónde:** `src/sync/model.ts`, `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`,
  `src/blocks/convert.ts`.
- **Hecho cuando:** pasa round-trip en corpus y pruebas de propiedades, el informe `docs/opacos.md`
  baja la cuenta de `with_statement`, y una e2e edita el nombre del `as` desde bloques.
- **Estado:** pendiente

#### M124 · Bloques para comprensiones de diccionario y conjunto

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** sumar bloques para `{k: v for …}` y `{x for …}` (con filtro `if` opcional), en línea con
  el bloque de comprensión de listas de M04.
- **Dónde:** `src/sync/model.ts`, `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`.
- **Hecho cuando:** pasan round-trip y propiedades en Node, aparecen en la paleta y una e2e arma y
  edita ambos bloques.
- **Estado:** pendiente

#### M125 · Bloques para `match` / `case` básico

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** bloque `match expr:` con ramas `case patrón:` (literales, comodín `_`, `|` y guarda `if`),
  dejando patrones avanzados en opaco con motivo explícito.
- **Dónde:** `src/sync/model.ts`, `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`.
- **Hecho cuando:** pasa corpus y propiedades en Python 3.14 y una e2e agrega y reordena ramas `case`
  desde bloques.
- **Estado:** pendiente

#### M126 · Bloques para `yield` y generadores simples

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** bloques para `yield expr` y `yield from expr`, respetando la sintaxis Python y las reglas
  de borrador y paréntesis.
- **Dónde:** `src/sync/model.ts`, `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`.
- **Hecho cuando:** pasa round-trip, propiedades y ejecución en Pyodide, con un caso en el corpus.
- **Estado:** pendiente

#### M127 · Bloques para anotaciones de tipo en funciones y variables

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** preservar y editar anotaciones de tipo (`def f(x: int) -> str:` y `n: int = 0`) en bloques
  sin caer en opaco, ocultándolas en la paleta básica pero mostrándolas cuando están en el código.
- **Dónde:** `src/sync/model.ts`, `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`.
- **Hecho cuando:** un programa anotado hace round-trip sin opacos y se puede editar el tipo desde el
  bloque (unitarias + e2e).
- **Estado:** pendiente

#### M128 · Bloques para desempaquetado con asterisco (`*resto`)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** soportar asignaciones y lazos con estrella (`a, *medio, b = xs`, `for a, *bs in filas:`)
  sin degradar a opaco.
- **Dónde:** `src/sync/toBlocks.ts`, `src/sync/generate.ts`, `src/blocks/defs.ts`.
- **Hecho cuando:** pasa round-trip y propiedades en Node, y una e2e edita un desempaquetado con `*`.
- **Estado:** pendiente

#### M129 · Conversión de bloque opaco a bloques al editar su código

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón o acción contextual «Convertir a bloques» en un bloque opaco cuando su código ya
  pertenece al subconjunto soportado, mostrando el motivo exacto (M05) si todavía no se puede.
- **Dónde:** `src/blocks/fieldcode.ts`, `src/app/blockcmds.ts`, `src/app/sync/controller.ts`.
- **Hecho cuando:** al corregir un opaco para que sea convertible, pasa a bloques en un paso con
  deshacer íntegro (e2e).
- **Estado:** pendiente

#### M130 · Refactorizaciones desde bloques («Extraer a variable» y «Extraer a función»)

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** desde el menú contextual de una expresión o pila de sentencias, extraerla a una variable
  local o a una función `def` con los parámetros libres calculados con `scope.ts`, aplicado como una
  sola transacción de CodeMirror.
- **Dónde:** `src/sync/scope.ts`, `src/app/blockcmds.ts`, `src/app/editor.ts`.
- **Hecho cuando:** las dos extracciones preservan el resultado del programa, se deshacen en un paso
  y pasan una e2e.
- **Estado:** pendiente

#### M131 · Colapsar y expandir todos los bloques del lienzo o por función

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** acciones en el menú Ver y menú contextual del lienzo para colapsar o expandir todas las
  definiciones `def`/`class` o todas las pilas de una vez.
- **Dónde:** `src/app/canvas.ts`, `src/app/menus.ts`, `src/app/blockcmds.ts`.
- **Hecho cuando:** el texto no cambia, el estado colapsado persiste al editar otra función y lo
  prueba una e2e.
- **Estado:** pendiente

#### M132 · Búsqueda y minimapa dentro del lienzo de bloques

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** buscar bloques por tipo, variable o texto literal dentro del lienzo (resaltando coincidencias
  y saltando con Enter/Shift+Enter) y un minimapa opcional en la esquina para archivos largos.
- **Dónde:** `src/app/canvas.ts`, `src/app/style.css`, `src/app/prefs.ts`.
- **Hecho cuando:** buscar un nombre centra el bloque coincidente y navega entre resultados con teclado
  (e2e).
- **Estado:** pendiente

#### Categoría 2 · Editor de texto y escritura de Python (M133–M142)

#### M133 · Ir a la definición (`F12` / `Ctrl+clic`)

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** saltar desde cualquier uso de función, clase, parámetro o variable a su definición en el
  archivo actual o en un módulo importado del proyecto (M22), con botón «Volver» (`Alt+←`).
- **Dónde:** `src/sync/scope.ts`, `src/app/editor.ts`, `src/app/tabs.ts`.
- **Hecho cuando:** `F12` salta entre definiciones locales y de otro archivo del proyecto, y `Alt+←`
  regresa al punto original (e2e).
- **Estado:** pendiente

#### M134 · Resaltar ocurrencias del símbolo bajo el cursor por ámbito

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al posicionar el cursor sobre un identificador, subrayar solo las ocurrencias que pertenecen
  al mismo ámbito léxico (usando `scope.ts`), distinguiendo escritura de lectura.
- **Dónde:** `src/sync/scope.ts`, `src/app/editor.ts`, `src/app/style.css`.
- **Hecho cuando:** una variable local `x` dentro de `f` no resalta la `x` de `g`, probado en e2e.
- **Estado:** pendiente

#### M135 · Ayuda de firma de llamada (*parameter hints*)

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** al escribir `(` después de una función propia, un builtin (`range`, `print`, `open`, `len`)
  o funciones de `lienzo`/`turtle`, mostrar un tooltip no intrusivo con los parámetros y resaltar el
  argumento activo.
- **Dónde:** `src/app/pylang.ts`, `src/app/editor.ts`, `src/sync/scope.ts`.
- **Hecho cuando:** el tooltip aparece al abrir paréntesis, avanza de parámetro con cada coma y pasa
  axe (e2e).
- **Estado:** pendiente

#### M136 · Documentación rápida al pasar el cursor (*hover* de builtins y docstrings)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** mostrar en español una ficha breve al pasar el cursor (o con `Ctrl+K Ctrl+I`) sobre builtins,
  métodos de `str`/`list`/`dict` y funciones del proyecto que tengan docstring.
- **Dónde:** `src/app/pylang.ts`, `src/app/editor.ts`.
- **Hecho cuando:** funciona para builtins, `lienzo`/`turtle` y funciones con docstring propio, sin
  depender de Pyodide (e2e).
- **Estado:** pendiente

#### M137 · Selección inteligente expandible por nodo del AST

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** `Alt+Shift+→` expande la selección al nodo Tree-sitter padre (identificador → expresión →
  sentencia → bloque → función) y `Alt+Shift+←` la contrae.
- **Dónde:** `src/app/editor.ts`, `src/app/sync/controller.ts`.
- **Hecho cuando:** expande y contrae respetando el árbol sintáctico real y tiene prueba unitaria + e2e.
- **Estado:** pendiente

#### M138 · Plantillas (*snippets*) de Python con saltos de tabulación

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** plantillas en el autocompletado para `def`, `for`, `forr` (`for i in range(...)`), `if`,
  `try`, `class` y `main`, con campos editables navegables con `Tab`.
- **Dónde:** `src/app/pylang.ts`.
- **Hecho cuando:** insertar una plantilla y tabular entre huecos deja Python válido y sincronizado con
  los bloques (e2e).
- **Estado:** pendiente

#### M139 · Avisos estáticos suaves en línea (variables sin usar, código muerto, sombreado) ✅

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** subrayado suave (informativo, no bloquea Ejecutar) en el editor y en los bloques para
  variables asignadas y nunca leídas, código tras `return`/`break`, y sombreado de builtins (`list`,
  `str`, `sum`, `input`).
- **Dónde:** `src/sync/lint.ts`, `src/app/editor.ts`, `src/app/canvas.ts`.
- **Hecho cuando:** detecta los tres casos con pruebas unitarias en `test/` y se puede silenciar desde
  Preferencias (e2e).
- **Estado:** hecha. `softLint` en `src/sync/lint.ts` detecta variables sin usar (`unused-var`), código inalcanzable (`unreachable`) y sombreado de builtins (`shadow-builtin`). Se muestran con subrayado suave (`.cm-soft-warn`) + tooltip en `editor.ts` y contorno punteado (`.hijitus-soft-warn`) en bloques, configurables desde Configuración (`avisosEstaticos` en `prefs.ts` / `prefsui.ts`). Probado en `test/softlint.test.ts` y `test/e2e/app.e2e.test.ts`.

#### M140 · Correcciones rápidas (*quick fixes*) en errores comunes ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** M139
- **Qué:** ofrecer una acción de un clic (`Ctrl+.`) para arreglos mecánicos frecuentes: falta `:` al
  final de `if`/`for`/`while`/`def`, `=` en vez de `==` en condición, paréntesis sin cerrar y renombrar
  un builtin sombreado.
- **Dónde:** `src/app/editor.ts`, `src/sync/lint.ts`.
- **Hecho cuando:** aplicar cada corrección rápida es una transacción deshacible de CodeMirror que
  elimina el diagnóstico (e2e).
- **Estado:** hecha. `quickFixesAt` en `src/sync/lint.ts` y menú flotante accesible `Ctrl+.` (`#quickfix-menu`) más botones en el tooltip de avisos suaves en `src/app/editor.ts` (renombrar builtin usa `occurrences` en todo el ámbito). Probado en `test/softlint.test.ts` y `test/e2e/app.e2e.test.ts`.

#### M141 · Regla de ancho de línea (79/88 columnas) y ajuste de línea configurable

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** preferencia para mostrar una línea vertical guía en 79 u 88 caracteres (PEP 8 / ruff) y
  alternar ajuste de línea (*word wrap*) desde Ver y Preferencias.
- **Dónde:** `src/app/prefs.ts`, `src/app/prefsui.ts`, `src/app/editor.ts`, `src/app/style.css`.
- **Hecho cuando:** ambas preferencias persisten tras recargar y se reflejan en CodeMirror (e2e).
- **Estado:** pendiente

#### M142 · Plegado de funciones y clases en el margen del editor

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** habilitar `foldGutter` de CodeMirror basado en indentación/Tree-sitter para plegar `def`,
  `class`, `if` y `for` largos, con atajos para plegar/desplegar todo.
- **Dónde:** `src/app/editor.ts`, `src/app/menus.ts`.
- **Hecho cuando:** plegar en el texto no altera el archivo ni rompe la sincronización con bloques (e2e).
- **Estado:** pendiente

#### Categoría 3 · Ejecución, Pyodide y REPL (M143–M152)

#### M143 · Historial persistente y búsqueda inversa (`Ctrl+R`) en el REPL

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** guardar las últimas 200 entradas del REPL en `localStorage` por proyecto y permitir buscarlas
  hacia atrás con `Ctrl+R` sin perder el prompt actual.
- **Dónde:** `src/app/repl.ts`, `src/app/storage.ts`.
- **Hecho cuando:** el historial sobrevive a la recarga y `Ctrl+R` filtra y selecciona entradas previas
  (e2e).
- **Estado:** pendiente

#### M144 · Autocompletado de nombres y atributos en el REPL

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** al apretar `Tab` en el REPL, consultar al Worker (`dir()` sobre el namespace o el objeto
  antes del punto) sin ejecutar efectos secundarios y ofrecer completado en línea.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/repl.ts`.
- **Hecho cuando:** `Tab` completa variables definidas y atributos (p. ej. `s.up` → `s.upper`) con
  validación estricta del mensaje de protocolo (unitaria + e2e).
- **Estado:** pendiente

#### M145 · Ejecutar selección o función actual en el REPL (`Shift+Enter`)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** enviar el texto seleccionado (o la sentencia/función bajo el cursor) al REPL activo para
  experimentar rápido sin re-ejecutar todo el programa.
- **Dónde:** `src/app/editor.ts`, `src/app/ejecucion.ts`, `src/app/repl.ts`.
- **Hecho cuando:** `Shift+Enter` ejecuta el fragmento en el REPL, muestra el resultado y no modifica el
  archivo (e2e).
- **Estado:** pendiente

#### M146 · Métricas de corrida (tiempo total y contador de pasos/llamadas)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al terminar una ejecución, mostrar en el pie de la consola el tiempo transcurrido y, en modo
  depuración o a pedido, la cantidad de llamadas a funciones del alumno.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** cada corrida muestra su duración formateada en español y el mensaje del Worker pasa
  `validate` (unitaria + e2e).
- **Estado:** pendiente

#### M147 · Redirección de entrada estándar (`stdin`) desde un archivo del proyecto

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** permitir elegir un archivo `.txt` del proyecto como entrada estándar de la corrida (equivalente
  a `python prog.py < datos.txt`), usable en los modos A, B y C.
- **Dónde:** `src/app/ejecucion.ts`, `src/runtime/runner.ts`, `src/app/files.ts`.
- **Hecho cuando:** `input()` y `sys.stdin` leen las líneas del archivo elegido y el programa termina sin
  colgarse al llegar a EOF (e2e).
- **Estado:** pendiente

#### M148 · Argumentos de línea de comandos (`sys.argv`) configurables por corrida

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** campo opcional en el panel de ejecución para pasar argumentos estilo shell (respetando comillas)
  que llegan en `sys.argv[1:]` al código del alumno.
- **Dónde:** `src/app/ejecucion.ts`, `src/runtime/harness.py`, `src/runtime/protocol.ts`.
- **Hecho cuando:** `sys.argv` recibe el nombre del archivo y los argumentos parseados; probado con
  espacios y comillas (unitaria + e2e).
- **Estado:** pendiente

#### M149 · Variables de entorno (`os.environ`) de prueba editables por proyecto

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** tabla opcional clave/valor en el proyecto para inyectar variables en `os.environ` al correr
  el programa, aisladas del resto del entorno.
- **Dónde:** `src/app/project.ts`, `src/app/ejecucion.ts`, `src/runtime/harness.py`.
- **Hecho cuando:** las variables se guardan en el proyecto, `os.getenv` las lee en ejecución y no
  filtran entre proyectos (e2e).
- **Estado:** pendiente

#### M150 · Perfiles guardados de entrada precargada

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** guardar varios conjuntos con nombre en el área de entrada precargada («Caso vacío», «Caso
  largo», etc.) para cambiar rápido al probar programas en Modo C o con muchos `input()`.
- **Dónde:** `src/app/ejecucion.ts`, `src/app/project.ts`.
- **Hecho cuando:** se crean, renombran, seleccionan y borran perfiles por proyecto, persistiendo en
  IndexedDB (e2e).
- **Estado:** pendiente

#### M151 · Consola con soporte básico de colores ANSI y retorno de carro (`\r`)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** interpretar secuencias ANSI SGR seguras (colores básicos, negrita, reset) y `\r` para
  sobreescribir la línea actual, siempre construyendo nodos DOM seguros (`textContent`, nunca `innerHTML`).
- **Dónde:** `src/app/console.ts` (o módulo de terminal), `src/app/style.css`.
- **Hecho cuando:** `\x1b[31mhola\x1b[0m` se muestra en rojo con contraste AA, `\r` actualiza la línea,
  y secuencias HTML o desconocidas se escapan sin riesgo XSS (unitaria + e2e).
- **Estado:** pendiente

#### M152 · Reinicio limpio del intérprete y diagnóstico del Worker ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón «Reiniciar Python» que recicla el Worker activo (promoviendo el de reserva sin recargar
  la pestaña) y muestra en el panel el estado del Worker principal y del de reserva.
- **Dónde:** `src/runtime/runner.ts`, `src/app/ejecucion.ts`, `src/app/menus.ts`.
- **Hecho cuando:** reiniciar limpia variables del REPL y deja Python listo en menos de 1 s cuando el
  Worker de reserva estaba precalentado (e2e).
- **Estado:** hecha. `Runtime.restart()` y `Runtime.workerStatus()` en `src/runtime/host.ts`, `Runner.restartInterpreter()` y `refreshWorkerDiag()` en `src/app/run.ts`, indicador `#worker-diag` y botón `#console-restart` (menú `⋯` de la terminal y menú Ejecutar). Probado en `test/e2e/debugui.e2e.test.ts`.

#### Categoría 4 · Depuración y vista de memoria (M153–M162)

#### M153 · Breakpoints con contador de pasadas (*hit count*)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** además de la condición booleana, permitir configurar «pausar en la pasada N» o «cada N pasadas»
  en un breakpoint, ideal para depurar la iteración 50 de un lazo sin apretar F10 cincuenta veces.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/breakpoints.ts` / `canvas.ts`.
- **Hecho cuando:** un breakpoint con `hitCount = 5` pausa exactamente en la quinta pasada y muestra el
  contador actual (unitaria + e2e).
- **Estado:** pendiente

#### M154 · Puntos de registro (*logpoints*) que imprimen sin pausar

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** variante de breakpoint que evalúa una plantilla `{expr}` en el marco actual y la imprime en
  consola con una marca de depuración sin detener el programa ni ensuciar el `.py` con `print()`.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/editor.ts`, `src/app/canvas.ts`.
- **Hecho cuando:** el logpoint registra valores en cada pasada sin modificar el texto del programa y
  tiene ícono distinto en margen y bloque (e2e).
- **Estado:** pendiente

#### M155 · Pausar automáticamente ante excepciones

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** casilla en el panel Variables/Depurar «Pausar en excepciones no capturadas» (y opción «Todas
  las excepciones») usando los eventos `PY_UNWIND` / `RAISE` de `sys.monitoring`.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/debugui.ts`.
- **Hecho cuando:** al lanzarse un `ZeroDivisionError` o `IndexError` en modo Depurar, la ejecución pausa
  en la línea culpable con las variables visibles antes de desenrollar la pila (e2e).
- **Estado:** pendiente

#### M156 · «Ejecutar hasta el cursor» (`Ctrl+F10`)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** continuar (o iniciar depuración) con un breakpoint temporal en la línea del cursor o en el
  bloque seleccionado, que se elimina automáticamente al pausar.
- **Dónde:** `src/app/ejecucion.ts`, `src/app/editor.ts`, `src/app/blockcmds.ts`, `src/runtime/runner.ts`.
- **Hecho cuando:** funciona tanto desde el editor de texto como desde el menú contextual de un bloque y
  no deja breakpoints residuales (e2e).
- **Estado:** pendiente

#### M157 · Editar el valor de una variable simple durante una pausa

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** en una pausa del depurador, doble clic sobre el valor de un `int`, `float`, `str` o `bool` en
  Variables permite escribir un nuevo literal y aplicarlo en el marco actual (`f_locals`) antes de seguir.
- **Dónde:** `src/runtime/harness.py`, `src/runtime/protocol.ts`, `src/app/debugui.ts`.
- **Hecho cuando:** cambiar `x` de `3` a `10` en pausa afecta el resto de la corrida y rechaza
  expresiones arbitrarias no literales (unitaria + e2e).
- **Estado:** pendiente

#### M158 · Inspección paginada y búsqueda en colecciones grandes

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** cuando una lista, tupla o diccionario tiene cientos de elementos en Variables, mostrarlos en
  bloques de 50 (`[0..49]`, `[50..99]`) con filtro por clave o valor sin congelar el navegador.
- **Dónde:** `src/runtime/harness.py`, `src/app/debugui.ts`.
- **Hecho cuando:** inspeccionar una lista de 5.000 elementos mantiene el render debajo de 100 ms y
  permite filtrar por índice o subcadena (e2e).
- **Estado:** pendiente

#### M159 · Diferencia de variables respecto de la pausa anterior

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** resaltar las variables cuyo valor cambió desde el paso anterior mostrando en tooltip (o
  subtexto) `antes → ahora`, para seguir acumuladores y contadores sin esfuerzo.
- **Dónde:** `src/app/debugui.ts`, `src/app/style.css`.
- **Hecho cuando:** al avanzar un paso donde cambia `suma`, se marca el cambio con el valor anterior y
  cumple contraste AA en ambos temas (e2e).
- **Estado:** pendiente

#### M160 · Árbol de llamadas recursivas en vivo

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** vista opcional dentro del panel Memoria que dibuja el árbol de llamadas de funciones del
  alumno (`fib(4)` → `fib(3)`, `fib(2)`…), marcando llamadas activas y valores de retorno.
- **Dónde:** `src/runtime/harness.py`, `src/app/memory.ts`, `src/app/style.css`.
- **Hecho cuando:** una función recursiva pequeña genera el árbol completo con sus retornos, con tope de
  nodos configurable para evitar desbordes (e2e).
- **Estado:** pendiente

#### M161 · Exportar el diagrama de la vista de memoria como SVG o PNG

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón en el panel Memoria para descargar el grafo actual de marcos y objetos del heap en SVG
  o PNG con el tema activo, útil para informes y clases.
- **Dónde:** `src/app/memory.ts`, `src/app/style.css`.
- **Hecho cuando:** descarga un SVG válido y un PNG no vacío con todos los marcos y flechas visibles
  (e2e).
- **Estado:** pendiente

#### M162 · Paso a paso automático (*play* con velocidad regulable)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón «Avance automático» en la barra del depurador con deslizador de velocidad (de 0,2 s a
  2 s por paso) que ejecuta `stepOver` en bucle hasta pausar manualmente, llegar a un breakpoint o
  terminar.
- **Dónde:** `src/app/ejecucion.ts`, `src/app/debugui.ts`.
- **Hecho cuando:** avanza solo respetando la velocidad elegida, se detiene de inmediato al apretar Pausa
  o Detener y funciona con teclado (e2e).
- **Estado:** pendiente

#### Categoría 5 · Lienzo gráfico, Turtle y medios (M163–M172)

#### M163 · Exportar el dibujo del lienzo y de `turtle` como PNG y SVG ✅

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botones en la barra del panel Lienzo para descargar la imagen actual en PNG (desde el canvas)
  y en SVG (reconstruyendo las primitivas dibujadas en la corrida).
- **Dónde:** `src/app/lienzo.ts` (o `run.ts`), `src/runtime/turtle.py`.
- **Hecho cuando:** ambos formatos descargan el dibujo completo con el fondo correcto, probado en e2e.
- **Estado:** hecha. `src/app/lienzoexport.ts` (`drawOpsToSvg`, `compositeCanvasPng`), botones `#lienzo-export-png` y `#lienzo-export-svg` en la barra del panel Lienzo (`index.html`, `src/app/run.ts`, `src/app/ejecucion.ts`). Probado en `test/lienzoexport.test.ts` y `test/e2e/debugui.e2e.test.ts`.

#### M164 · Grabar una animación del lienzo o de `turtle` como WebM o GIF

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** botón «Grabar» en el panel Lienzo que captura cuadros del `<canvas>` con `MediaRecorder`
  (WebM) o codificador liviano de GIF para compartir animaciones del alumno.
- **Dónde:** `src/app/lienzo.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** grabar una corrida de `turtle` produce un archivo descargable no vacío y se detiene
  automáticamente al finalizar el programa (e2e).
- **Estado:** pendiente

#### M165 · Grilla de coordenadas y lectura de `(x, y)` y color bajo el cursor

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón para superponer una grilla con ejes y marcas en el panel Lienzo (sin afectar el dibujo
  del alumno) y mostrar en el pie las coordenadas `(x, y)` y el color `#rrggbb` bajo el puntero.
- **Dónde:** `src/app/lienzo.ts`, `src/app/style.css`.
- **Hecho cuando:** activar la grilla alinea con el sistema de coordenadas de `lienzo` y de `turtle`
  (origen centrado en turtle), probado en e2e.
- **Estado:** pendiente

#### M166 · Zoom y paneo en el panel Lienzo

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** controles `+`, `−`, `100 %` y «Ajustar» en el panel Lienzo, con rueda del mouse y arrastre
  para inspeccionar dibujos grandes o píxeles finos.
- **Dónde:** `src/app/lienzo.ts`, `src/app/style.css`.
- **Hecho cuando:** el zoom no distorsiona el canvas interno ni rompe el tamaño reportado al código
  Python (e2e).
- **Estado:** pendiente

#### M167 · Controles de reproducción propios para `turtle`

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** barra dedicada cuando corre `turtle` con pausa/reanudación de la animación, paso de un trazo,
  multiplicador de velocidad (0,5× a instantáneo) y botón «Ver de nuevo».
- **Dónde:** `src/app/lienzo.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** cambiar la velocidad en vivo acelera o frena los trazos sin re-ejecutar Python y
  «Ver de nuevo» reproduce la secuencia grabada (e2e).
- **Estado:** pendiente

#### M168 · Eventos de teclado y mouse en `lienzo`

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** extender el módulo `lienzo` con lectura no bloqueante de teclas presionadas y clics del mouse
  en Modo A y B, para armar simulaciones y juegos simples en clase.
- **Dónde:** `src/runtime/lienzo.py`, `src/runtime/protocol.ts`, `src/app/lienzo.ts`.
- **Hecho cuando:** un ejemplo interactivo responde a flechas y clic del mouse, con degradación limpia
  en Modo C (e2e).
- **Estado:** pendiente

#### M169 · Soporte para imágenes del proyecto en `lienzo`

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** permitir guardar `.png`/`.jpg` chicos en el proyecto y dibujarlos con `lienzo.imagen(ruta, x,
  y, ancho, alto)` sin romper el sandbox ni CSP.
- **Dónde:** `src/app/project.ts`, `src/runtime/lienzo.py`, `src/app/lienzo.ts`.
- **Hecho cuando:** una imagen subida al proyecto se dibuja en el lienzo dentro del límite de tamaño y
  persiste en el `.zip` del proyecto (e2e).
- **Estado:** pendiente

#### M170 · Galería de ejemplos curados de `lienzo` y `turtle`

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** selector en el estado vacío del Lienzo y en Ayuda con 6–8 ejemplos cortos listos para probar
  (bandera argentina, espiral, árbol fractal, sistema solar simple, reloj, mosaico).
- **Dónde:** `src/app/ejecucion.ts`, `src/app/ejemplos.ts` (nuevo).
- **Hecho cuando:** cada ejemplo carga código válido (sin opacos), corre sin errores y dibuja en el
  lienzo (unitaria + e2e).
- **Estado:** pendiente

#### M171 · Módulo didáctico `sonido` (síntesis Web Audio segura)

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** módulo `import sonido` con funciones `nota("C4", 0.3)` y `tono(440, 0.2)` sintetizadas en el
  hilo principal con Web Audio API, con botón de silencio en la barra y tope de duración/volumen.
- **Dónde:** `src/runtime/sonido.py`, `src/runtime/protocol.ts`, `src/app/sonido.ts`.
- **Hecho cuando:** las notas se reproducen tras gesto del usuario, el botón de silencio corta el audio al
  instante y los mensajes pasan `validate` (unitaria + e2e).
- **Estado:** pendiente

#### M172 · Módulo `graficos` liviano en el lienzo (sin `matplotlib`)

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** módulo `import graficos` con `barras(etiquetas, valores)`, `lineas(xs, ys)` y `dispersion(xs,
  ys)` dibujados sobre el panel Lienzo con ejes, títulos y leyenda, sin descargar decenas de MB.
- **Dónde:** `src/runtime/graficos.py`, `src/app/lienzo.ts`.
- **Hecho cuando:** los tres tipos de gráfico se dibujan con ejes legibles en tema claro y oscuro y
  funcionan offline en los modos A, B y C (e2e).
- **Estado:** pendiente

#### Categoría 6 · Proyectos, archivos y datos (M173–M182)

#### M173 · Carpetas dentro de un proyecto y paquetes Python

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** permitir crear subcarpetas en el explorador del proyecto (`datos/entrada.txt`, `paquete/util.py`)
  y reflejarlas en el sistema de archivos del Worker para que funcionen imports de paquetes y rutas
  relativas con `open()`.
- **Dónde:** `src/app/project.ts`, `src/app/files.ts`, `src/runtime/harness.py`.
- **Hecho cuando:** `from paquete import util` y `open("datos/entrada.txt")` funcionan en ejecución y
  sobreviven a exportar/importar `.zip` (unitaria + e2e).
- **Estado:** pendiente

#### M174 · Buscar y reemplazar en todos los archivos del proyecto (`Ctrl+Shift+F`)

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** buscador multiarchivo en el panel lateral o modal con coincidencia de mayúsculas, palabra
  completa, expresión regular opcional y reemplazo por archivo o global con vista previa.
- **Dónde:** `src/app/files.ts`, `src/app/editor.ts`, `src/app/menus.ts`.
- **Hecho cuando:** encuentra coincidencias en archivos no abiertos, salta a la línea al hacer clic y
  reemplazar en el archivo activo es una transacción deshacible (e2e).
- **Estado:** pendiente

#### M175 · Vista de tabla para archivos `.csv` y `.json` del proyecto

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al abrir un `.csv` o `.json` en el proyecto, ofrecer un conmutador «Texto / Tabla» de solo
  lectura (o edición simple de celdas en `.csv`) para inspeccionar datasets del curso sin salir de
  hijitus.
- **Dónde:** `src/app/files.ts`, `src/app/tabs.ts`, `src/app/style.css`.
- **Hecho cuando:** un `.csv` con comillas y acentos se renderiza como tabla accesible (pasa axe) y
  alterna a texto sin perder ediciones (e2e).
- **Estado:** pendiente

#### M176 · Comparador de diferencias (*diff*) entre archivos o contra la plantilla

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** abrir una vista de diferencias lado a lado o unificada entre dos archivos del proyecto, o entre
  el archivo actual de un ejercicio y su código inicial de la guía.
- **Dónde:** `src/app/versiones.ts` (reutilizando el motor de diff de M35), `src/app/files.ts`.
- **Hecho cuando:** muestra agregados y borrados con marcas no dependientes solo del color y permite
  copiar bloques o restaurar la plantilla (e2e).
- **Estado:** pendiente

#### M177 · Etiquetas, búsqueda y archivado en el gestor de proyectos

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** agregar búsqueda por nombre, etiquetas libres (p. ej. «guía 3», «parcial») y opción «Archivar»
  para proyectos viejos en el diálogo de proyectos.
- **Dónde:** `src/app/project.ts`, `src/app/storage.ts`, `src/app/files.ts`.
- **Hecho cuando:** los proyectos archivados se ocultan por defecto con un filtro para verlos, y las
  etiquetas persisten en IndexedDB con migración segura (unitaria + e2e).
- **Estado:** pendiente

#### M178 · Papelera de reciclaje de archivos y proyectos (7 días)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al borrar un archivo o un proyecto, moverlo a una papelera en IndexedDB durante 7 días antes
  de purgarlo, evitando pérdidas accidentales en clase.
- **Dónde:** `src/app/storage.ts`, `src/app/files.ts`.
- **Hecho cuando:** un proyecto o archivo borrado se puede restaurar intacto desde la papelera y se
  purga automáticamente vencido el plazo (unitaria + e2e).
- **Estado:** pendiente

#### M179 · Sincronización opcional con una carpeta local (File System Access API)

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** en navegadores compatibles (Chromium), permitir vincular un proyecto a una carpeta del disco
  del usuario para leer y guardar `.py` directamente, con degradación limpia en Firefox/Safari.
- **Dónde:** `src/app/files.ts`, `src/app/menus.ts`.
- **Hecho cuando:** guardar actualiza el archivo local sin diálogo repetido y en navegadores sin la API
  la opción no aparece o explica cómo usar exportar/importar `.zip` (e2e).
- **Estado:** pendiente

#### M180 · Respaldo completo de proyectos y preferencias en un solo `.zip`

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** en Preferencias › Datos, botón «Exportar todo» que empaqueta todos los proyectos, el progreso
  de guías/apunte y las preferencias en un `.zip`, y «Importar respaldo» con vista previa de conflictos.
- **Dónde:** `src/app/storage.ts`, `src/app/prefsui.ts`.
- **Hecho cuando:** exportar e importar en un navegador vacío restaura todos los proyectos y
  preferencias sin duplicar ni pisar en silencio (unitaria + e2e).
- **Estado:** pendiente

#### M181 · Arrastrar y soltar archivos sobre la ventana

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** soltar archivos `.py`, `.txt`, `.csv`, `.hijitus.md` o `.zip` sobre hijitus para agregarlos
  al proyecto actual o abrir la consigna/proyecto con un indicador visual claro de zona de caída.
- **Dónde:** `src/app/files.ts`, `src/app/consignaui.ts`, `src/app/style.css`.
- **Hecho cuando:** soltar un `.py` lo agrega y abre como archivo externo (o propio tras confirmación)
  respetando el aislamiento de §5 (e2e).
- **Estado:** pendiente

#### M182 · Plantillas de proyecto nuevo

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al crear un proyecto nuevo, elegir entre plantillas cortas: «Vacío», «Programa con `main()`»,
  «Dibujo con `lienzo`», «Dibujo con `turtle`» y «Proyecto con pruebas propias».
- **Dónde:** `src/app/files.ts`, `src/app/dialogs.ts`.
- **Hecho cuando:** cada plantilla crea archivos válidos sin opacos y se puede crear un proyecto vacío
  con un solo Enter (e2e).
- **Estado:** pendiente

#### Categoría 7 · Bancos de ejercicios, pruebas y entregas (M183–M192)

#### M183 · Filtros por tema, dificultad y estado en el catálogo de guías

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** barra de búsqueda y filtros rápidos (tema/etiqueta, dificultad y estado: sin empezar, en
  curso, aprobado) en el panel de Guías.
- **Dónde:** `src/app/guias.ts`, `src/app/banco.ts`, `src/app/style.css`.
- **Hecho cuando:** filtrar por texto o estado actualiza la lista al instante y anuncia la cantidad de
  resultados para lectores de pantalla (e2e).
- **Estado:** pendiente

#### M184 · Pistas progresivas revelables de a una en las consignas

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** reconocer un bloque de pistas ordenadas en `.hijitus.md` (compatible con deckard-python) que
  el alumno revela de a una («Mostrar pista 1 de 3»), recordando cuáles abrió.
- **Dónde:** `src/app/markdown.ts`, `src/app/consignaui.ts`.
- **Hecho cuando:** las pistas empiezan ocultas, se revelan en orden con teclado y su estado persiste
  por ejercicio (unitaria + e2e).
- **Estado:** pendiente

#### M185 · Generador visual de casos de prueba propios ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** editor tabular en el panel Pruebas para que el alumno arme casos propios (nombre, entrada,
  salida esperada o llamada a función) que se guardan en el `pruebas.yaml` del proyecto sin escribir
  YAML a mano.
- **Dónde:** `src/app/probar.ts`, `src/app/casosui.ts`, `src/app/pruebas.ts`.
- **Hecho cuando:** crear, editar y borrar casos desde la tabla genera YAML válido, corre las pruebas y
  persiste en el proyecto (unitaria + e2e).
- **Estado:** hecha. `filasDesdeYaml` y `yamlDesdeFilas` en `src/app/pruebas.ts`, conmutador `#pruebas-modo-tabla` («Vista tabla / Vista YAML») y tabla editable `#pruebas-tabla-wrap` en `src/app/probar.ts` e `index.html`. Probado en `test/pruebas-tabla.test.ts` y `test/e2e/pruebas.e2e.test.ts`.

#### M186 · Ejecutar un solo caso y «Depurar este caso fallido» ✅

- **Prioridad / esfuerzo:** alta · S · **Ola:** 8 · **Depende de:** —
- **Qué:** cada fila del panel Pruebas tiene botones «Correr solo este» y «Depurar este caso», que
  precarga exactamente la entrada/llamada del caso fallido e inicia el depurador en el primer paso.
- **Dónde:** `src/app/casosui.ts`, `src/app/probar.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** al hacer clic en «Depurar este caso» sobre un caso visible fallido, el depurador
  arranca con esa entrada y respeta el ocultamiento de casos con `huella` (e2e).
- **Estado:** hecha. Botones `.caso-run-one` y `.caso-debug-one` en `src/app/casosui.ts` (solo en casos visibles, nunca en casos opacos con `huella`), `probarUnCaso` en `src/app/probar.ts` y `Runner.debugCaso` en `src/app/run.ts`. Probado en `test/e2e/pruebas.e2e.test.ts`.

#### M187 · Resumen de avance personal por guía

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** barra de progreso y tarjeta resumen en la cabecera de cada guía (ejercicios aprobados, en
  curso, pendientes y fecha del último intento), calculado localmente en IndexedDB.
- **Dónde:** `src/app/guias.ts`, `src/app/storage.ts`.
- **Hecho cuando:** aprobar un ejercicio actualiza el contador y la barra de su guía sin recargar (e2e).
- **Estado:** pendiente

#### M188 · Comprobación previa a la entrega (*checklist* automático)

- **Prioridad / esfuerzo:** alta · S · **Ola:** 8 · **Depende de:** —
- **Qué:** antes de armar el `.zip` de entrega (`formato: 1`), correr una verificación automática que
  avisa si faltan ejercicios, hay centinelas `___`, errores de sintaxis, pruebas visibles fallidas o
  falta el legajo/nombre, dejando entregar igual si el alumno confirma.
- **Dónde:** `src/app/entregaui.ts`, `src/app/entrega.ts`.
- **Hecho cuando:** detecta cada problema en una lista clara con enlace al ejercicio culpable y no
  bloquea entregas parciales tras confirmación explícita (e2e).
- **Estado:** pendiente

#### M189 · Soporte para múltiples bancos de ejercicios simultáneos

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** permitir agregar más de una URL de catálogo de deckard (cátedra oficial, práctica adicional,
  repaso) y alternar entre ellos desde el panel Guías sin mezclar entregas.
- **Dónde:** `src/app/banco.ts`, `src/app/guias.ts`, `src/app/storage.ts`.
- **Hecho cuando:** se agregan, seleccionan y quitan bancos, validando el catálogo de cada uno y
  respetando las reglas de seguridad de enlaces (e2e).
- **Estado:** pendiente

#### M190 · Comparación tolerante en pruebas (espacios, mayúsculas y flotantes)

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** soportar opciones declaradas en `pruebas.yaml` para ignorar espacios al final de línea,
  mayúsculas/minúsculas o comparar números de punto flotante con tolerancia relativa/absoluta.
- **Dónde:** `src/app/pruebas.ts`, `src/app/casos.ts`.
- **Hecho cuando:** pasa casos unitarios para cada modo de comparación, manteniendo compatibilidad
  exacta con `pruebas.yaml` existentes (sin romper la interfaz pública).
- **Estado:** pendiente

#### M191 · Pruebas de funciones con verificación de no-mutación de argumentos

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** cuando un caso de `pruebas.yaml` marca `inmutable: true` (o similar de deckard-python),
  verificar que la función del alumno devolvió el resultado esperado sin modificar las listas o
  diccionarios recibidos por parámetro.
- **Dónde:** `src/app/pruebas.ts`, `src/runtime/harness.py`, `src/app/casosui.ts`.
- **Hecho cuando:** una función que hace `xs.sort()` en vez de `sorted(xs)` falla el caso con un mensaje
  claro en español («la función modificó el argumento 1») (unitaria + e2e).
- **Estado:** pendiente

#### M192 · Enlaces compartibles con entrada precargada y perfil de paneles

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** extender el generador de enlaces (`share.ts`) con opciones opcionales `#entrada=` y `#perfil=`
  (compatibles hacia atrás con enlaces existentes) para compartir ejemplos reproducibles de clase.
- **Dónde:** `src/app/share.ts`, `src/app/guias.ts`, `src/app/layoutprofiles.ts`.
- **Hecho cuando:** abrir el enlace carga código, entrada precargada y perfil de paneles respetando el
  aislamiento de §5, con pruebas unitarias y e2e.
- **Estado:** pendiente

#### Categoría 8 · Apunte integrado y estudio (M193–M202)

#### M193 · Resaltado de pasajes y notas personales en el Apunte ✅

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** seleccionar texto dentro del Apunte para resaltarlo o adjuntar una nota personal guardada en
  IndexedDB por capítulo/sección, con una lista de todas las notas del alumno.
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/storage.ts`, `src/app/style.css`.
- **Hecho cuando:** los resaltados y notas sobreviven a la recarga, se pueden borrar y cumplen contraste
  AA en ambos temas (e2e).
- **Estado:** hecha. Almacén `apunte_study` (DB v3) en `src/app/storage.ts`, lógica y `applyHighlights` en `src/app/apunte_study.ts`, botones `#apunte-highlight-btn` / `#apunte-notas-btn` y cajón `#apunte-notas-drawer` en `src/app/apunte_ui.ts` e `index.html`. Probado en `test/apunte-study.test.ts` y `test/e2e/apunte.e2e.test.ts` (incluyendo contraste AA en claro/oscuro).

#### M194 · Marcadores (*bookmarks*) de secciones del Apunte ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** botón de marcador en cada encabezado o barra del Apunte para guardar secciones favoritas y
  saltar a ellas desde un desplegable rápido.
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/storage.ts`.
- **Hecho cuando:** agregar, visitar y quitar marcadores funciona con teclado y persiste en IndexedDB
  (e2e).
- **Estado:** hecha. Botones `#apunte-bookmark-toggle` (☆/★) y `#apunte-bookmarks-btn` con cajón `#apunte-bookmarks-drawer` en `src/app/apunte_ui.ts` e `index.html`, persistidos en `apunte_study` (IndexedDB). Probado en `test/apunte-study.test.ts` y `test/e2e/apunte.e2e.test.ts`.

#### M195 · Preguntas rápidas de autocomprobación embebidas en el Apunte

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** renderizar bloques declarativos de opción múltiple o «¿qué imprime este fragmento?» del Apunte
  con verificación inmediata local y explicación de la respuesta.
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/markdown.ts`.
- **Hecho cuando:** el alumno responde, recibe devolución accesible (`aria-live`) y el progreso se
  registra localmente (unitaria + e2e).
- **Estado:** pendiente

#### M196 · Glosario emergente de términos en el Apunte

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al hacer clic o activar con teclado un término marcado del glosario en el Apunte (p. ej.
  «alcance», «inmutable», «iterador»), mostrar su definición breve en un popover sin perder la posición
  de lectura.
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/style.css`.
- **Hecho cuando:** abre con clic y teclado, se cierra con `Escape`, pasa axe y no saca el foco de la
  sección (e2e).
- **Estado:** pendiente

#### M197 · «Ver qué cambié» en ejemplos del Apunte

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** cuando el alumno abre un ejemplo del Apunte en el editor y lo modifica, un botón permite ver
  la diferencia contra el ejemplo original y restaurarlo con un clic (deshacible).
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/versiones.ts`, `src/app/editor.ts`.
- **Hecho cuando:** muestra el diff exacto contra el fragmento original y restaurar es una transacción
  de CodeMirror (e2e).
- **Estado:** pendiente

#### M198 · Exportar notas y pasajes resaltados del Apunte ✅

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** M193
- **Qué:** descargar todas las notas personales y pasajes resaltados como un archivo `.md` ordenado por
  capítulo (o abrir vista imprimible).
- **Dónde:** `src/app/apunte_ui.ts`.
- **Hecho cuando:** genera un Markdown limpio con encabezados por capítulo y citas, probado en unitaria
  y e2e.
- **Estado:** hecha. `exportApunteNotasMarkdown` en `src/app/apunte_study.ts` y botón `#apunte-notas-export` («Exportar .md») en el cajón de notas de `src/app/apunte_ui.ts`, descargando `notas-apunte.md` ordenado por el índice del Apunte. Probado en `test/apunte-study.test.ts` y `test/e2e/apunte.e2e.test.ts`.

#### M199 · Enlace entre el capítulo del Apunte y los ejercicios de la guía

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** mostrar al pie de cada capítulo del Apunte (si hay metadatos de relación) los ejercicios de la
  guía activa sobre ese tema, con su estado actual y botón para abrirlos.
- **Dónde:** `src/app/apunte_ui.ts`, `src/app/guias.ts`.
- **Hecho cuando:** hacer clic en un ejercicio sugerido abre su consigna y código, actualizando el estado
  al aprobarlo (e2e).
- **Estado:** pendiente

#### M200 · Modo presentación / proyector para clases

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** conmutador en el menú Ver (y atajo) que aumenta de golpe la tipografía de editor, bloques,
  consola y Apunte, sube el contraste y oculta paneles secundarios para proyectar en el aula.
- **Dónde:** `src/app/prefs.ts`, `src/app/menus.ts`, `src/app/style.css`.
- **Hecho cuando:** activar y desactivar vuelve a los tamaños previos exactos y pasa contraste AAA en
  los paneles principales (e2e).
- **Estado:** pendiente

#### M201 · Enlaces directos desde el catálogo de errores al Apunte

- **Prioridad / esfuerzo:** alta · S · **Ola:** 8 · **Depende de:** —
- **Qué:** cada error explicado del catálogo de hijitus (`IndexError`, `IndentationError`, `TypeError`,
  `NameError`, etc.) ofrece un enlace «Leer en el Apunte» que abre directamente la sección pertinente.
- **Dónde:** `src/runtime/errors.ts` (o catálogo de errores), `src/app/apunte_ui.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** al producirse un error mapeado y hacer clic en el enlace, se abre el panel Apunte en
  el ancla correspondiente, con prueba unitaria de que todos los anclas existen.
- **Estado:** pendiente

#### M202 · Descarga selectiva offline del Apunte con indicador de espacio

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** M105
- **Qué:** botón «Guardar Apunte para usar sin conexión» que precarga capítulos e imágenes en el caché
  del Service Worker mostrando progreso y MB ocupados, con opción de liberar ese caché.
- **Dónde:** `src/app/apunte_ui.ts`, `public/hijitus-sw.js`.
- **Hecho cuando:** tras pulsar el botón, todos los capítulos cargan con `offline: true` y el tamaño
  reportado refleja los recursos cacheados (e2e).
- **Estado:** pendiente

#### Categoría 9 · Accesibilidad, interfaz y dispositivos (M203–M212)

#### M203 · Tema de alto contraste (WCAG AAA)

- **Prioridad / esfuerzo:** alta · M · **Ola:** 8 · **Depende de:** —
- **Qué:** tercer tema seleccionable en Preferencias (y detección de `forced-colors` / `prefers-contrast:
  more`) con contraste ≥ 7:1 en texto, bloques de Blockly, consola, diffs y vista de memoria.
- **Dónde:** `src/app/theme.ts`, `src/app/style.css`, `src/blocks/theme.ts`.
- **Hecho cuando:** pasa `axe-core` con reglas AAA de contraste en los paneles principales y en bloques
  (`a11y.e2e`).
- **Estado:** pendiente

#### M204 · Paletas aptas para daltonismo en bloques, diffs y pruebas

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** opción en Preferencias para usar una paleta segura para daltonismo (Okabe-Ito) en categorías
  de bloques, marcas de pruebas (aprobado/fallido) y diferencias, siempre combinada con íconos o tramas.
- **Dónde:** `src/app/prefs.ts`, `src/app/theme.ts`, `src/blocks/theme.ts`, `src/app/style.css`.
- **Hecho cuando:** activar la paleta actualiza bloques y UI en vivo, persiste tras recargar y pasa axe
  (e2e).
- **Estado:** pendiente

#### M205 · Tipografía opcional de alta legibilidad y espaciado ajustable

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** ofrecer en Preferencias una fuente de alta legibilidad embebida localmente (p. ej. Atkinson
  Hyperlegible para UI/Apunte y fuente monoespaciada clara con distinción `0`/`O` y `1`/`l`/`I`), más
  interlineado configurable.
- **Dónde:** `src/app/prefs.ts`, `src/app/prefsui.ts`, `src/app/style.css`, `public/fonts/`.
- **Hecho cuando:** funciona 100 % offline sin fuentes externas (cumpliendo CSP de M48) y persiste tras
  recargar (e2e).
- **Estado:** pendiente

#### M206 · Anuncios `aria-live` completos para sincronización, depuración y pruebas

- **Prioridad / esfuerzo:** alta · S · **Ola:** 8 · **Depende de:** —
- **Qué:** región `aria-live="polite"` dedicada que anuncia en español claro eventos clave sin saturar:
  pausa del depurador («Pausado en línea 12, función sumar»), resultado de pruebas («4 de 5 casos
  aprobados») y errores de sincronización.
- **Dónde:** `src/app/statusui.ts`, `src/app/ejecucion.ts`, `src/app/probar.ts`.
- **Hecho cuando:** cada evento actualiza la región con texto conciso (sin duplicar ni cortar el foco) y
  lo verifica `a11y.e2e`.
- **Estado:** pendiente

#### M207 · Personalización de atajos de teclado desde Preferencias

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** tabla editable de atajos en Preferencias que permite reasignar los comandos de `menuModel`,
  detecta choques con otros atajos o con el navegador y ofrece «Restablecer por defecto».
- **Dónde:** `src/app/shortcuts.ts`, `src/app/menus.ts`, `src/app/prefsui.ts`.
- **Hecho cuando:** reasignar un atajo actualiza el menú, el `title` y `aria-keyshortcuts` del botón
  (M120) y persiste tras recargar (e2e).
- **Estado:** pendiente

#### M208 · Paleta de comandos extendida con búsqueda difusa y salto a símbolos

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** mejorar la paleta de comandos (`Ctrl+Shift+P`) con coincidencia difusa (*fuzzy*), acciones
  recientes arriba y prefijos (`@` para saltar a funciones/clases del archivo, `:` para ir a línea,
  `>` para comandos).
- **Dónde:** `src/app/menus.ts`, `src/app/outline.ts`.
- **Hecho cuando:** escribir `@sum` salta a `def sumar`, `:25` va a la línea 25 y la lista recuerda los
  últimos comandos usados (e2e).
- **Estado:** pendiente

#### M209 · Selector rápido de vista en pantallas chicas y tablets en vertical

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** en anchos menores a 768 px, barra inferior fija con pestañas grandes («Código», «Bloques»,
  «Consola», «Consigna») para alternar sin arrastrar divisores y con objetivos táctiles ≥ 44×44 px.
- **Dónde:** `src/app/dock.ts`, `src/app/style.css`.
- **Hecho cuando:** en viewport de 390×844 px se puede editar código, pasar a bloques, ejecutar y leer
  la salida sin desborde horizontal, pasando axe (e2e).
- **Estado:** pendiente

#### M210 · Modo enfoque (*Zen*)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** atajo y opción en Ver que oculta la barra de actividad, barra de estado y paneles auxiliares
  dejando solo el panel activo (código o bloques) a pantalla completa, con botón discreto y `Escape`
  para salir.
- **Dónde:** `src/app/dock.ts`, `src/app/menus.ts`, `src/app/style.css`.
- **Hecho cuando:** entrar y salir restaura exactamente la disposición previa y no rompe el foco del
  editor (e2e).
- **Estado:** pendiente

#### M211 · Zoom independiente por panel (editor, bloques, consola, Apunte)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** permitir ajustar el tamaño de fuente por separado para código, consola y Apunte (además del
  zoom de bloques ya existente), con atajos `Ctrl++` / `Ctrl+-` / `Ctrl+0` sobre el panel enfocado.
- **Dónde:** `src/app/prefs.ts`, `src/app/prefsui.ts`, `src/app/style.css`.
- **Hecho cuando:** cada panel mantiene su escala independiente tras recargar sin afectar los demás
  (e2e).
- **Estado:** pendiente

#### M212 · Catálogo estructurado de cadenas de interfaz (`i18n`)

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** centralizar los textos visibles de `src/app/` en un módulo de mensajes tipado (con español
  rioplatense como idioma por defecto) para mantener consistencia terminológica («lazo», voseo) y
  facilitar futuras traducciones.
- **Dónde:** `src/app/i18n.ts` (nuevo), módulos de `src/app/`.
- **Hecho cuando:** los menús, diálogos y estados vacíos leen del catálogo tipado y una prueba unitaria
  verifica que no haya claves huérfanas ni sin traducir.
- **Estado:** pendiente

#### Categoría 10 · Calidad, herramientas, offline y operación (M213–M222)

#### M213 · Instalable como PWA completa con actualización controlada

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** agregar `manifest.webmanifest`, íconos en tamaños estándar y un aviso no intrusivo «Hay una
  versión nueva de hijitus · Actualizar» cuando el Service Worker descarga un build nuevo, sin recargar
  en mitad de una corrida.
- **Dónde:** `public/manifest.webmanifest`, `index.html`, `public/hijitus-sw.js`, `src/app/main.ts`.
- **Hecho cuando:** el manifiesto pasa validación, el aviso aparece al haber un SW en espera y aceptar
  activa la versión nueva tras guardar pendientes (e2e).
- **Estado:** pendiente

#### M214 · Panel de diagnóstico y soporte en «Acerca de»

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** ampliar «Acerca de hijitus» con una ficha técnica copiable: versión y commit, modo activo
  (A/B/C/J), aislamiento COOP/COEP, estado del Service Worker, uso/cuota de IndexedDB y botón «Probar
  entorno» que ejecuta una suma en Pyodide.
- **Dónde:** `src/app/dialogs.ts`, `src/app/ejecucion.ts`.
- **Hecho cuando:** muestra todos los indicadores reales, copia el resumen sin código del alumno y lo
  prueba una e2e.
- **Estado:** pendiente

#### M215 · Pruebas de regresión visual en CI

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** capturas de referencia deterministas en Chrome (tema claro y oscuro) para el lienzo de
  bloques, la vista de memoria, los paneles vacíos y el Apunte, comparadas con umbral estricto en CI.
- **Dónde:** `test/e2e/visual.e2e.test.ts` (nuevo), `.github/workflows/ci.yml`.
- **Hecho cuando:** un cambio deliberado en los colores de bloques o el layout falla la prueba y un
  comando dedicado regenera las capturas de referencia.
- **Estado:** pendiente

#### M216 · Pruebas de estrés de memoria y fugas en sesiones largas

- **Prioridad / esfuerzo:** baja · M · **Ola:** 8 · **Depende de:** —
- **Qué:** prueba automatizada en Chrome (usando `performance.memory` / CDP `HeapProfiler`) que abre y
  cierra proyectos, sincroniza 200 ediciones y ejecuta 50 corridas/depuraciones, verificando que los
  nodos DOM y el heap JS no crecen sin cota.
- **Dónde:** `test/e2e/memoria-fugas.e2e.test.ts` (nuevo).
- **Hecho cuando:** detecta fugas de oyentes o nodos SVG huérfanos de Blockly y pasa con un margen
  documentado.
- **Estado:** pendiente

#### M217 · Recarga automática en `hijitus-serve` para autores de consignas

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** flag `--watch <carpeta>` en `devserver/hijitus_devserver/` que sirve una carpeta local de
  bancos/consignas con cabeceras CORS y notifica por SSE cuando cambia un `.hijitus.md` o `pruebas.yaml`
  para refrescar la vista previa sin recargar toda la página.
- **Dónde:** `devserver/hijitus_devserver/server.py`, `devserver/tests/test_server.py`.
- **Hecho cuando:** editar un `.md` en la carpeta vigilada emite el evento SSE y las pruebas de
  `uv run pytest` lo verifican (sin dependencias fuera de la stdlib).
- **Estado:** pendiente

#### M218 · Empaquetador offline para aulas sin internet (`hijitus-pack`)

- **Prioridad / esfuerzo:** media · M · **Ola:** 8 · **Depende de:** —
- **Qué:** comando Python (en `tools/` o `devserver/`) que combina `dist/`, Pyodide local, un banco de
  ejercicios y el Apunte en una carpeta autocontenida lista para copiar en pendrive o servidor de
  laboratorio sin salida a internet.
- **Dónde:** `tools/pack.py` (nuevo), `devserver/`.
- **Hecho cuando:** el paquete generado arranca con `hijitus-serve` sin red, carga ejercicios, Apunte y
  corre Python en Modo A (verificado por prueba e2e offline).
- **Estado:** pendiente

#### M219 · Verificador de enlaces rotos e integridad de documentación en CI

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** script en `tools/` corrido en CI que valida que todos los enlaces relativos entre `README.md`,
  `AGENTS.md`, `SPEC.md` y `docs/**/*.md` apunten a archivos y anclas existentes, y que no haya IDs de
  mejoras repetidos o salteados en `docs/mejoras.md`.
- **Dónde:** `tools/check-docs.mjs` (o `.py`), `.github/workflows/ci.yml`.
- **Hecho cuando:** falla si se rompe una referencia interna o se duplica un `MXXX`, y corre en menos de
  2 s en CI.
- **Estado:** pendiente

#### M220 · HUD de métricas de rendimiento en vivo (modo desarrollo)

- **Prioridad / esfuerzo:** baja · S · **Ola:** 8 · **Depende de:** —
- **Qué:** superposición activable con `?perf=1` (solo en desarrollo o a pedido) que muestra los últimos
  tiempos de Tree-sitter, `toBlocks`, `reconcile`, `render` y `Worker` para diagnosticar lentitud en
  archivos reales sin abrir DevTools.
- **Dónde:** `src/app/sync/controller.ts`, `src/app/perfhud.ts` (nuevo).
- **Hecho cuando:** con `?perf=1` actualiza los tiempos tras cada edición y sin el parámetro no agrega
  overhead ni código al camino crítico.
- **Estado:** pendiente

#### M221 · Limpieza inteligente de cachés del Service Worker y versiones viejas

- **Prioridad / esfuerzo:** media · S · **Ola:** 8 · **Depende de:** —
- **Qué:** al activar un nuevo Service Worker, borrar cachés de versiones anteriores; y en IndexedDB,
  compactar versiones antiguas cuando el uso supere el 80 % de la cuota (`navigator.storage.estimate`),
  avisando antes de borrar datos del usuario.
- **Dónde:** `public/hijitus-sw.js`, `src/app/storage.ts`.
- **Hecho cuando:** una prueba verifica que cachés obsoletos se eliminan al activar y que nunca se
  borra el proyecto activo al compactar.
- **Estado:** pendiente

#### M222 · Pruebas de compatibilidad de migraciones de IndexedDB y `localStorage`

- **Prioridad / esfuerzo:** alta · S · **Ola:** 8 · **Depende de:** —
- **Qué:** fixtures congelados con esquemas de versiones anteriores (`v1`, `v2`…) de IndexedDB y
  `localStorage` para garantizar en CI que cualquier actualización futura migra proyectos, preferencias
  y entregas de alumnos sin pérdida de datos (interfaz pública de `AGENTS.md`).
- **Dónde:** `test/migraciones.test.ts` (nuevo), `src/app/storage.ts`, `src/app/prefs.ts`.
- **Hecho cuando:** la suite unitaria carga cada fixture histórico, aplica la migración vigente y
  verifica que todos los archivos, versiones y preferencias se conservan intactos.
- **Estado:** pendiente

## Anexo A. Diagnóstico (diciembre de 2026)

### A.1 Dónde está hoy

| Aspecto                                 | Estado                                                                                                                                                                                                                    |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Código                                  | ~13.000 líneas de TypeScript en `src/`, más el harness en Python. `src/app/main.ts` tiene 3.000 líneas y ~100 funciones                                                                                                   |
| Pruebas unitarias                       | ~2.400 casos en Node: corpus de round-trip (55 a mano + 300 sintéticos), 10.000 casos de propiedades en CI, conformidad Tree-sitter ↔ CPython                                                                             |
| Pruebas e2e                             | ~170 casos en Chrome y Firefox (WebKit en CI, con 6 fallas conocidas), matriz de modos A/B/C/J, trazas del depurador, seguridad, accesibilidad con axe                                                                    |
| Cobertura unitaria (`npm run coverage`) | 41 % de líneas en total. `src/sync/`: 93 %. `src/app/` y `src/runtime/`: lo que corre en Node (proyecto, catálogo, pruebas, entrega, protocolo) entre 70 y 100 %. La UI, Blockly y el Worker: 0 %, cubiertos solo por e2e |
| Herramientas                            | Sin linter. `tsc` en modo estricto. CI con build, corpus, unitarias, servidor local y e2e                                                                                                                                 |
| Producto                                | F0–F3 de la SPEC implementadas en buena parte, más el banco de ejercicios, guías, pruebas y entregas                                                                                                                      |

### A.2 Hallazgos

#### A.2.1 La sincronización desde el lienzo estaba poco probada

Las pruebas de propiedades y el corpus prueban el modelo (`B`, `G`, el impresor) en Node. El camino
del lienzo (`workspaceModel`, la caché de pilas, `IncrementalRenderer`, `reconcile` después de cada
edición, el historial) solo tenía pruebas puntuales.

La prueba nueva `test/e2e/sincronizacion.e2e.test.ts` aplica ediciones aleatorias desde los bloques y
desde el texto, y verifica los invariantes después de cada una. Con seis semillas encontró **siete
bugs**, todos corregidos:

1. Deshabilitar un `def` entre dos borradores los fundía en uno (`stateBody`).
2. Un borrador anidado en otro no derivaba los IDs de su contenido (`deriveDraftIds`).
3. Intercambiar dos sentencias idénticas no cambia el texto, y el modelo quedaba con los IDs cruzados
   respecto del lienzo (`adoptBlockIds`).
4. La reconciliación le puede pasar a un cuerpo de texto idéntico los IDs de otro, y el redibujo
   reutilizaba el subárbol viejo (claves de `render.ts`).
5. Deshabilitar una sentencia con un string de varias líneas dejaba una línea sin el prefijo
   `# [borrador]`, y el archivo quedaba con un error de sintaxis (`draftCanon`).
6. Un borrador directamente adentro de otro no tenía forma en el lienzo (`toBlocks` lo deja opaco).
7. Un programa de solo líneas en blanco se reimprimía vacío (`printModule`).

Los bugs 3 y 4 cruzan líneas y bloques: un breakpoint o el resaltado del depurador caían en el bloque
equivocado.

**Conclusión:** la zona más delicada del proyecto necesita pruebas generativas sobre el lienzo real,
no solo sobre el modelo. Ya están en CI con semilla fija. Conviene correr semillas nuevas cada tanto
(M02).

#### A.2.2 `main.ts` concentra demasiado

`main.ts` mezcla la sincronización, los proyectos y archivos, el panel de guías, las entregas, los
menús y el cableado del Runner. El estado es global y mutable: `model`, `parsed`, `trusted`,
`dirtyTops`, `stackCache`, `rendering`…

Por eso nada de eso se puede probar en Node, y cada prueba pasa por un navegador. Varias invariantes
de §6.1 dependen de que el orden de esas variables sea correcto (`flushReparse` antes de leer
`model`), y hoy solo lo documenta AGENTS.md.

#### A.2.3 Documentación desfasada

- AGENTS.md abre con «Fase en curso: F0(a)», cuando F1–F3 están en buena parte hechas.
- Las casillas de SPEC §6.3 siguen sin marcar, aunque AGENTS.md dice que varios criterios están
  completos.
- §6.1 (rendimiento) sigue sin medirse en el equipo de referencia.

Quien llega al proyecto no sabe en qué estado está.

#### A.2.4 Criterios de aceptación todavía abiertos (§6.3)

- **Corpus real:** la SPEC pide 300 ejercicios reales del curso. Los 300 sintéticos cubren formas, no
  la manera de escribir de los alumnos. El banco de ejercicios (`enunciados-python`) y las entregas que
  recibe dredd son la fuente natural.
- **Estados incompletos:** «cada fila de §2.5 tiene una prueba de interfaz automatizada». Hay pruebas
  para varias, pero no está verificado fila por fila.
- **WebKit:** 6 pruebas fallan. Safari es el navegador de los iPad y de las Mac, y el motor de Safe
  Exam Browser en macOS (`docs/proctoring.md`).

#### A.2.5 Robustez frente al Worker

`validate` (`src/runtime/protocol.ts`) valida la forma de cada mensaje, pero no entra en el contenido
de `paused` (pila, variables, subexpresiones) ni en el de `finished.error`.

La UI muestra todo con `textContent`, así que no hay riesgo de inyección. Pero un mensaje deformado a
propósito por el código del alumno puede tirar una excepción en la UI a mitad de una sesión de
depuración. Ahora tiene pruebas unitarias propias (`test/protocol.test.ts`). Falta extenderlas a la
validación profunda.

#### A.2.6 Sin linter

`tsc` atrapa mucho, pero no las promesas sin `await`, las variables que se ocultan, los `any`
implícitos en las pruebas ni los imports sin uso. Con un proyecto de este tamaño y varios agentes
escribiendo código, un linter barato evita deriva.

### A.3 Lo que no recomiendo

- **Subir la cobertura unitaria global como objetivo.** El 0 % de la UI no es un problema mientras
  las e2e la cubran. El número que importa es la cobertura de `src/sync/` y de los validadores, y la
  de las e2e cuando se mida.
- **Reescribir la sincronización.** Los bugs encontrados son de bordes y se corrigieron con cambios de
  pocas líneas. El diseño (texto como fuente de verdad, IDs reconciliados, redibujo incremental) se
  sostiene.
