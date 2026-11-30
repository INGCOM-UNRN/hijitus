import random

# Tira un dado hasta que salga 6
tiros = 0
valor = 0
while valor != 6:
    valor = random.randint(1, 6)
    tiros += 1
print("Salió 6 en", tiros, "tiros")
