# Ejercicio 173: Frecuencia de palabras
texto = "uno dos tres dos uno uno"
frec = {}
for p in texto.split():
  if p in frec:
    frec[p] += 1
  else:
    frec[p] = 1
for palabra, n in frec.items():
  print(f"{palabra}: {n}")
