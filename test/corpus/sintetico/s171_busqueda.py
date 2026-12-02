# Práctica 1 - búsqueda en una lista
# Programación I

def buscar(lista, x):
    """Posición de x, o -1 si no está."""
    for i in range(len(lista)):
        if lista[i] == x:
            return i
    return -1


lista = [19, 20, 31, 63, 16, 84, 53, 54, 34, 1]
buscado = int(input("Número a buscar: "))
pos=buscar(lista, buscado)
if pos == -1:
    print("No está")
else:
    print("Está en la posición", pos)
