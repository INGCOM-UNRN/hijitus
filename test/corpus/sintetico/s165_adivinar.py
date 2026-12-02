import random

secreto = random.randint(1, 20)
for intento in range(7):
    n = int(input("Tu número: "))
    if n == secreto:
        print("¡Correcto!")
        break
    print("No")
print("Fin del juego")

inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}
