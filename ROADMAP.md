# Roadmap de proyecto

## En curso: el plan de mejoras

Desde la 0.2.0 se trabaja con el plan de `docs/mejoras.md`, que tiene la ficha y el estado de cada mejora.
Por ola:

- **1. Consolidar** (4 de 14 hechas): el linter (M09), AGENTS.md al día (M20), el almacenamiento persistente
  (M49) y «Borrar todos mis datos» (M50). En curso: las fallas de WebKit (M11).
- **2. Estructura** (2 de 8): `main.ts` separado en módulos (M17) y la máquina de estados de la
  sincronización (M18). Con M17 hecha, se puede encarar la prueba generativa de la sincronización en
  Node (M01).
- **3. Producto** (4 de 17): menos sentencias opacas y el motivo de cada una (M04, M05), el destello del
  bloque que cambió (M06) y el lienzo con teclado (M43). En curso: tablets (M44).
- **4. Docente y banco** (0 de 5): la vista docente del progreso (M42) está bloqueada.
- **5. Largo plazo** (0 de 6).
- **6. Calidad de vida** (21 de 50): los grupos del editor de texto (M51–M60) y del editor de bloques
  (M61–M70), y las preferencias en un diálogo (M99). Sigue el tamaño de letra único y el modo proyector
  (M98), que suma el tamaño a ese diálogo.

Lo que ve el alumno o el docente está en `CHANGELOG.md`, sección «Sin publicar».

## Features para R3
- Colaboración en tiempo real
- Grabadora de actividad
- Imports entre los archivos de un proyecto (módulos propios): escribir todos los archivos en el sistema de archivos de Pyodide antes de ejecutar, y que el depurador y los tracebacks distingan de qué archivo es cada línea.

## Features para R4 
- Creación e integración de un backend de entregas de ejercicio.
- Calificación de entregas automatica