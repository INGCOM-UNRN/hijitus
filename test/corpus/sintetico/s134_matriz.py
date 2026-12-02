matriz = [[6, 4], [4, 1]]
for fila in matriz:
    suma = 0
    for x in fila:
        suma = suma + x
    print("Suma de la fila: {}".format(suma))
