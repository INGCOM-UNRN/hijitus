precios = [21, 24, 51, -8, 31, 23, 53, 14]

def posicion_del_maximo(precios):
    pos = 0
    for i in range(1, len(precios)):
        if precios[i] > precios[pos]:
            pos = i
    return pos

p = posicion_del_maximo(precios)
print("El máximo es", precios[p], "y está en la posición", p)
