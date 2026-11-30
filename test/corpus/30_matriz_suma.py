matriz = [[1, 2, 3], [4, 5, 6]]
total = 0
for fila in matriz:
    for valor in fila:
        total += valor
print("Suma:", total)
filas = len(matriz)
columnas = len(matriz[0])
print(filas, "x", columnas)
