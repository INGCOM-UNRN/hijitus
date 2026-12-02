frase = input("Texto: ")
invertida = ""
for i in range(len(frase) - 1, -1, -1):
    invertida += frase[i]
print("Al revés:", invertida)
