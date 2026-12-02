import random

tiradas = 100
caras = [0] * 6
# [borrador] ___ + 1
for _ in range(tiradas):
    cara = random.randint(1, 6)
    caras[cara - 1] = caras[cara - 1] + 1
for i in range(6):
    print(f"Cara {i + 1}: {caras[i]} veces")
