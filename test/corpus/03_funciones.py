import math


def hipotenusa(a, b):
    """Calcula la hipotenusa de un triángulo rectángulo."""
    return math.sqrt(a ** 2 + b ** 2)


def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)


def min_max(lista):
    return min(lista), max(lista)


menor, mayor = min_max([3, 1, 4, 1, 5])
print(hipotenusa(3, 4), factorial(5), menor, mayor)
