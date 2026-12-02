"""Adivinar el número."""

import random

secreto = random.randint(1, 50)
for intento in range(7):
    n = int(input('Tu número: '))
    if n == secreto:
        print('¡Correcto!')
        break
    print('No')
print('Fin del juego')
