# Mejoras: plan de implementación

Las 50 mejoras propuestas en diciembre de 2026, sobre la versión 0.2.0, en el formato en que se
implementan: una ficha por mejora, con un criterio de terminado que se puede verificar. Este archivo es
la fuente de verdad del estado de cada una. El diagnóstico del que salen está en el anexo A.

## Cómo se trabaja con este plan

1. **Elegir** la próxima mejora de la ola en curso (§1), cuyas dependencias estén `hecha`. Dentro de una
   ola, primero las de prioridad alta.
2. **Marcarla** `en curso` en su ficha, en el mismo commit que empieza el trabajo o en uno aparte.
3. **Implementar** hasta cumplir el «Hecho cuando» completo. Si en el camino aparece algo que la ficha
   no prevé, se anota en la ficha. Si es grande, se agrega como ficha nueva al final (M51, M52…).
4. **Cerrar** en el commit que termina el trabajo:
   - la ficha pasa a `hecha`, con el hash del commit;
   - las pruebas del criterio están en la suite y pasan en CI;
   - CHANGELOG `[Sin publicar]` si el cambio se ve (regla de AGENTS.md);
   - AGENTS.md si cambia un comando, una invariante o una trampa.
5. **Commits:** semánticos, sin coautoría, con el ID en el cuerpo (`Mejora: M09`). El tipo sigue las
   reglas de versiones de AGENTS.md: `feat` para lo que agrega algo al alumno o al docente; `test`,
   `ci`, `refactor`, `docs` y `chore` para lo demás.
6. **No mezclar** dos mejoras en un commit, salvo que una sea dependencia directa de la otra.

**Estados:** `pendiente`, `en curso`, `hecha`, `descartada` (con el motivo), `bloqueada` (con lo que
falta).

**Prioridad:** alta, media, baja. **Esfuerzo:** S (días), M (semanas), L (más de un mes).

## 1. Olas

| Ola | Objetivo | Mejoras |
| :- | :- | :- |
| 1. Consolidar | Red de seguridad y deudas baratas. Sin dependencias | M02, M03, M09, M10, M11, M13, M16, M20, M45, M46, M47, M48, M49, M50 |
| 2. Estructura | Separar `main.ts` y medir lo que hoy no se mide | M17, M18, M01, M12, M14, M15, M19, M21 |
| 3. Producto | Lo que más pide el aula | M22, M43, M29, M30, M33, M32, M37, M35, M06, M04, M05, M24, M25, M26, M34, M44, M31 |
| 4. Docente y banco | Herramientas para autores y correctores | M38, M39, M40, M41, M42 |
| 5. Largo plazo | Alto costo o valor más acotado | M07, M08, M23, M27, M28, M36 |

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

#### M02 · Corrida semanal de la prueba generativa
- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** un workflow programado que corre la prueba de sincronización con semilla aleatoria y
  `E2E_SYNC_ALL=1` en Chrome.
- **Dónde:** `.github/workflows/sync-semanal.yml`.
- **Hecho cuando:**
  - corre una vez por semana y a pedido (`workflow_dispatch`);
  - si falla, abre un issue con la semilla, el programa y las operaciones (el mensaje de la prueba);
  - no abre un issue repetido si ya hay uno abierto con la misma etiqueta.
- **Estado:** pendiente

#### M03 · Más operaciones en la prueba generativa
- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** sumar operaciones al generador: crear un bloque desde la paleta, editar el código de un
  opaco, renombrar una variable desde el menú, colapsar, formatear con ruff, pegar texto.
- **Dónde:** `test/e2e/sincronizacion.e2e.test.ts`.
- **Hecho cuando:**
  - cada operación nueva aparece en al menos una de cada cinco corridas con la semilla por defecto;
  - los bugs que aparezcan quedan corregidos, cada uno con su caso fijo en «regresiones»;
  - la corrida por defecto sigue debajo de 5 minutos en Chrome.
- **Estado:** pendiente

#### M04 · Menos sentencias opacas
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

#### M05 · Motivo de cada opaco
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

#### M06 · Destello del bloque que cambió
- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** después de una edición en el texto, los bloques recreados o parcheados destellan un
  instante.
- **Dónde:** `src/blocks/render.ts` (lista de bloques tocados), `main.ts`, `style.css`.
- **Hecho cuando:**
  - editar un número en el texto marca solo su bloque;
  - se respeta `prefers-reduced-motion` (M45);
  - una prueba e2e verifica la clase en el bloque tocado y no en los demás.
- **Estado:** hecha. `IncrementalRenderer.lastTouched()`, `flash()` en `main.ts` y la clase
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

