import os
import math

cuadrados = [x * x for x in range(10)]
try:
    valor = int(input())
except ValueError:
    valor = 0
    print("no es un número")


class Punto:
    def __init__(self, x, y):
        self.x = x
        self.y = y


def saludo(nombre="mundo"):
    return "hola " + nombre


texto = """una
  línea
sin sangría"""
par = lambda n: n % 2 == 0
r = 1 if valor > 0 else -1
print(*cuadrados, sep=", ")
print(math.pi, os.sep)
