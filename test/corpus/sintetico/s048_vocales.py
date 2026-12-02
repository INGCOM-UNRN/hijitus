# Ejercicio 48: Contar vocales

texto = input("Escribí una frase: ")
conteo = {}
for letra in texto.lower():
    if letra in "aeiou":
        conteo[letra] = conteo.get(letra, 0) + 1
for vocal in sorted(conteo):
    print(vocal, ":", conteo[vocal])