#### M09 · Linter
- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** Biome, o ESLint con `typescript-eslint` en modo con tipos (`no-floating-promises`,
  `no-unused-vars`, `consistent-type-imports`).
- **Dónde:** `package.json` (`npm run lint`), configuración, `.github/workflows/ci.yml`.
- **Hecho cuando:**
  - `npm run lint` existe y pasa sin errores en `main`;
  - CI lo corre antes de las pruebas;
  - las reglas desactivadas están justificadas en la configuración;
  - AGENTS.md lo menciona en Comandos y deja de decir «Todavía no hay linter».
- **Estado:** pendiente

#### M10 · Validación profunda de los mensajes del Worker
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
- **Estado:** pendiente

#### M11 · Fallas de WebKit
- **Prioridad / esfuerzo:** alta · M · **Ola:** 1 · **Depende de:** —
- **Qué:** que la suite e2e pase completa en WebKit. Fallas en la corrida 48837338683:
  1. bloque opaco: la edición con el CodeMirror del bloque no llega al texto;
  2. error de sintaxis persistente: ruido de CSP que el filtro no reconocía;
  3. servidor local (Modo A) y 4. archivos externos aislados: el programa en el `iframe` aislado
     nunca pide la entrada;
  5. abrir un `.md`: WebKit informa como error de la página el bloqueo de la consigna sin CORS, que
     la prueba provoca a propósito.
- **Dónde:** `test/e2e/*.ts`, `src/runtime/sandbox.ts`, `src/blocks/fieldcode.ts`.
- **Hecho cuando:**
  - el job de WebKit pasa en CI;
  - la sección «Problemas conocidos» del CHANGELOG se actualiza.
- **Notas:** WebKit no corre en Fedora (faltan ICU 74 y WPE de Ubuntu). Se depura en CI, o en un
  contenedor de Ubuntu.
- **Estado:** en curso: 2 y 5 corregidas del lado de las pruebas, sin verificar en CI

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

#### M16 · Casillas de SPEC §6.3
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** marcar los criterios de aceptación cumplidos, cada uno con el enlace a su prueba.
- **Dónde:** `SPEC.md` §6.3, `test/version.test.ts` o una prueba nueva.
- **Hecho cuando:**
  - cada casilla marcada nombra el archivo de prueba que la sostiene;
  - una prueba falla si una casilla marcada nombra un archivo que no existe;
  - las que no se cumplen (corpus real, estados de §2.5) dicen qué falta.
- **Estado:** pendiente

### Arquitectura

#### M17 · Separar `main.ts`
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
- **Estado:** pendiente

#### M18 · Máquina de estados de la sincronización
- **Prioridad / esfuerzo:** media · M · **Ola:** 2 · **Depende de:** M17
- **Qué:** reemplazar las banderas sueltas (`rendering`, `pendingReparse`, `dirtyTops`, `blocksStale`)
  por estados explícitos con transiciones válidas.
- **Dónde:** `src/app/sync/`.
- **Hecho cuando:**
  - una transición inválida tira una excepción en desarrollo;
  - hay pruebas unitarias de cada transición;
  - la prueba generativa (M01 o la e2e) pasa.
- **Estado:** pendiente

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

#### M20 · AGENTS.md al día
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** corregir el estado («Fase en curso: F0(a)») y partir las secciones largas en documentos por
  área (`docs/arquitectura/*.md`), dejando en AGENTS.md el índice, los comandos y las invariantes.
- **Dónde:** `AGENTS.md`, `docs/`.
- **Hecho cuando:**
  - el estado coincide con lo implementado;
  - ninguna sección de AGENTS.md pasa de 40 líneas;
  - todo lo que se movió está enlazado.
- **Estado:** pendiente

#### M21 · Despliegue de vista previa por PR
- **Prioridad / esfuerzo:** baja · S · **Ola:** 2 · **Depende de:** —
- **Qué:** cada PR publica su build en una ruta propia y comenta el enlace.
- **Dónde:** `.github/workflows/`.
- **Hecho cuando:** un PR de prueba recibe su enlace y la página funciona en Modo A (Service Worker con
  el alcance correcto).
- **Estado:** pendiente

### Runtime y depurador

#### M22 · Imports entre archivos del proyecto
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
- **Estado:** pendiente

#### M23 · `class` con bloque propio
- **Prioridad / esfuerzo:** media · L · **Ola:** 5 · **Depende de:** M04
- **Qué:** clases simples (atributos y métodos con `self`) con bloque. Hoy van a opaco
  (`class_definition`).
- **Dónde:** `model.ts`, `toBlocks.ts`, `generate.ts`, `print.ts`, `scope.ts` (ámbito de clase),
  `defs.ts`, `convert.ts`, `render.ts`.
