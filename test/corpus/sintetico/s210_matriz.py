matriz = [[5, 7, 2, 0], [5, 9, 6, 3], [1, 5, 8, 7]]
for fila in matriz:
    suma = 0
    for x in fila:
        suma += x
    print(f"Suma de la fila: {suma}")
