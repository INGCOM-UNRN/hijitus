"""Invertir una cadena."""
texto = input("Texto: ")
invertida = ""
for i in range(len(texto) - 1, -1, -1):
    invertida += texto[i]
print("Al revés: " + invertida)
palabras = texto.split()
palabras.reverse()
print(" ".join(palabras))
