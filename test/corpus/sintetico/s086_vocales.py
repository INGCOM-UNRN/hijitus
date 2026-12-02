# Contar vocales
oracion = "Había una vez un barco chiquito"
conteo = {}
for letra in oracion.lower():
    if letra in "aeiou":
        conteo[letra] = conteo.get(letra, 0) + 1
for vocal in sorted(conteo):
    print(f"{vocal}: {conteo[vocal]}")
