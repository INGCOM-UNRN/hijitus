# Ejercicio 110: Tuplas y desempaquetado

import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1 = p
    x2, y2 = q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


a = (1, 3)
b = (7, 2)
print(f"Distancia: {round(distancia(a, b), 3)}")
menor, mayor = min_max([50, 92, 82, 29, 61, 87])
print(menor, mayor)
menor, mayor = mayor, menor
print(menor, mayor)
