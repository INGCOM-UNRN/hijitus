# Práctica 2 - ordenamiento
# Programación I

def burbujeo(lista):
    """Ordena la lista en el lugar."""
    n = len(lista)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if lista[j] > lista[j + 1]:
                lista[j], lista[j + 1] = lista[j + 1], lista[j]

datos = [18, 63, 74, 60, 62, 29, 66, 73, 2]
print('Antes: ' + str(datos))
burbujeo(datos)
print('Después: ' + str(datos))
