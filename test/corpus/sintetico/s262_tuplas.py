# Tuplas y desempaquetado
import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1 = p
    x2, y2 = q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


a = (5, 3)
b = (1, 3)
print(f"Distancia: {round(distancia(a, b), 3)}")
menor, mayor = min_max([21, 39, 35, 37, 89, 12])
print(menor, mayor)
menor, mayor = mayor, menor
print(menor, mayor)
