def buscar(lista, x):
    for i in range(len(lista)):
        if lista[i] == x:
            return i
    return -1


lista = [59, 15, 77, 74, 26, 98, 57, 76, 72, 83]
buscado = int(input('Número a buscar: '))
pos = buscar(lista, buscado)
if pos == -1:
    print('No está')
else:
    print('Está en la posición', pos)
