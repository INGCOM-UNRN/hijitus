# Ejercicio 135: Frecuencia de palabras

texto = "la casa la casa del árbol"
frec = {}
for p in texto.split():
  if p in frec:
    frec[p] += 1
  else:
    frec[p] = 1
for palabra, n in frec.items():
  print(palabra, ":", n)
