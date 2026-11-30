import random

secreto = random.randint(1, 100)
intentos = 0
acerto = False
while not acerto:
    n = int(input("Adiviná: "))
    intentos += 1
    if n < secreto:
        print("Más alto")
    elif n > secreto:
        print("Más bajo")
    else:
        acerto = True
print("¡Bien! En", intentos, "intentos")
