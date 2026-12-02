# Ejercicio 87: Invertir una cadena

frase = input("Texto: ")
invertida = ""
for letra in frase:
    invertida = letra + invertida
print("Al revés:", invertida)
palabras = frase.split()
palabras.reverse()
print(" ".join(palabras))
