# Opacos por motivo

Generado por `OPACOS_DIR=<clon de enunciados-python> npm run opacos` (`test/opacos.test.ts`). No se edita a mano.

Fuentes: corpus escrito a mano (56 programas) y banco de ejercicios en `a385a89` (136 programas).

| Fuente | Sentencias | Con alguna parte opaca |
| :- | -: | -: |
| Corpus | 533 | 17 (3.2 %) |
| Banco | 578 | 3 (0.5 %) |

El corpus tiene opacos a propósito (prueba el round-trip de lo que no tiene bloque); el banco
muestra lo que escriben los ejercicios reales, y ordena el ranking.

| Motivo | Banco | Corpus | Ejemplo |
| :- | -: | -: | :- |
| sentencia: tiene un error de sintaxis | 3 | 0 | `if numero = 10:` |
| expresión: `lambda` no tiene bloque | 0 | 1 | `lambda n: n % 2 == 0` |
| expresión: el argumento `veces=` no tiene bloque en `saludar()` | 0 | 1 | `saludar("Luis", "Chau", veces=2)` |
| expresión: el atributo `.sep` no tiene bloque (solo los de `math`, `random`, `lienzo`, `turtle`) | 0 | 1 | `os.sep` |
| expresión: el slice con paso (`a[::2]`) no tiene bloque | 0 | 1 | `palabra[::-1]` |
| expresión: este f-string no tiene bloque: los campos van sin formato (`:.2f`), conversión (`!r`) ni `=` | 0 | 1 | `f"{nombre!r} {notas[0]:>4}"` |
| expresión: llamar a `(lambda: 0)` no tiene bloque: solo funciones por su nombre | 0 | 1 | `(lambda: 0)()` |
| expresión: los argumentos con `*` no tienen bloque | 0 | 1 | `print(*cuadrados, sep=", ")` |
| expresión: una tupla solo tiene bloque como valor de una asignación o de un `return` | 0 | 1 | `(i, n)` |
| expresión: varias excepciones en un `except` no tienen bloque | 0 | 1 | `(TypeError, OverflowError)` |
| sentencia: `class` no tiene bloque | 0 | 1 | `class Punto:` |
| sentencia: `except*` no tiene bloque | 0 | 1 | `try:` |
| sentencia: `from … import` no tiene bloque | 0 | 1 | `from turtle import Turtle` |
| sentencia: `raise` no tiene bloque | 0 | 1 | `raise` |
| sentencia: `with` no tiene bloque | 0 | 1 | `with open("x") as f:` |
| sentencia: la asignación encadenada (`a = b = …`) no tiene bloque | 0 | 1 | `x = y = z = w = 1` |
| sentencia: solo `import math`, `random`, `lienzo`, `turtle` tienen bloque, de a un módulo | 0 | 1 | `import os` |
| sentencia: solo tienen bloque los destinos que son nombres (`a, b = …`) | 0 | 1 | `lista[j], lista[j + 1] = lista[j + 1], lista[j]` |
