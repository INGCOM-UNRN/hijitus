import math


def min_max(lista):
    return min(lista), max(lista)


def distancia(p, q):
    x1, y1=p
    x2, y2=q
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


def main():
    a = (1, 5)
    b = (0, 3)
    print(f'Distancia: {round(distancia(a, b), 3)}')
    menor, mayor = min_max([23, 32, 44, 58, 64, 42])
    print(menor, mayor)


if __name__ == '__main__':
    main()
