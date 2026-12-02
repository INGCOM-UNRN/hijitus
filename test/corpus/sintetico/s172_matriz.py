# Práctica 2 - matrices
# Programación I
def main():
    matriz = [[6, 7, 7], [9, 1, 9], [2, 3, 6], [7, 4, 1]]
    for fila in matriz:
        suma = 0
        for x in fila:
            suma += x
        print(f"Suma de la fila: {suma}")

if __name__ == "__main__":
    main()
