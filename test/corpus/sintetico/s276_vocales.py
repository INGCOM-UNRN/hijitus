# Práctica 7 - contar vocales
# Programación I

frase = input("Escribí una frase: ")
conteo = {}
for letra in frase.lower():
    if letra in "aeiou":
        conteo[letra] = conteo.get(letra, 0) + 1
for vocal in sorted(conteo):
    print(vocal + ": " + str(conteo[vocal]))
