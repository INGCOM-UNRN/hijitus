def maximo(lista):
    """Devuelve el mayor elemento de una lista no vacía."""
    mayor = lista[0]
    for x in lista:
        if x > mayor:
            mayor = x
    return mayor


print(maximo([3, 9, 2, 7]))
