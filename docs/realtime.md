# Colaboración en tiempo real: qué infraestructura hace falta

Estado: **propuesta**. Hoy SPEC §0 deja la colaboración en tiempo real fuera de alcance. Este documento
reúne qué haría falta para sumarla y qué cambiaría en hijitus.

## 1. Punto de partida

La arquitectura de hijitus la facilita: **el texto es la única fuente de verdad** y los bloques se
derivan de él (SPEC §2). Alcanza con sincronizar el texto de cada archivo. Los bloques, la reconciliación
de IDs y el redibujo siguen siendo locales en cada navegador. Incluso una edición hecha desde bloques ya
llega como un parche de texto acotado a una sentencia, que es justo lo que se sincroniza.

## 2. Qué hace falta

### 2.1 Un modelo que combine ediciones simultáneas (CRDT)

- [Yjs](https://yjs.dev) con `y-codemirror.next`, que se integra directo con CodeMirror 6.
- Cada proyecto sería un documento Yjs: un `Y.Text` por archivo, más los nombres de los archivos y la
  consigna.
- **No se comparten** las posiciones de los bloques en el lienzo, los breakpoints, la selección ni el
  tema: son de cada persona.

### 2.2 Un servidor de retransmisión

Es lo que falta: GitHub Pages solo sirve archivos estáticos, así que hace falta un servicio con
conexiones persistentes.

| Opción | A favor | En contra |
| :- | :- | :- |
| **Supabase Realtime** (canales broadcast) | Ya es el proveedor elegido en el plan remoto (`banco-ejercicios.md` §8), con Auth y Postgres en el mismo lugar | Sin un proveedor oficial de Yjs: hay que adaptar uno o escribir uno chico. Hay cuotas de mensajes y conexiones por plan, sin verificar |
| **Hocuspocus o y-websocket propio** (Node, en un servidor de la cátedra) | Es el camino estándar de Yjs, y trae persistencia y autorización resueltas | Un servidor más para mantener (TLS, caídas, actualizaciones) |
| **y-webrtc** (entre pares) | Casi sin servidor | Igual necesita un servidor de señalización y, en redes universitarias con NAT, un TURN, que consume ancho de banda |

**Recomendación:** Supabase, para no sumar un proveedor; Hocuspocus si la cátedra tiene dónde alojarlo.
Antes de decidir hay que revisar las cuotas de Supabase Realtime del plan contratado.

El aislamiento COOP/COEP del Modo A (SPEC §3.2) no bloquea WebSockets, así que no hay conflicto.

### 2.3 Persistencia del documento compartido

- **En el servidor:** una tabla en Postgres con el estado de Yjs (instantáneas más las actualizaciones
  nuevas, compactadas cada tanto).
- **En el navegador:** `y-indexeddb`, para seguir trabajando sin conexión y reconciliar al volver.
- **A decidir:** choca con el almacén actual de proyectos en IndexedDB (`src/app/storage.ts`). Un
  proyecto compartido pasa a vivir en Yjs, o se mantienen las dos copias.

### 2.4 Identidad y permisos

- Supabase Auth, ya previsto en el plan remoto (`banco-ejercicios.md` §8.5).
- Una sala por proyecto, con acceso por enlace con token o por pertenencia a un curso (RLS).
- En Supabase, la autorización de Realtime sobre los canales.
- La sesión queda fuera del alcance del código del alumno, como ya anota el plan en §8.4.

### 2.5 Presencia

Cursores y nombres de los demás: vienen con Yjs (`awareness`) por el mismo canal. No necesitan
infraestructura aparte.

## 3. Lo que cambia en hijitus

- **Seguridad (SPEC §5).** El código que escribe otra persona no es confiable. Un proyecto compartido se
  ejecuta siempre aislado, en el iframe con origen opaco (`src/runtime/sandbox.ts`), como hoy los archivos
  que llegan de afuera. Hay que actualizar SPEC §5.
- **Deshacer.** Hoy el historial de CodeMirror es el único deshacer. Con varias personas, cada una tiene
  que deshacer solo lo suyo, así que pasa a `Y.UndoManager`. Es un desvío de la spec y hay que anotarlo.
- **Formatear con ruff.** Hoy reemplaza el archivo entero, y eso pisaría lo que otro escribe al mismo
  tiempo. Hay que aplicarlo como un cambio mínimo; la función que lo reduce ya existe (`minimalChange`, en
  `src/sync/print.ts`).
- **Ejecución y depuración.** Cada persona ejecuta en su propio navegador, sin ejecución en el servidor.
  Las ediciones remotas durante una sesión de depuración ya se trasladan como si fueran locales
  (`Runner.noteChanges` y `toCurrent`). Compartir lo que muestra la consola sería un agregado opcional.
- **Spec.** Hay que sacar la colaboración de lo que queda afuera (SPEC §0) y escribir su sección.

## 4. Lo mínimo para empezar

1. Elegir el servidor de retransmisión (§2.2).
2. Yjs con `y-codemirror.next` en un solo archivo, con salas por enlace y sin cuentas.
3. Persistencia en el servidor (§2.3).
4. Ejecución siempre aislada para los proyectos compartidos (§3).

Después vendrían las cuentas, los permisos por curso, la presencia y los proyectos de varios archivos.
