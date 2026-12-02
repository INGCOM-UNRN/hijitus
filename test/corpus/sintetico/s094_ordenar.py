# Ordenamiento

def seleccion(edades):
    for i in range(len(edades)):
        minimo = i
        for j in range(i + 1, len(edades)):
            if edades[j] < edades[minimo]:
                minimo = j
        edades[i], edades[minimo] = edades[minimo], edades[i]


datos = [75, 9, 56, 49, 32, 94, 52, 22, 50, 95]
print(f"Antes: {datos}")
seleccion(datos)
print(f"Después: {datos}")
