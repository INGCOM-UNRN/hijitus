# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.
Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/);
versiones según [SemVer](https://semver.org/lang/es/) (ver AGENTS.md, «Versiones y lanzamientos»).

## [Sin publicar]

### Eliminado

- **apunte**: quitados los botones «Ver en bloques» y «Memoria» (y el diálogo de bloques de solo lectura) de los ejemplos ejecutables del Apunte para simplificar la barra de acciones

### Corregido

- **editor**: formatear un programa que ya estaba formateado avisa «Sin cambios: el programa ya estaba formateado.» en lugar de dejar la barra de estado en «Formateando…»

### Agregado

- **apunte**: botón «Exportar .md» en el cajón de Notas del Apunte para descargar todas las notas personales y pasajes resaltados en Markdown ordenado por capítulo

- **apunte**: marcadores de capítulos favoritos (☆/★ y cajón «Marcadores») en la barra del panel Apunte, persistidos en IndexedDB

- **apunte**: resaltado de pasajes y notas personales en el panel Apunte («Resaltar / Nota» y cajón «Notas»), persistidos en IndexedDB con soporte de contraste AA en tema claro y oscuro

- **pruebas**: editor visual en tabla («Vista tabla» junto a «Editar pruebas») para crear, editar y borrar casos de prueba propios (E/S y funciones) generando `pruebas.yaml` válido sin escribir YAML a mano

- **pruebas**: botones «Correr solo este» y «Depurar este caso» en cada caso visible del panel Pruebas para re-ejecutar un caso puntual o depurarlo con su entrada/llamada precargada

- **lienzo**: botones «Exportar PNG» y «Exportar SVG» en la barra del panel Lienzo para descargar el dibujo actual (incluyendo fondo y cursores de `turtle`)

- **runtime**: botón «Reiniciar Python» (en el menú `⋯` de la terminal y en Ejecutar) para reciclar el intérprete y limpiar las variables del REPL promoviendo el Worker de reserva, junto con el indicador de estado del Worker principal y de reserva en la barra de la terminal

- **editor**: correcciones rápidas con `Ctrl+.` (y desde el aviso al pasar el cursor) para agregar `:` faltante, cambiar `=` por `==` en condiciones, cerrar delimitadores abiertos y renombrar builtins sombreados en todo su ámbito

- **editor**: avisos estáticos suaves (silenciables desde Configuración) en texto y bloques para variables sin usar, código inalcanzable tras `return`/`break`/`continue`/`raise` y nombres que ocultan funciones incorporadas de Python

- **seguridad**: Content-Security-Policy estricta sin `'unsafe-inline'` en `script-src` para la página principal (vía `<meta>`, Service Worker y `hijitus-serve`) y para el iframe aislado (`public/hijitus-sandbox.js`)

- **archivos**: la pestaña del archivo muestra ● (con texto accesible «sin guardar») mientras hay cambios pendientes de guardarse en el navegador

- **archivos**: papelera de 30 días (Archivo › Papelera… y en Proyectos): los archivos y proyectos eliminados se pueden restaurar con su texto, historial y layout, y se purgan solos pasados 30 días

- **archivos**: Buscar en el proyecto (Ctrl+Shift+F): busca en todos los archivos del proyecto, incluso los de pestaña cerrada, y un clic abre el archivo en esa línea

- **archivos**: Nuevo archivo permite elegir punto de partida: vacío, con `main()`, con `lienzo` o con `turtle`

- **archivos**: arrastrar archivos `.py` sobre la ventana los agrega al proyecto como externos, y arrastrar un `.zip` de proyecto lo abre como proyecto nuevo (con sus pruebas y entradas guardadas)

- **archivos**: botón «Duplicar» en el diálogo de Proyectos para copiar un proyecto entero (archivos, layouts, pruebas y entradas) con claves nuevas y sin marca de guía

- **interfaz**: los paneles vacíos (Variables, Lienzo, Consigna, Pruebas y Esquema) muestran un texto corto con su acción correspondiente y desaparecen en cuanto hay contenido

- **paneles**: cerrar o mover un panel, cambiar de perfil o restablecer los paneles muestra un aviso «Deshacer» que devuelve la disposición y los paneles cerrados exactos de antes

- **interfaz**: todos los botones con atajo derivan su `title` («Acción (Atajo)») y `aria-keyshortcuts` del modelo de menús, y Depurar paso a paso suma el atajo Ctrl+F5

- **interfaz**: los errores inesperados de la interfaz (`error` y `unhandledrejection`) se muestran en la barra de estado y en Avisos con «Copiar detalles» (versión, navegador, modo y pila, sin el código del alumno)

- **interfaz**: aviso discreto «hijitus se actualizó a X.Y.Z · Qué cambió» una sola vez al cambiar de versión, con las secciones del CHANGELOG renderizadas en un diálogo

- **archivos**: Abrir rápido (Ctrl+P): filtra los archivos del proyecto y los proyectos recientes sin tildes ni mayúsculas, y escribir `>` pasa a la paleta de comandos

- **archivos**: el explorador tiene borde arrastrable (con mouse y teclado, guardado en el navegador), menú contextual por archivo (Renombrar, Duplicar, Descargar y Eliminar), marcas de ejercicio de la guía (○ ◐ ✔ ✉) y marca del archivo en ejecución

- **interfaz**: insignias en la barra de actividad: Terminal avisa con ⌨ si espera entrada o un punto si llegó salida tapada, Pruebas muestra el resultado («3/5» o ✖) y Consigna marca si cambió al actualizarla

- **interfaz**: F6 y Shift+F6 recorren las regiones visibles de la página (menús, herramientas, barra de actividad, explorador, grupos de paneles y barra de estado) recordando el foco de cada una

- **interfaz**: atajos de teclado para el explorador y la terminal: Ctrl+B (mostrar u ocultar explorador), Ctrl+Shift+E (foco en archivos del explorador) y Ctrl+J (mostrar u ocultar terminal)

- **terminal**: la barra de la terminal queda en una sola fila desde 320 px con Entrada precargada, Limpiar y un menú «⋯» para Repetir con la misma entrada, Copiar salida y Descargar .txt

- **paneles**: cuando las pestañas de un grupo no entran, la cabecera muestra un botón «⌄» con el menú de las ocultas, y al activar una pestaña la barra se desplaza para mostrarla

- **interfaz**: el título de la pestaña muestra el archivo, el proyecto y el estado (▶ ejecutando, ⏸ en pausa, ⌨ esperando entrada, ● sin guardar), y el ícono marca con un punto si un `input()` espera en segundo plano

- **interfaz**: en pantallas angostas (un teléfono) se ve un panel por vez, con la barra de paneles abajo; ejecutar pasa a la terminal y una pausa del depurador vuelve al código
- **paneles**: maximizar un panel con doble clic en su pestaña, con el botón ⤢ o con Ctrl+Alt+M, y volver igual (o con Escape) a la disposición de antes
- **interfaz**: la barra de estado tiene lugares fijos: el estado de los bloques (con los borradores y el error de sintaxis, que llevan a su línea), la línea y la columna del cursor, la sangría, el modo y la versión; y Editar › Ir a la línea… (Ctrl+G)
- **interfaz**: barra de actividad a la izquierda, como la de VS Code: el explorador de archivos y los proyectos son un botón cada uno, cada panel tiene el suyo para abrirlo, cerrarlo o traerlo al frente, y abajo está la configuración
- **paneles**: los paneles se pueden cerrar con la × de su grupo o con Supr en su pestaña, y se vuelven a abrir donde estaban
- **archivos**: el archivo descargado lleva arriba un comentario con la fecha y la hora de la descarga
- **interfaz**: Ctrl+= y Ctrl+- agrandan y achican juntos el código, los bloques, la terminal y las variables (también en Preferencias), y Ver › Modo proyector deja solo código, bloques y terminal, con alto contraste
- **interfaz**: un clic en la barra de estado (o en «Avisos») muestra los últimos 20 avisos con su hora; los errores quedan aunque otro aviso los tape
- **menús**: paleta de comandos (Ctrl+Shift+P o F1): buscar y ejecutar cualquier acción de los menús con el teclado
- **ayuda**: Ayuda › Atajos de teclado se abre con Ctrl+? y lista los atajos de cada menú, siempre al día con los menús
- **archivos**: al volver a un archivo, o al recargar la página, el cursor, la selección y el desplazamiento del texto quedan donde estaban
- **consigna**: un bloque ```` ```entrada ```` de la consigna tiene el botón «Usar como entrada precargada», que activa la entrada precargada con ese ejemplo
- **pruebas**: Ctrl+Shift+Enter corre Probar casos, y el pie de la página dice cuántos pasaron («✔ 4/4 casos»); un clic lleva a la pestaña Pruebas
- **pruebas**: en un caso que falla, las salidas muestran los espacios, las tabulaciones y los fines de línea (`·`, `→`, `↵`), y la marca empieza en la primera diferencia que cuenta según cómo se compara (un espacio al final de una línea no cuenta al comparar por líneas)
- **ui**: perfiles de disposición de ventanas en el menú «Ver» y con `Alt+1`–`Alt+5` (Inicial, Estudiar con el apunte, Practicar ejercicios, Depurar paso a paso, Solo código y terminal) para alternar rápido entre modos de trabajo
- **apunte**: panel «Apunte» en el dock con el apunte del curso (contrato versionado `apunte-v1`), navegación por capítulos y secciones, búsqueda, glosario, modo lectura a pantalla completa, enlaces `#apunte=`, caché offline en el Service Worker, ejecución efímera/paso a paso/memoria/bloques de solo lectura/al editor en el proyecto «Apunte» y ejercicios con soluciones progresivas (`○` → `◐`) y comparación con diff
- **bloques**: `class` tiene bloque propio, con sus métodos y atributos; `self.x` y `p.nombre` también, como valor y como destino de una asignación
- **depurador**: «Paso atrás» (Ctrl+Shift+F10) vuelve a mostrar las pausas anteriores de la sesión, hasta 500, con su línea y sus variables; es solo la vista: el programa no retrocede, y lo dice
- **ejecución**: un programa puede importar otros archivos `.py` del proyecto (`import util`); el depurador entra en ellos y cambia de pestaña, los breakpoints de esos archivos pausan, los errores muestran el archivo correcto, Probar casos los usa y la entrega los incluye
- **terminal**: las salidas largas ya no traban la página (100.000 líneas en menos de un segundo); al subir durante la salida la terminal deja de saltar al final, y «Ir al final» la retoma
- **ejecución**: «Repetir con la misma entrada» (Ctrl+Shift+F5) vuelve a ejecutar respondiendo solos los `input()` como la última vez; y entradas guardadas con nombre por archivo para la entrada precargada, que viajan en el zip del proyecto
- **depurador**: en una pausa, las variables de la sentencia actual muestran su valor en globos sobre sus bloques
- **depurador**: breakpoints con condición (botón derecho en el margen o en el bloque), que pausan solo cuando la condición es verdadera; y «Ejecutar hasta el cursor» (Ctrl+F10)
- **depurador**: expresiones vigiladas arriba del inspector. Se evalúan en cada pausa, se guardan por archivo y no aceptan llamadas a funciones, para no cambiar el programa
- **ejecución**: al cumplirse el límite de tiempo, la consola pregunta durante unos segundos si seguir esperando antes de cortar; «Seguir esperando» duplica el límite de esa ejecución
- **depurador**: en una pausa, pasar el mouse por un nombre del texto muestra su valor en la función donde está ligado (o el global)
- **depurador**: las cabeceras de la pila en el inspector («En f() · línea 7») llevan a esa línea del texto y marcan el bloque de la llamada
- **depurador**: en una pausa, el botón «Ir a la línea actual» (Alt+F5) vuelve a mostrar la línea y el bloque donde está detenido el programa
- **depurador**: F9 pone o quita el breakpoint de la línea del cursor en el texto, o del bloque seleccionado en el lienzo; también en Ejecutar › Poner o quitar breakpoint
- **depurador**: en cada paso, el inspector marca las variables nuevas («nueva») y las que cambiaron («cambió», con el valor anterior en el tooltip), también cuando una lista cambia a través de otra variable
- **ui**: Ver › Preferencias… (Ctrl+,) reúne el tema (que ahora puede seguir al del sistema), la entrada precargada, la vista de memoria y el límite de tiempo, y suma la sangría de los archivos nuevos y si la terminal se limpia al ejecutar; las preferencias se pueden exportar a un archivo e importar
- **ui**: aviso antes de cerrar o recargar la pestaña si hay una ejecución en curso o un guardado pendiente
- **bloques**: ayuda emergente (tooltip) con sintaxis Python y ejemplo corto en todos los bloques `py_*` de la paleta
- **pruebas**: en Pruebas se destaca el primer caso fallido y se marca la diferencia de salida desde el primer carácter distinto
- **ui**: panel «Historial» con las versiones guardadas (hasta 50), diferencias por líneas contra el código actual y restauración deshacible
- **bloques**: Archivo › Exportar bloques como SVG y PNG (incluye todas las pilas con el tema actual)
- **terminal**: `Shift+Enter` en el editor envía la selección o la sentencia del cursor a la terminal `>>>`
- **terminal**: el historial de la terminal se guarda por proyecto y `Ctrl+R` busca hacia atrás
- **terminal**: cada ejecución empieza con un separador tenue (`Ejecución N · HH:MM`) con `role="separator"`
- **terminal**: botones «Copiar salida» (solo `stdout`/`stderr` de la última ejecución) y «Descargar .txt» en la barra de la terminal
- **terminal**: en errores y tracebacks de `<alumno>`, las referencias a líneas son enlaces que llevan al editor y al bloque (incluso tras editar)
- **terminal**: al esperar `input()`, la pestaña «Terminal» y la barra de estado lo indican y enfocan el campo de entrada
- **terminal**: al terminar una ejecución, la barra de estado informa el tiempo activo (`Terminó en X,Y s`) sin contar esperas de `input()`, `sleep` ni pausas
- **bloques**: «Extraer a una función…» en el menú de una sentencia: crea el `def` con los parámetros y el `return` que hacen falta, y deja la llamada en su lugar
- **ui**: panel «Esquema» con las funciones del programa (anidadas) y el código principal; un clic lleva al texto y al bloque
- **bloques**: doble clic (o Enter) en un hueco vacío abre un campo para escribir la expresión, que se convierte en bloques; si no es una expresión válida, lo dice y no cambia nada
- **bloques**: «Envolver en…» en el menú de una sentencia la pone (con las que siguen) dentro de un if, for, while, def o try, con el hueco listo para completar
- **bloques**: «Quitar el if (conservar el cuerpo)», y lo mismo para for, while y try sin except
- **bloques**: al mover el cursor del texto a una sentencia que no se ve en el lienzo, el lienzo se desplaza hasta su bloque (sin zoom)
- **bloques**: Ver › «Enfocar la función actual» colapsa todo menos la función del cursor; «Expandir todo» lo abre
- **bloques**: un buscador arriba de la paleta («lista», «mientras», «append»…); Enter agrega el primer bloque
- **bloques**: la categoría «Recientes» con los últimos ocho bloques usados
- **bloques**: bloques preparados en la paleta: `for x in range(___)`, `print(___)` y `x = int(input("…"))`
- **ui**: pantallas chicas: la barra de herramientas pasa a solo íconos cuando no entra con las etiquetas y fluye en varias filas; la barra de menús, los menús y el pie no se salen de la pantalla; botones de 40 px en pantallas táctiles
- **bloques**: en tablets, mantener apretado un bloque abre su menú sin seleccionar texto, y el doble toque en los botones ya no agranda la página
- **bloques**: el lienzo se usa con el teclado en español: Ctrl+Alt+B pasa del texto al bloque de la línea y de vuelta, los lectores de pantalla leen los bloques en español y Ayuda › Atajos de teclado lista los del lienzo
- **datos**: Ayuda › Borrar todos mis datos borra los proyectos, el historial y las preferencias de este navegador, con confirmación; la ayuda explica qué se guarda y dónde
- **datos**: Ayuda › Tus datos en este navegador dice si el navegador garantiza que no borra los proyectos y cuánto espacio usan; el permiso se pide una sola vez, después del primer guardado
- **bloques**: listas por comprensión (`[x * 2 for x in xs if x]`), cualquier método (`s.lower()`, `lista.remove(x)`, `t.forward(10)`) y f-strings con cualquier expresión en sus campos (`f"{len(xs)} notas"`) tienen bloque propio
- **bloques**: al editar el texto, el bloque que cambió destella un instante (con `prefers-reduced-motion`, una marca fija sin animación)
- **bloques**: el tooltip de un bloque opaco dice por qué ese código no tiene bloque («`lambda` no tiene bloque»)
- **editor**: Ctrl+Shift+/ (o Ctrl+Alt+D) convierte las sentencias seleccionadas en borrador y las vuelve a código, también desde Editar › Convertir en borrador o volver; el bloque conserva su lugar en el lienzo
- **editor**: Alt+↑/↓ en la cabecera de un `if`, `for`, `while`, `def` o `try` mueve la sentencia con su cuerpo (re-sangrada si sale de un bloque) y Alt+Shift+↓ la duplica; los breakpoints la acompañan
- **editor**: Tab y Shift+Tab saltan al hueco `___` siguiente o anterior, en el texto y en el lienzo
- **editor**: el código pegado en una línea vacía queda al nivel de esa línea y con la sangría del archivo, aunque venga con tabs
- **editor**: guías de sangría en los dos temas; si el archivo mezcla tabulaciones y espacios, la barra de estado lo avisa y ofrece convertir todo a la sangría del archivo con un clic
- **editor**: plegar una función (o un `if`, `for`…) en el texto colapsa su bloque, y colapsar el bloque la pliega en el texto
- **editor**: F12 o Ctrl+clic sobre un nombre lleva a su definición en su ámbito (la variable local antes que la global), en el texto y en los bloques; F12 también funciona sobre un bloque de variable
- **editor**: con el cursor sobre una variable se resaltan sus apariciones en el mismo ámbito, en el texto y en los bloques, y no las del mismo nombre en otra función
- **editor**: F2 sobre una variable la renombra en su ámbito, como el menú del bloque; si el nombre nuevo ya existe, pide confirmación
- **ui**: Ayuda › Atajos de teclado agrupa los atajos por categoría (ejecutar y depurar, archivos, edición del texto, bloques, paneles, terminal) y muestra cada tecla como una tecla

### Cambiado

- **interfaz**: toda la configuración del entorno está en Ver › Configuración… (Ctrl+,), ordenada en Apariencia, Editor y Ejecución; el límite de tiempo y el tema salen de la barra de herramientas, y el modo de ejecución pasa a la barra de estado

### Corregido

- **paneles**: si se mueven todos los paneles de abajo (o de cualquier lugar) a otro grupo, los que quedan ocupan el espacio libre
- **accesibilidad**: el área del código tiene nombre para el lector de pantalla
- **apunte**: mientras se descarga una página, el panel muestra que está cargando, y el apunte se carga también al abrir su pestaña con el teclado
- **terminal**: todos los botones del panel (Ir al final, Repetir, Copiar salida, Descargar, Guardar…) tienen la misma apariencia; antes algunos se veían como botones del sistema
- **bloques**: editar un bloque de una función con docstring ya no borra la línea en blanco que lo separaba del cuerpo
- **ejecución**: el tiempo de ejecución a veces contaba la espera de un `input()` que venía después de un `time.sleep`
- **depurador**: en un programa largo, el bloque de la sentencia pausada queda a la vista (antes el lienzo se centraba en la pila entera y podía dejarlo afuera)
- **ui**: cerrar un diálogo con Escape y abrir otro enseguida ya no deja el segundo sin efecto (por ejemplo, «Guardar» no guardaba)
- **editor**: Enter después de `:` sangra con la sangría del archivo (cuatro espacios si no hay otra), igual que el código que generan los bloques; antes ponía dos espacios
- **bloques**: un cambio en el lienzo que llegaba justo después de reemplazar el texto (por ejemplo, soltar un bloque y enseguida cargar otro programa) ya no rompe el texto: manda el texto y el cambio del lienzo se descarta
- **bloques**: renombrar una variable desde el menú del bloque ahora también actualiza los bloques (antes cambiaba solo el texto), y usa el diálogo de la aplicación en lugar del del navegador
- **ejecución**: en Safari, un archivo externo corre sin entrada interactiva ni paso a paso, porque el navegador no aísla su iframe; el aviso ya no dice que recargar la página lo arregla, sino que se puede usar Ejecutar › Ejecutar sin aislar
- **bloques**: deshabilitar un `def` entre dos borradores ya no los funde en uno al editar otro bloque
- **bloques**: deshabilitar una sentencia con un string de varias líneas ya no deja una línea sin el prefijo de borrador (el archivo quedaba con un error de sintaxis)
- **bloques**: intercambiar dos sentencias idénticas, o deshacer una copia, ya no deja líneas del texto apuntando al bloque equivocado (breakpoints y resaltado del depurador)

## [0.2.0] - 2026-12-10

Primera versión con SemVer (la anterior, `2027-A.0`, pasa a ser la 0.1.0).

### Agregado

- **ui**: interfaz estilo IDE con menús, barra de herramientas y terminal `>>>` que trabaja con las variables del programa, como IDLE (`86d9711`, `fc9e2e3`)
- **paneles**: paneles reorganizables que se superponen como pestañas, con la disposición recordada (`23e6574`)
- **ui**: enlaces con el programa y la consigna en la URL, y visor de consignas en Markdown, también por dirección (`ca777df`, `29de674`)
- **proyectos**: proyectos con varios archivos en pestañas, con su panel de archivos, descarga en zip y pestañas que se cierran sin borrar el archivo (`eca0d2a`, `59b5ba3`, `b32fd01`)
- **banco**: ejercicios y guías de un banco de deckard: abrir un ejercicio en su archivo con pistas progresivas, y la pestaña Guía con el avance (`23380cb`, `b6ac4ae`)
- **casos**: Probar casos con la semántica de deckard-python, incluidas las pruebas de verificación, que dicen si pasa sin mostrar los datos (`ee40890`, `974a7e8`)
- **pruebas**: pruebas propias en YAML en el panel Pruebas (opcionales), de entrada y salida o de funciones, con pruebas opacas y mensajes para cuando sale bien y mal; también las que trae la ficha del ejercicio (`7c9657c`, `c7484d3`)
- **entrega**: Entregar la guía arma el zip para la tarea del campus, que corrige dredd (`91c403d`)
- **runtime**: errores explicados en español con friendly-traceback (una sugerencia y la causa, con los nombres y valores del programa), y `snoop` para ver cada línea que corre una función (`927601f`)
- **terminal**: botón para activar la entrada precargada en cualquier modo; en el Modo C explica cómo pasar al Modo A (`3c16f98`)
- **debug**: el texto y los bloques se pueden editar durante la depuración, y los breakpoints cambiados en pausa o con el programa corriendo rigen en la ejecución en curso (`dd909e6`, `4e9a403`, `3f1f280`)
- **debug**: botones con ícono para el control del depurador (`f518e7b`)
- **blocks**: bloque propio para el punto de entrada `if __name__ == "__main__":` (`835284d`)
- **ui**: la versión en la barra de estado y en Acerca de hijitus (`af1b0d2`)
- **ui**: logo de Ingeniería en Computación a la izquierda de las barras (`43629fd`)

### Corregido

- **proyectos**: Aceptar no creaba archivos ni proyectos en Firefox (`81bf363`)
- **sync**: las llamadas de lienzo y turtle con argumentos por nombre usan su bloque (`988942a`)
- **editor**: marcar un bloque desde el texto ya no le saca el foco al editor (`1e469ec`)
- **ui**: el aviso de aislamiento sale una sola vez, Restablecer los paneles está en Ayuda y la vista ocupa todo el alto (`7ac35ac`)

### Documentación

- **versiones**: versiones SemVer y disciplina de lanzamiento en AGENTS.md (`f87271e`)
- **banco**: integración con el banco de ejercicios: guías como cursos, casos, entrega por zip y corrección con dredd (`docs/banco-ejercicios.md`)

### Mantenimiento

- publicación en GitHub Pages bajo `/hijitus/`, con la versión del tag en el sitio (`48f2efa`, `2ab54a2`)

### Problemas conocidos

- En WebKit (Safari), seis pruebas de punta a punta fallan en el CI: la edición de un bloque opaco, el error de sintaxis persistente, el servidor local en Modo A, los archivos externos aislados, abrir un `.md` y el Service Worker. Chrome y Firefox pasan completas.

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
