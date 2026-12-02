# Ejercicio 58: Matrices

matriz = [
    [6, 5, 6, 7],
    [6, 9, 7, 2],
    [6, 9, 7, 1],
    [6, 6, 8, 7],
]
for fila in matriz:
    suma = 0
    for x in fila:
        suma += x
    print(f"Suma de la fila: {suma}")
