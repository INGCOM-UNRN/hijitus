# Contar vocales

palabra = input("Escribí una frase: ")
conteo = {}
for c in palabra.lower():
    if c in "aeiou":
        conteo[c] = conteo.get(c, 0) + 1
for vocal in sorted(conteo):
    print(f"{vocal}: {conteo[vocal]}")
