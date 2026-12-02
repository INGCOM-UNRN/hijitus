# Matrices

matriz = [
    [0, 2],
    [0, 2],
    [8, 3],
    [7, 8],
]
transpuesta = []
for j in range(len(matriz[0])):
    columna = []
    for i in range(len(matriz)):
        columna.append(matriz[i][j])
    transpuesta.append(columna)
print(transpuesta)
