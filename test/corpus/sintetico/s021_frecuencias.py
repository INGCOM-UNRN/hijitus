# Práctica 4 - frecuencia de palabras
# Programación I

texto = "el perro y el gato y el loro"
# [borrador] ___ + 1
frec = {}
for p in texto.split():
    frec[p] = frec.get(p, 0) + 1
for palabra, n in frec.items():
    print(f"{palabra}: {n}")
