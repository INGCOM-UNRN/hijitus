def buscar(lista, x):
    lo = 0
    hi = len(lista) - 1
    while lo <= hi:
        medio = (lo + hi) // 2
        if lista[medio] == x:
            return medio
        elif lista[medio] < x:
            lo = medio + 1
        else:
            hi = medio - 1
    return -1


print(buscar([1, 3, 5, 7, 9], 7))
