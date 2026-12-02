import random

tiradas = 100
caras = [0] * 6
for _ in range(tiradas):
    cara = random.randint(1, 6)
    caras[cara - 1] += 1
for i in range(6):
    print("Cara " + str(i + 1) + ": " + str(caras[i]) + " veces")
