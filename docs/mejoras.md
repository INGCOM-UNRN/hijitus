# Camino de mejoras

Estado: **propuesta**, diciembre de 2026, sobre la versión 0.2.0. Resume dónde está el proyecto, qué
riesgos tiene y en qué orden conviene atacarlos.

## 1. Dónde está hoy

| Aspecto | Estado |
| :- | :- |
| Código | ~13.000 líneas de TypeScript en `src/`, más el harness en Python. `src/app/main.ts` tiene 3.000 líneas y ~100 funciones |
| Pruebas unitarias | ~2.400 casos en Node: corpus de round-trip (55 a mano + 300 sintéticos), 10.000 casos de propiedades en CI, conformidad Tree-sitter ↔ CPython |
| Pruebas e2e | ~170 casos en Chrome y Firefox (WebKit en CI, con 6 fallas conocidas), matriz de modos A/B/C/J, trazas del depurador, seguridad, accesibilidad con axe |
| Cobertura unitaria (`npm run coverage`) | 41 % de líneas en total. `src/sync/`: 93 %. `src/app/` y `src/runtime/`: lo que corre en Node (proyecto, catálogo, pruebas, entrega, protocolo) entre 70 y 100 %. La UI, Blockly y el Worker: 0 %, cubiertos solo por e2e |
| Herramientas | Sin linter. `tsc` en modo estricto. CI con build, corpus, unitarias, servidor local y e2e |
| Producto | F0–F3 de la SPEC implementadas en buena parte, más el banco de ejercicios, guías, pruebas y entregas |

## 2. Hallazgos

### 2.1 La sincronización desde el lienzo estaba poco probada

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
(§3, etapa 1).

### 2.2 `main.ts` concentra demasiado

`main.ts` mezcla la sincronización, los proyectos y archivos, el panel de guías, las entregas, los
menús y el cableado del Runner. El estado es global y mutable: `model`, `parsed`, `trusted`,
`dirtyTops`, `stackCache`, `rendering`…

Por eso nada de eso se puede probar en Node, y cada prueba pasa por un navegador. Varias invariantes
de §6.1 dependen de que el orden de esas variables sea correcto (`flushReparse` antes de leer
`model`), y hoy solo lo documenta AGENTS.md.

### 2.3 Documentación desfasada

- AGENTS.md abre con «Fase en curso: F0(a)», cuando F1–F3 están en buena parte hechas.
- Las casillas de SPEC §6.3 siguen sin marcar, aunque AGENTS.md dice que varios criterios están
  completos.
- §6.1 (rendimiento) sigue sin medirse en el equipo de referencia.

Quien llega al proyecto no sabe en qué estado está.

### 2.4 Criterios de aceptación todavía abiertos (§6.3)

- **Corpus real:** la SPEC pide 300 ejercicios reales del curso. Los 300 sintéticos cubren formas, no
  la manera de escribir de los alumnos. El banco de ejercicios (`enunciados-python`) y las entregas que
  recibe dredd son la fuente natural.
- **Estados incompletos:** «cada fila de §2.5 tiene una prueba de interfaz automatizada». Hay pruebas
  para varias, pero no está verificado fila por fila.
- **WebKit:** 6 pruebas fallan. Safari es el navegador de los iPad y de las Mac, y el motor de Safe
  Exam Browser en macOS (`docs/proctoring.md`).

### 2.5 Robustez frente al Worker

`validate` (`src/runtime/protocol.ts`) valida la forma de cada mensaje, pero no entra en el contenido
de `paused` (pila, variables, subexpresiones) ni en el de `finished.error`.

La UI muestra todo con `textContent`, así que no hay riesgo de inyección. Pero un mensaje deformado a
propósito por el código del alumno puede tirar una excepción en la UI a mitad de una sesión de
depuración. Ahora tiene pruebas unitarias propias (`test/protocol.test.ts`). Falta extenderlas a la
validación profunda.

### 2.6 Sin linter

`tsc` atrapa mucho, pero no las promesas sin `await`, las variables que se ocultan, los `any`
implícitos en las pruebas ni los imports sin uso. Con un proyecto de este tamaño y varios agentes
escribiendo código, un linter barato evita deriva.

## 3. Camino propuesto

### Etapa 1: consolidar (semanas)

1. **Pruebas generativas de sincronización en CI:** hecho en este cambio. Además, una corrida semanal
   con semilla aleatoria y todo el corpus sintético (`E2E_SYNC_ALL=1`), que abra un issue con la
   semilla si falla.
2. **Linter:** Biome o ESLint con `typescript-eslint` (`no-floating-promises`, `no-unused-vars`,
   `consistent-type-imports`), en CI.
3. **Documentación al día:** el estado de AGENTS.md, las casillas de §6.3 con el enlace a la prueba
   de cada una, y una medición de §6.1 en el equipo de referencia.
4. **Validación profunda de `paused` y `finished`** (§2.5), con pruebas de mensajes hostiles.
5. **WebKit:** investigar las 6 fallas, empezando por el Service Worker y el Modo A, que afectan a
   todo lo demás.

### Etapa 2: ordenar la estructura (1–2 meses)

1. **Separar `main.ts`:**
   - un `SyncController` con el estado de la sincronización y una interfaz chica (`onTextChange`,
     `onBlocksChange`, `flush`), que reciba el workspace y la vista por parámetro;
   - un módulo de proyectos y archivos;
   - un módulo de guías y entregas.

   Cada pieza se puede probar sin el resto.
2. **Pruebas unitarias del lienzo en Node:** Blockly puede correr con jsdom (jsdom ya está entre
   las dependencias). Hay que verificar que alcance para `WorkspaceSvg`, que usa el redibujo. Con el `SyncController`
   separado, la prueba generativa de esta entrega se puede correr también en Node, con miles de casos
   por corrida en lugar de decenas.
3. **Cobertura de las e2e:** Chrome da cobertura de V8 por Playwright. Sumarla a la de Node muestra
   qué partes de la UI nunca se ejercitan.

### Etapa 3: producto (R3)

En el orden de `ROADMAP.md`, ajustado por dependencias:

1. **Imports entre archivos del proyecto:** el más pedido y el de menor riesgo. Ya hay proyectos con
   varios archivos.
2. **Grabadora de actividad** (`docs/grabadora.md`): base del modo examen (`docs/proctoring.md`) y
   de la reproducción para el docente.
3. **Corpus real** (§2.4): incorporar entregas anonimizadas como corpus de round-trip.
4. **Colaboración en tiempo real** (`docs/realtime.md`): el cambio más grande. Necesita la etapa 2,
   porque toca el historial y la sincronización.

### Etapa 4: backend (R4)

Backend de entregas y calificación automática (docs/banco-ejercicios.md §8), con Supabase. Habilita
también el relay de la colaboración y un modo examen con evidencia del lado del servidor.

## 4. Lo que no recomiendo

- **Subir la cobertura unitaria global como objetivo.** El 0 % de la UI no es un problema mientras
  las e2e la cubran. El número que importa es la cobertura de `src/sync/` y de los validadores, y la
  de las e2e cuando se mida.
- **Reescribir la sincronización.** Los bugs encontrados son de bordes y se corrigieron con cambios de
  pocas líneas. El diseño (texto como fuente de verdad, IDs reconciliados, redibujo incremental) se
  sostiene.
