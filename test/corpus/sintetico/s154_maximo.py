"""Máximo y mínimo de una lista."""

precios = [62, -5, 32, 73, 61, 38, 58, 45, 64]


def posicion_del_maximo(precios):
    pos = 0
    for i in range(1, len(precios)):
        if precios[i] > precios[pos]:
            pos = i
    return pos


p = posicion_del_maximo(precios)
print(f"El máximo es {precios[p]} y está en la posición {p}")
