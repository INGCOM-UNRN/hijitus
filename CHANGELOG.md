# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.
Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/);
versiones según [SemVer](https://semver.org/lang/es/) (ver AGENTS.md, «Versiones y lanzamientos»).

## [Sin publicar]

### Agregado

- **ui**: la versión en la barra de estado y en Acerca de hijitus (`af1b0d2`)
- **runtime**: errores explicados con friendly-traceback en español y snoop (`927601f`)
- **pruebas**: pruebas propias en Firefox, paneles con la pestaña Pruebas y documentación (`c7484d3`)
- **pruebas**: pruebas propias en YAML en el panel Pruebas, de E/S y de funciones (`7c9657c`)
- **terminal**: botón para activar la entrada precargada en cualquier modo (`3c16f98`)
- **proyectos**: cerrar la pestaña de un archivo sin borrarlo (`b32fd01`)
- **entrega**: Entregar la guía arma el zip para la tarea del campus (`91c403d`)
- **paneles**: paneles reorganizables que se superponen como pestañas (`23e6574`)
- **casos**: pruebas de verificación que dicen si pasa sin mostrar los datos (`974a7e8`)
- **casos**: Probar casos con la semántica y la conformidad de deckard-python (`ee40890`)
- **proyectos**: panel con los archivos del proyecto, a la izquierda del editor (`59b5ba3`)
- **guias**: guías de un banco en hijitus, con su pestaña y su proyecto (`b6ac4ae`)
- **banco**: abrir ejercicios del banco en su archivo, con pistas progresivas (`23380cb`)
- **ui**: logo de Ingeniería en Computación a la izquierda de las barras (`43629fd`)
- **proyectos**: proyectos con varios archivos independientes, en pestañas (`eca0d2a`)
- **proyectos**: modelo de proyectos con varios archivos y escritor de zip (`128b6c3`)
- **ui**: consigna por dirección, también codificada en el enlace (`29de674`)
- **ui**: enlaces con el programa y la consigna en la URL, y visor de consignas en Markdown (`ca777df`)
- **ui**: interfaz estilo IDE con menús, barra de herramientas y terminal >>> (`86d9711`)
- **runtime**: modo repl para la terminal interactiva (`fc9e2e3`)
- **blocks**: bloque propio para el punto de entrada if __name__ == "__main__" (`835284d`)
- **debug**: un breakpoint puesto con el programa corriendo lo detiene (Modo A) (`3f1f280`)
- **debug**: los breakpoints cambiados en pausa rigen en la ejecución en curso (`4e9a403`)
- **ui**: botones con ícono para el control del depurador (`f518e7b`)
- **debug**: permitir editar el texto y los bloques durante la sesión (`dd909e6`)

### Corregido

- **ui**: aviso de aislamiento una sola vez, restablecer paneles en Ayuda y vista a todo el alto (`7ac35ac`)
- **proyectos**: Aceptar no creaba archivos ni proyectos en Firefox (`81bf363`)
- **sync**: las llamadas de lienzo y turtle con argumentos por nombre usan su bloque (`988942a`)
- **editor**: no sacarle el foco al editor de texto al marcar el bloque (`1e469ec`)

### Documentación

- **versiones**: versiones SemVer y disciplina de lanzamiento en AGENTS.md; la 2027-A.0 pasa a ser la 0.1.0
- **banco**: fase 4 hecha: casos, entrega de la guía y corrección con dredd (`3070097`)
- **banco**: fase 3 hecha, con el banco completo y el apunte enlazado (`8837a77`)
- proyectos con varios archivos (§0, §6.2) y logo de la carrera (`74c30aa`)
- decisiones sobre casos ocultos, dirección de entrega e imports entre archivos (`7b0c13d`)
- proyectos con varios archivos y corrección con dredd (`0bb3faf`)
- guías de deckard como cursos y entrega por zip; la parte remota queda como plan (`3026729`)
- integración del banco con hijitus, cuentas y envío al docente (`79bbf20`)
- propuesta de banco de ejercicios de Python con deckard conectado a hijitus (`71a2ec4`)
- consigna por dirección (§5, §6.2) (`ec74a50`)
- enlaces y consignas (§5, §6.2) (`017f519`)
- interfaz estilo IDE y terminal interactiva (§4.9, §6.2) (`bc511ca`)
- bloque del punto de entrada (§1.1) (`4a89fba`)
- breakpoints con el programa corriendo (§4.4) (`f04eff9`)
- breakpoints cambiados durante la sesión (§4.4) (`758578c`)
- cómo marcar un bloque sin mover el foco (`57acca1`)
- edición durante la sesión de depuración y botones con ícono (§4.4) (`ac06064`)
- actualizar las mediciones de §6.1 y las invariantes de rendimiento (`5652332`)

### Mantenimiento

- **a11y**: contraste del panel Pruebas con el editor YAML en ambos temas (`ee795c1`)
- **guias**: esperar la guía dibujada en vez de leerla una vez (`bb954c3`)
- publicar hijitus en GitHub Pages bajo /hijitus/ (`48f2efa`)
- **corpus**: ejemplos con lienzo y turtle (`a8ceca6`)
- **incremental**: con errores de sintaxis no exigir el mismo árbol que un parseo desde cero (`e6d4936`)
- **e2e**: habilitar CORS en servidor estático para WebKit (`13efb54`)
- **bench**: medir con 40 muestras y desglosar las peores (`0b4611f`)

## [0.1.0] - 2026-12-02

Primera versión con registro de cambios; lo anterior está en el historial de git. Se publicó como
`2027-A.0`, con la política de versiones anterior: es el mismo commit, ahora con el tag `v0.1.0`.

### Agregado

- **editor**: avisar cuando el alumno escribe ___ a mano (`925ff0d`)
- **runtime**: límite del watchdog por sesión y heurística de memoria (`9c04d88`)
- **runtime**: agregar un módulo turtle compatible sobre el lienzo (`5c33057`)
- **devserver**: simular ancho de banda y latencia, y comprimir con gzip (`057e378`)
- **app**: mostrar los valores intermedios en el panel de variables (`64a9c8b`)
- **runtime**: calcular valores intermedios de la sentencia al pausar (`cc8f3ea`)
- **sync**: dar bloque propio a try/except/else/finally (`f09ad92`)
- **sync**: dar bloque a los valores por defecto de los parámetros (`973cdd3`)
- **sync**: dar bloque propio al operador ternario (`86084ec`)
- **app**: mostrar el lienzo y dar bloques a sus primitivas (`1fe74d8`)
- **runtime**: agregar el módulo lienzo y esperar() sin espera activa (`0177f87`)
- **app**: agregar la vista de memoria estilo Python Tutor (`9a2bf99`)
- **app**: formatear el programa con ruff format en WASM, a pedido (`e5cb044`)
- **blocks**: mostrar y editar el código de los bloques opacos con resaltado (`ad5262f`)
- **sync**: dar bloque propio a las f-strings con campos simples (`b4e730e`)
- **app**: sincronizar a mano los programas de más de 1000 líneas (`4d5aa53`)
- **app**: podar el historial más viejo si se llena el espacio del navegador (`ae34490`)
- **app**: resaltar solo la cabecera de una sentencia compuesta al depurar (`f81f060`)
- **app**: agregar un tema oscuro con contraste AA (`728ee96`)
- **app**: poner breakpoints desde el menú contextual del bloque (`388540c`)
- **runtime**: pausar ante excepciones que nadie atrapa al depurar (`c4270dc`)
- **app**: ejecutar aislados los archivos abiertos desde afuera (`dfbb169`)
- **runtime**: ejecutar en un iframe con origen opaco para entregas de terceros (`9e4bddd`)
- **runtime**: bloquear importaciones del entorno y cortar RUN a los 10 s (`bd7389c`)
- **sw**: aislar la página en hostings estáticos y cachear Pyodide (`3e678f5`)
- **sync**: detectar errores de sangría que Tree-sitter no marca (`29bd014`)
- **runtime**: agregar la variante JSPI (modo J) en evaluación (`b441594`)
- **app**: elegir el modo de ejecución según el entorno (`2360d07`)
- **runtime**: agregar los modos B (Service Worker) y C (entrada precargada) (`2296d8f`)
- **app**: ejecutar y depurar desde la interfaz (`ec3f3d2`)
- **runtime**: agregar mapa de posiciones y catálogo de errores en español (`b53a505`)
- **runtime**: ejecutar y depurar en Pyodide con sys.monitoring y Atomics (`c2318b4`)
- **app**: abrir y descargar el programa como .py (`a9df2ea`)
- **app**: guardar texto, historial y layout en IndexedDB (`3cbb10a`)
- **app**: mostrar borradores y variables por ámbito en la vista (`42f70c9`)
- **sync**: derivar variables y alcance del código (`7a61665`)
- **sync**: representar borradores como líneas '# [borrador]' (`484d5b2`)
- **app**: conectar CodeMirror y Blockly en la página prototipo (`a3e45b1`)
- **blocks**: agregar set de bloques propio y conversión modelo ⇄ Blockly (`b69eb20`)
- **sync**: imprimir el workspace reutilizando el texto fuente (`d6ed8be`)
- **sync**: agregar reconciliación de IDs estables y parches por sentencia (`cbe1351`)
- **sync**: agregar traductor texto ↔ bloques sobre Tree-sitter (`5859dc6`)

### Cambiado

- **sync**: usar allStmts y WeakMap para avisos y breakpoints (`b06f5d9`)
- **editor**: reparsear con Lezer reutilizando el árbol en cada edición (`614adb7`)
- **app**: acelerar la sincronización en ambos sentidos (`f46fe33`)
- **blocks**: claves de redibujo por texto y parche de campos en el lugar (`b867b24`)
- **sync**: parseo incremental, memo de la conversión y lint con filtro previo (`581fcb2`)
- **blocks**: redibujar solo las sentencias que cambiaron (`0a994a9`)

### Corregido

- **sync**: respetar la unidad de sangría del archivo al regenerar (`45b2be1`)
- **sync**: no tomar del caché de conversión una sentencia con errores (`a47297a`)
- **sync**: liberar los árboles de Tree-sitter de los parseos auxiliares (`0735389`)
- **runtime**: permitir el origen del IDE en worker-src del iframe aislado (`cadfad7`)
- **blocks**: calcular aparte la clave de redibujo de los borradores (`ba8051f`)
- **runtime**: pausar una vez por sentencia en las sentencias multilínea (`e9d53b3`)
- **app**: resaltar la línea que se ejecuta en cláusulas y bloques opacos (`dd0e8af`)
- **blocks**: dar contraste AA al texto de los bloques (`243f288`)
- **runtime**: evitar un KeyboardInterrupt tardío al detener en pausa (`00006d0`)
- **app**: no incluir el gancho de pruebas en el build de producción (`686a985`)
- **sync**: evitar la variante con '(' de la divergencia de tree-sitter (`b764948`)
- **sync**: separar el nombre de una variable del ID de bloque (`a7e547b`)

### Documentación

- documentar el aviso de identificador reservado (`ca56f9f`)
- documentar el ajuste del parser de Lezer y las nuevas mediciones (`0d8b1c1`)
- **plan**: Features para futuros releases (`ee4da66`)
- documentar turtle, el watchdog por sesión y la heurística de memoria (`42501da`)
- documentar el corpus sintético y la unidad de sangría (`a382d2f`)
- documentar los navegadores de prueba, el benchmark y las invariantes de rendimiento (`28f9f48`)
- documentar las construcciones de v2 y los valores intermedios (`171295e`)
- documentar los bloques opacos con resaltado, el formateador, la vista de memoria y el lienzo (`3e83ab4`)
- actualizar el estado de las trazas del depurador (`bc33b3f`)
- documentar accesibilidad, trazas del depurador y estado de §6.3 (`9a2ec7c`)
- documentar el servidor local con uv (`04af931`)
- documentar el aislamiento, el Service Worker y la conformidad de parsers (`db3b65a`)
- documentar los resultados de los prototipos de F0 (`b179240`)
- documentar el runtime y la depuración (`72788db`)
- documentar la persistencia local (`bb54f88`)
- documentar el alcance de variables (`c73e616`)
- agregar README con estado, uso, tests y estructura (`99c10d9`)
- documentar la vista, los comandos de e2e y el pendiente de rendimiento (`87e878b`)
- **bugs**: reportar divergencia de tree-sitter-python con tuplas y '[' (`33779b7`)
- documentar comandos y estructura del núcleo de sincronización (`53bf1d3`)
- agregar guía para agentes con arquitectura e invariantes (`61cc6c3`)
- agregar especificación del IDE bidireccional Python ↔ bloques (`8fb4de6`)

### Mantenimiento

- **bench**: mostrar las muestras de cada métrica con --profile (`4d6be3a`)
- agregar un corpus sintético de 300 programas (`eca7bbb`)
- agregar el benchmark de SPEC §6.1 y documentar los resultados (`38aeb24`)
- **e2e**: correr la suite en Chrome, Firefox y WebKit (`7c880d7`)
- **e2e**: probar el lienzo en los modos A, B y J y en la interfaz (`e393237`)
- **e2e**: llevar las trazas de referencia del depurador a 51 programas (`14af6f6`)
- ampliar el corpus de round-trip con 31 ejercicios típicos de primer año (`6a1508f`)
- **e2e**: agregar trazas de referencia del depurador (`d43ed51`)
- correr tipos, build, pruebas unitarias, del servidor y e2e (`66ba431`)
- **e2e**: auditar contraste con axe-core y la navegación por teclado (`a2b108b`)
- **e2e**: probar el build servido por hijitus-serve (`e579a1c`)
- agregar un servidor local en Python gestionado con uv (`2c203aa`)
- **e2e**: probar que un programa externo no llega a IndexedDB ni a la red (`cc2f7b5`)
- habilitar CORS en el servidor de desarrollo para el iframe aislado (`06ede9b`)
- **e2e**: probar el build en un servidor estático sin COOP/COEP (`87a8b6c`)
- agregar la prueba de conformidad Tree-sitter vs. CPython (`1cd0ab0`)
- **e2e**: probar los modos B y C sin aislamiento entre orígenes (`ce2d914`)
- servir Pyodide y medios de Blockly desde el mismo origen con COOP/COEP (`3516b65`)
- excluir las pruebas e2e de la suite unitaria (`4408991`)
- **e2e**: agregar pruebas de punta a punta en Chrome sin interfaz (`3deac5f`)
- agregar CodeMirror, campo multilínea de Blockly y Playwright (`eadffcb`)
- **sync**: agregar corpus de round-trip y pruebas basadas en propiedades (`d90a1a5`)
- configurar proyecto TypeScript con Vitest y dependencias de sincronización (`c972514`)
