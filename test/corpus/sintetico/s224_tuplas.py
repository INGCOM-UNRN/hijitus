# Ejercicio 224: Tuplas y desempaquetado
import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1 = p
    x2, y2 = q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


def main():
    a = (4, 2)
    b = (0, 7)
    print('Distancia:', round(distancia(a, b), 3))
    menor, mayor = min_max([51, 5, 9, 43, 68, 88])
    print(menor, mayor)


if __name__ == '__main__':
    main()
