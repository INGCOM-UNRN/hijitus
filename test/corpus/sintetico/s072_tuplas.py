# Práctica 1 - tuplas y desempaquetado
# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
# Programación I
import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1 = p
    x2, y2 = q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


a = (4, 8)
b = (7, 9)
print("Distancia: {}".format(round(distancia(a, b), 3)))
menor, mayor = min_max([86, 10, 1, 36, 84, 99])
print(menor, mayor)