- **Hecho cuando:**
  - el corpus tiene al menos tres programas con clases que pasan los contratos de round-trip;
  - el generador de propiedades produce clases;
  - el análisis de ámbitos respeta la regla de clase de Python.
- **Estado:** pendiente

#### M24 · Breakpoints condicionales y «ejecutar hasta el cursor»
- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Dónde:** `debugui.ts`, `run.ts`, `harness.py`, `protocol.ts` (breakpoints con condición).
- **Hecho cuando:**
  - un breakpoint con condición pausa solo cuando la condición es verdadera, en los modos A, B y J;
  - un error en la condición se muestra y no corta el programa;
  - «Ejecutar hasta el cursor» pausa en la sentencia del cursor;
  - hay trazas de referencia de los dos.
- **Estado:** pendiente

#### M25 · Expresiones vigiladas
- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M10
- **Qué:** una lista de expresiones que se evalúan en cada pausa, sin efectos (la misma regla que
  `_subexprs`: sin llamadas).
- **Dónde:** `harness.py`, `protocol.ts`, `run.ts`, inspector.
- **Hecho cuando:**
  - las expresiones persisten por archivo;
  - una con llamadas se rechaza con un mensaje claro;
  - hay prueba e2e en Modo A.
- **Estado:** pendiente

#### M26 · Valores sobre los bloques al pausar
- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** en una pausa, las variables de la sentencia actual se muestran como globos sobre sus
  bloques.
- **Dónde:** `debugui.ts`, `main.ts` (posiciones de los bloques).
- **Hecho cuando:** los globos aparecen y desaparecen al seguir, no tapan los controles, y una prueba
  e2e los verifica.
- **Estado:** pendiente

#### M27 · Paso atrás
- **Prioridad / esfuerzo:** media · L · **Ola:** 5 · **Depende de:** M18
- **Qué:** guardar las instantáneas del inspector en cada pausa y poder volver a las anteriores (solo
  la vista, sin deshacer efectos).
- **Dónde:** `run.ts`, `debugui.ts`.
- **Hecho cuando:**
  - «Paso atrás» muestra la posición y las variables de la pausa anterior, hasta 500 pausas;
  - queda claro en la interfaz que el programa no retrocede.
- **Estado:** pendiente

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

#### M32 · Ayuda en cada bloque de la paleta
- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** tooltip con la sintaxis Python y un ejemplo corto (§0: sintaxis, no lenguaje natural).
- **Dónde:** `src/blocks/defs.ts`.
- **Hecho cuando:** todos los bloques `py_*` tienen tooltip, y una prueba unitaria falla si un bloque
  nuevo no lo tiene.
- **Estado:** pendiente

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

#### M35 · Historial de versiones con diferencias
- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** —
- **Qué:** un panel que lista las versiones guardadas (`versions`, hasta 50), muestra la diferencia con
  la actual y permite restaurar una.
- **Dónde:** `storage.ts`, panel nuevo en `dock.ts`.
- **Hecho cuando:** restaurar es una transacción de CodeMirror (se puede deshacer). Lo prueba una e2e.
- **Estado:** pendiente

#### M36 · Exportar los bloques como imagen
- **Prioridad / esfuerzo:** baja · S · **Ola:** 5 · **Depende de:** —
- **Qué:** Archivo › Exportar bloques como SVG o PNG.
- **Hecho cuando:** la imagen incluye todas las pilas con el tema actual. Lo prueba una e2e.
- **Estado:** pendiente

#### M37 · El caso mínimo que falla
- **Prioridad / esfuerzo:** media · S · **Ola:** 3 · **Depende de:** —
- **Qué:** en Pruebas, destacar el primer caso fallido con la diferencia de salida marcada desde el
  primer carácter distinto.
- **Dónde:** `src/app/casosui.ts`, `casos.ts`.
- **Hecho cuando:**
  - los casos con `huella` no muestran la salida esperada (deckard-python §3.4);
  - hay prueba unitaria de la diferencia y e2e de la vista.
- **Estado:** pendiente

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

#### M43 · Lienzo con teclado
- **Prioridad / esfuerzo:** alta · M · **Ola:** 3 · **Depende de:** —
- **Qué:** navegación por teclado de Blockly (plugin `@blockly/keyboard-navigation` o el soporte de
  Blockly 13) sin chocar con los atajos de hijitus (F5, F10, F11).
- **Hecho cuando:**
  - se puede recorrer, editar, mover y borrar bloques sin mouse, y el texto se sincroniza;
  - axe pasa;
  - una e2e hace una edición completa solo con teclado.
