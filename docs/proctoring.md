# Proctoring en hijitus: análisis de viabilidad

Estado: **análisis**. Evalúa qué formas de supervisar una evaluación son posibles dentro de hijitus, con
qué garantías, a qué costo y con qué riesgos. Termina con una recomendación.

## 1. Qué se entiende por proctoring

Un conjunto de medidas para que una evaluación refleje el trabajo de quien la rinde:

| Medida | Qué busca |
| :- | :- |
| Identidad | Que quien rinde sea quien dice ser |
| Entorno bloqueado | Que no se usen otros programas, sitios ni archivos |
| Monitoreo de la actividad | Detectar cambios de pestaña, pegados, salidas de pantalla completa |
| Monitoreo audiovisual | Cámara, micrófono o pantalla compartida, en vivo o grabados |
| Análisis posterior | Similitud entre entregas, coherencia del proceso, preguntas al alumno |

## 2. Las restricciones de hijitus

- **Todo corre en el navegador del alumno.** El sitio es estático (GitHub Pages) y no hay servidor hasta
  R4 (`ROADMAP.md`; plan en docs/banco-ejercicios.md §8). Cualquier control implementado en la página lo
  puede desactivar quien controla el navegador: con las herramientas de desarrollo, con una extensión o
  sirviendo una copia modificada del sitio. **Un control del lado del cliente es una señal, no una
  garantía.**
- **El código del alumno corre en la misma página.** Pyodide corre en un Worker del mismo origen, con
  acceso a IndexedDB (docs/banco-ejercicios.md §8.4). Un programa puede leer o alterar lo que la página
  registre, salvo que se ejecute aislado (SPEC §5).
- **Sin servidor no hay dónde mandar evidencia en vivo.** Todo lo que se registre tiene que viajar en el
  zip de la entrega, que arma y sube el propio alumno.
- **COOP/COEP** (SPEC §3.2): cualquier recurso de otro origen necesita CORP o CORS. Un modelo de
  detección facial, por ejemplo, tendría que servirse desde el mismo origen.

## 3. Qué permite el navegador, y cuánto vale

| Técnica | API | Qué detecta | Cómo se evade |
| :- | :- | :- | :- |
| Pérdida de foco | `visibilitychange`, `blur` | Cambio de pestaña o de ventana | Otro dispositivo (celular, segunda computadora); una ventana flotante que no quita el foco |
| Pantalla completa | Fullscreen API | Salir de pantalla completa. No se puede forzar: requiere un gesto del usuario, y Esc la cierra siempre | Igual que el foco |
| Pegado externo | evento `paste` en CodeMirror (`EditorView.domEventHandlers`) | Texto pegado que no se copió dentro de hijitus. Se puede registrar o bloquear | Escribirlo a mano mirando otra fuente; extensiones que simulan tecleo |
| Herramientas de desarrollo | Heurísticas de tamaño o de tiempos | Poco fiable, con falsos positivos | Trivial |
| Pantalla compartida | `getDisplayMedia` | Lo que muestra la pantalla. `displaySurface` dice si se compartió el monitor entero o una ventana | Segundo monitor, otro dispositivo. Sin servidor, el video no tiene adónde ir (§4) |
| Cámara y micrófono | `getUserMedia` | Presencia, otras personas, voces | Fuera de cuadro; otro dispositivo |
| Detección facial local | Un modelo en WASM (por ejemplo MediaPipe) | Si hay una cara, si hay más de una, si se mira afuera | Pesado de cargar, impreciso, con sesgos conocidos por iluminación y tono de piel |

**Lo que ninguna técnica del navegador detecta** es justamente lo más probable hoy: un celular con un
asistente de IA al lado del teclado.

## 4. Proctoring audiovisual: no es viable aquí

- **Volumen:** grabar la cámara o la pantalla, aun en baja resolución, da decenas de MB por hora y por
  alumno. Sin servidor, tendría que ir en el zip de la entrega, que el campus limita en tamaño y que el
  docente tendría que mirar entero.
- **Supervisión en vivo:** mirar en vivo necesita un servidor de medios (WebRTC con SFU o TURN), que es
  infraestructura bastante más pesada que la de `realtime.md`.
- **Datos personales:**
  - La imagen y la voz son datos personales (Ley 25.326).
  - Usarlos para identificar a una persona entra en el terreno de los datos biométricos.
  - Hace falta el criterio de la asesoría legal de la universidad, consentimiento informado, plazos de
    retención y un responsable del tratamiento. Nada de eso existe para un sitio estático.
- **Equidad y accesibilidad:** no todos tienen cámara, buena conexión o un lugar a solas. Los falsos
  positivos recaen sobre quien ya está en desventaja. Además, compite con tecnologías de asistencia como
  los lectores de pantalla.
- **Costo pedagógico:** ansiedad, desconfianza y un incentivo a esconder el proceso en lugar de mostrarlo.

Si la cátedra necesita proctoring audiovisual, el camino es un servicio institucional integrado al campus,
con su marco legal, no construirlo dentro de hijitus.

## 5. Lo que sí es viable

