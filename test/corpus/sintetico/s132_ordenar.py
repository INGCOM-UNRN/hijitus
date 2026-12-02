"""Ordenamiento."""

def burbujeo(notas):
    """Ordena la lista en el lugar."""
    n = len(notas)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if notas[j] > notas[j + 1]:
                notas[j], notas[j + 1] = notas[j + 1], notas[j]


datos = [43, 6, 69, 46, 31, 52, 59, 46]
print("Antes:", datos)
burbujeo(datos)
print("Después:", datos)

doble = lambda n: n * 2
print(doble(21))
