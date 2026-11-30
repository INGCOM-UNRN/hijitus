def busca(matriz, objetivo):
    for i in range(len(matriz)):
        fila = matriz[i]
        for j in range(len(fila)):
            if fila[j] == objetivo:
                return i, j
            elif fila[j] > objetivo:
                break
            else:
                continue
    return None


m = [[1, 2], [3, 4]]
print(busca(m, 3))
contador = 0
while True:
    contador = contador + 1
    if contador >= 5:
        break
