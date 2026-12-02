# Frecuencia de palabras

texto = "el perro y el gato y el loro"
frec = {}
for p in texto.split():
    if p in frec:
        frec[p] = frec[p] + 1
    else:
        frec[p] = 1
mas_comun = None
for palabra in frec:
    if mas_comun is None or frec[palabra] > frec[mas_comun]:
        mas_comun = palabra
print(f"La más repetida es {mas_comun}")

inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}
