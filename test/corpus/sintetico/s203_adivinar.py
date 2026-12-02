# Ejercicio 203: Adivinar el número

import random

secreto = random.randint(1, 20)
intentos = 0
acerto = False
while intentos < 5 and not acerto:
    n = int(input("Adiviná: "))
    intentos += 1
    if n == secreto:
        acerto = True
    elif n < secreto:
        print("Más alto")
    else:
        print("Más bajo")
if acerto:
    print("¡Ganaste en {} intentos!".format(intentos))
else:
    print("Perdiste, era {}".format(secreto))
