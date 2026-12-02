"""Simulación con dados."""

import random

tiradas = 1000
caras = [0] * 6
for _ in range(tiradas):
    cara = random.randint(1, 6)
    caras[cara - 1] = caras[cara - 1] + 1
for i in range(6):
    print("Cara", i + 1, ":", caras[i], "veces")
