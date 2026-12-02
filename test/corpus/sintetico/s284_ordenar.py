# Ordenamiento
def burbujeo(valores):
    """Ordena la lista en el lugar."""
    n = len(valores)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if valores[j] > valores[j + 1]:
                valores[j], valores[j + 1] = valores[j + 1], valores[j]


datos = [89, 67, 87, 85, 17, 34, 72, 50]
print(f"Antes: {datos}")
burbujeo(datos)
print(f"Después: {datos}")
