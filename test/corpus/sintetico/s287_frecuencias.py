# Frecuencia de palabras
texto = "uno dos tres dos uno uno"
frec = {}
for p in texto.split():
    frec[p] = frec.get(p, 0) + 1
mas_comun = None
for palabra in frec:
    if mas_comun is None or frec[palabra] > frec[mas_comun]:
        mas_comun = palabra
print("La más repetida es", mas_comun)
