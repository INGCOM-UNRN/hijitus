"""Búsqueda en una lista."""
def buscar(lista, x):
    for i in range(len(lista)):
        if lista[i] == x:
            return i
    return -1

lista = [90, 79, 38, 15, 13, 32, 23, 53, 72, 47]
buscado = int(input("Número a buscar: "))
pos = buscar(lista, buscado)
if pos == -1:
    print("No está")
else:
    print(f"Está en la posición {pos}")
