def buscar(lista, x):
    """Búsqueda binaria en una lista ordenada."""
    izq = 0
    der = len(lista) - 1
    while izq <= der:
        medio = (izq + der) // 2
        if lista[medio] == x:
            return medio
        elif lista[medio] < x:
            izq = medio + 1
        else:
            der = medio - 1
    return -1


lista = sorted([98, 71, 50, 5, 8, 50, 84, 25, 60, 58])
buscado = int(input('Número a buscar: '))
pos = buscar(lista, buscado)
if pos == -1:
    print('No está')
else:
    print('Está en la posición', pos)