- **Estado:** pendiente

#### M44 · Tablets
- **Prioridad / esfuerzo:** media · M · **Ola:** 3 · **Depende de:** M11
- **Qué:** arrastre, zoom con dos dedos y menú contextual con pulsación larga en el lienzo.
- **Hecho cuando:** una e2e con emulación táctil (Chrome y WebKit) mueve un bloque y abre su menú, y se
  probó en un iPad real.
- **Estado:** pendiente

#### M45 · `prefers-reduced-motion`
- **Prioridad / esfuerzo:** baja · S · **Ola:** 1 · **Depende de:** —
- **Qué:** sin transiciones decorativas. La tortuga anima igual, porque es la salida del programa,
  pero los destellos y paneles no.
- **Dónde:** `style.css`, `main.ts`.
- **Hecho cuando:** una e2e con `reducedMotion: 'reduce'` verifica que no hay transiciones.
- **Estado:** pendiente

#### M46 · Aviso antes de cerrar
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** `beforeunload` si hay una ejecución en curso o un guardado pendiente (`saveNow`).
- **Dónde:** `main.ts`.
- **Hecho cuando:** sin nada pendiente no hay aviso, y con un programa corriendo sí. Lo prueba una
  e2e.
- **Estado:** pendiente

### Rendimiento, seguridad y privacidad

#### M47 · Presupuesto de rendimiento (§6.1)
- **Prioridad / esfuerzo:** alta · S · **Ola:** 1 · **Depende de:** —
- **Qué:** medir con `tools/bench.mjs` en el equipo de referencia de §6.1 y fijar umbrales en CI.
- **Dónde:** `docs/rendimiento.md`, `tools/bench.mjs`, `ci.yml`.
- **Hecho cuando:**
  - `docs/rendimiento.md` tiene la medición en el equipo de referencia;
  - CI falla si una métrica empeora más de un 30 % respecto de la línea de base guardada.
- **Estado:** pendiente

#### M48 · CSP en la página principal
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** una Content-Security-Policy estricta para la página (hoy solo el `iframe` aislado tiene la
  suya), entregada por el Service Worker, por `<meta>` y por `hijitus-serve`.
- **Hecho cuando:**
  - la suite e2e pasa sin violaciones de CSP;
  - la prueba de seguridad verifica que un `<script>` inyectado no corre.
- **Estado:** pendiente

#### M49 · Almacenamiento persistente
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** pedir `navigator.storage.persist()` al guardar el primer proyecto, y mostrar en Ayuda si se
  concedió.
- **Dónde:** `storage.ts`, `main.ts`.
- **Hecho cuando:** se pide una sola vez, no bloquea si se rechaza, y una e2e verifica la llamada.
- **Estado:** pendiente

#### M50 · «Borrar todos mis datos»
- **Prioridad / esfuerzo:** media · S · **Ola:** 1 · **Depende de:** —
- **Qué:** un ítem en Ayuda que borra IndexedDB, `localStorage`, `sessionStorage` y la caché del
  Service Worker, con confirmación. Además, un texto breve de qué se guarda y dónde (Ley 25.326).
- **Hecho cuando:** después de borrar y recargar, hijitus arranca como en la primera visita. Lo prueba
  una e2e.
- **Estado:** pendiente

## Anexo A. Diagnóstico (diciembre de 2026)

### A.1 Dónde está hoy

| Aspecto | Estado |
| :- | :- |
| Código | ~13.000 líneas de TypeScript en `src/`, más el harness en Python. `src/app/main.ts` tiene 3.000 líneas y ~100 funciones |
| Pruebas unitarias | ~2.400 casos en Node: corpus de round-trip (55 a mano + 300 sintéticos), 10.000 casos de propiedades en CI, conformidad Tree-sitter ↔ CPython |
| Pruebas e2e | ~170 casos en Chrome y Firefox (WebKit en CI, con 6 fallas conocidas), matriz de modos A/B/C/J, trazas del depurador, seguridad, accesibilidad con axe |
| Cobertura unitaria (`npm run coverage`) | 41 % de líneas en total. `src/sync/`: 93 %. `src/app/` y `src/runtime/`: lo que corre en Node (proyecto, catálogo, pruebas, entrega, protocolo) entre 70 y 100 %. La UI, Blockly y el Worker: 0 %, cubiertos solo por e2e |
| Herramientas | Sin linter. `tsc` en modo estricto. CI con build, corpus, unitarias, servidor local y e2e |
| Producto | F0–F3 de la SPEC implementadas en buena parte, más el banco de ejercicios, guías, pruebas y entregas |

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
