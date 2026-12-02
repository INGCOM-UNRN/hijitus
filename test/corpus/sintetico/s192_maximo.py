valores = [-5, 56, 41, 74, 38, 20, 77, 55]


def posicion_del_maximo(valores):
    """Índice del mayor elemento."""
    pos = 0
    for i in range(1, len(valores)):
        if valores[i] > valores[pos]:
            pos = i
    return pos


p = posicion_del_maximo(valores)
print("El máximo es", valores[p], "y está en la posición", p)
