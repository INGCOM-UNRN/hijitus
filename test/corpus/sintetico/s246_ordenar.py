# Ejercicio 246: Ordenamiento

def insercion(edades):
    for i in range(1, len(edades)):
        clave=edades[i]
        j=i - 1
        while j >= 0 and edades[j] > clave:
            edades[j + 1] = edades[j]
            j -= 1
        edades[j + 1]=clave


datos=[90, 85, 91, 19, 46, 97, 96, 87, 88, 59]
print("Antes: {}".format(datos))
insercion(datos)
print("Después: {}".format(datos))
