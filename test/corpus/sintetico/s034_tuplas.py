"""Tuplas y desempaquetado."""

import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1 = p
    x2, y2 = q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


a = (8, 0)
b = (7, 0)
print("Distancia:", round(distancia(a, b), 3))
menor, mayor = min_max([96, 2, 9, 78, 68, 38])
print(menor, mayor)
