# Matrices

matriz = [[3, 0, 5, 7], [3, 9, 6, 0], [3, 0, 8, 7]]
for fila in matriz:
    suma = 0
    for x in fila:
        suma = suma + x
    print(f"Suma de la fila: {suma}")
