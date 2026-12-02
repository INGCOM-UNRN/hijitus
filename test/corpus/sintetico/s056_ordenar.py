# Ejercicio 56: Ordenamiento

def burbujeo(precios):
    n = len(precios)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if precios[j] > precios[j + 1]:
                precios[j], precios[j + 1] = precios[j + 1], precios[j]

def main():
    datos = [6, 52, 36, 4, 32, 84, 84, 99, 29, 68, 14, 50]
    print(f'Antes: {datos}')
    burbujeo(datos)
    print(f'Después: {datos}')

if __name__ == '__main__':
    main()
