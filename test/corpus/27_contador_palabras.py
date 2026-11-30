frase = input()
conteo = {}
for palabra in frase.split():
    if palabra in conteo:
        conteo[palabra] += 1
    else:
        conteo[palabra] = 1
print(conteo)
