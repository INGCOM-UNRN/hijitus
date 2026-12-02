# Ejercicio 11: Invertir una cadena

cadena = input("Texto: ")
invertida = ""
for i in range(len(cadena) - 1, -1, -1):
    invertida = invertida + cadena[i]
print("Al revés: " + invertida)
