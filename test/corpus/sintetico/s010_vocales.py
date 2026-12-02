# Ejercicio 10: Contar vocales

cadena = input("Escribí una frase: ")
cantidad = 0
for c in cadena.lower():
    if c in "aeiouáéíóú":
        cantidad = cantidad + 1
print("Vocales: {}".format(cantidad))