### 5.1 Evaluación presencial en laboratorio (la opción más fuerte)

- **hijitus funciona sin conexión** una vez cargado.
  - El Service Worker cachea Pyodide y las ruedas (`public/hijitus-sw.js`).
  - Los casos del ejercicio se guardan en el archivo (`Ejercicio.casos`), así que «Probar casos» también
    anda sin red.
- **Red del laboratorio:** se puede limitar al sitio de hijitus y al campus, o cortar del todo después de
  cargar la página. La entrega es un zip que se sube al campus.
- **Safe Exam Browser (SEB):** Moodle ya lo integra en sus cuestionarios.
  - Restringe la navegación a una lista de sitios, en la que entraría hijitus.
  - **A verificar antes de usarlo:**
    - si el motor de SEB (WebView2 en Windows, WebKit en macOS) soporta lo que hijitus necesita: Service
      Worker, `SharedArrayBuffer` con aislamiento y WebAssembly. En WebKit hay pruebas de punta a punta que
      hoy fallan (CHANGELOG, 0.2.0);
    - si SEB permite descargar el zip y subirlo al campus.
  - En un sitio estático, hijitus no puede verificar que corre dentro de SEB: el control lo hace Moodle
    sobre sus propias páginas.

### 5.2 Un «modo examen» en hijitus: señales, no barreras

Lo activa la consigna o la guía, por ejemplo con `examen: true` en el front matter. Mientras está activo:

- **Tiempo:**
  - un reloj visible con el inicio y el límite, que salen de la consigna;
  - la entrega registra la hora real de cada evento.
- **Registro de señales** (sale de la grabadora de actividad, `docs/grabadora.md`):
  - pérdidas de foco con su duración;
  - salidas de pantalla completa;
  - pegados externos con su tamaño.
- **Restricciones opcionales:**
  - bloquear el pegado externo;
  - ocultar Abrir, Compartir y los enlaces a la página del ejercicio y al repositorio;
  - siempre ejecutar aislado, para que el programa no toque el registro.
- **Transparencia:**
  - el alumno ve un aviso claro de qué se registra;
  - el alumno ve sus propias señales antes de entregar;
  - todo viaja en el zip, listado en `resumen.md`.
- **Corrección:** dredd resume las señales por alumno en el informe del docente.

Es barato de implementar, coherente con la arquitectura y honesto sobre sus límites. Tiene que quedar
escrito que **una señal no prueba nada**: alguien que pierde el foco 30 s puede haber atendido el
teléfono. Las señales orientan una conversación, no aplican una sanción.

### 5.3 Medidas pedagógicas y de diseño de la evaluación

Son las que más pesan frente a la IA y no dependen del navegador:

- **Casos ocultos:** dredd ya corre los de `tests/ocultos/` y las pruebas ocultas de `pruebas.yaml`, que
  no se publican.
- **Similitud entre entregas:** dredd ya la calcula (Winnowing y similitud del AST, `dredd plagiarism`).
- **Variantes por alumno:** el mismo ejercicio con otros datos o requisitos. deckard no las genera hoy;
  sería un trabajo del lado del banco.
- **Defensa breve:** explicar o modificar en vivo una parte del propio código, con la reproducción de la
  grabadora como apoyo.
- **El proceso como parte de la nota:** la grabadora muestra cómo se construyó la solución, lo que
  desalienta pegar una respuesta entera.

## 6. Recomendación

| Nivel | Qué | Viabilidad | Garantía |
| :- | :- | :- | :- |
| Recomendado | Evaluación presencial en laboratorio, con red restringida o SEB, más casos ocultos, similitud en dredd y una defensa breve (§5.1, §5.3) | Alta: casi todo existe | La más alta posible |
| Complemento | Modo examen con señales y grabadora (§5.2) | Media: depende de la grabadora | Baja: señales evadibles, útiles para orientar |
| No recomendado | Cámara, micrófono o pantalla compartida dentro de hijitus (§4) | Baja sin servidor de medios | Baja frente a un segundo dispositivo, con un costo legal y de equidad alto |

**Orden sugerido:**
1. Probar hijitus dentro de SEB y en un laboratorio sin red (§5.1). Es trabajo de verificación, sin
   código nuevo.
2. Implementar la grabadora (`docs/grabadora.md`), que el modo examen necesita.
3. Implementar el modo examen (§5.2) con transparencia para el alumno.
4. Las variantes por alumno en deckard, si la cátedra las quiere.

## 7. Decisiones pendientes

| Tema | Opciones |
| :- | :- |
| Modalidad de las evaluaciones | Presencial en laboratorio, a distancia, o las dos |
| SEB | Adoptarlo para las evaluaciones con hijitus, tras verificar la compatibilidad (§5.1) |
| Pegado externo en modo examen | Registrarlo, bloquearlo, o las dos según la evaluación |
| Uso de las señales | Solo orientativo (propuesta), o con consecuencias definidas en el reglamento de la cátedra |
| Marco legal | Consulta a la asesoría de la universidad antes de cualquier captura de cámara, micrófono o pantalla |
