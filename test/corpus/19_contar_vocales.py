texto = input("Texto: ")
vocales = 0
for letra in texto:
    if letra in "aeiouáéíóúAEIOU":
        vocales += 1
print("Vocales:", vocales)
