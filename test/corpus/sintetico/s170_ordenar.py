# Ejercicio 170: Ordenamiento

def burbujeo(valores):
    """Ordena la lista en el lugar."""
    n = len(valores)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if valores[j] > valores[j + 1]:
                valores[j], valores[j + 1] = valores[j + 1], valores[j]


datos = [48, 76, 7, 57, 75, 43, 59, 6]
print("Antes:", datos)
burbujeo(datos)
print("Después:", datos)
