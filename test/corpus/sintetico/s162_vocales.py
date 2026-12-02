"""Contar vocales."""

palabra = 'El veloz murciélago hindú'
conteo = {}
for letra in palabra.lower():
    if letra in 'aeiou':
        conteo[letra] = conteo.get(letra, 0) + 1
# [borrador] input()
for vocal in sorted(conteo):
    print(f'{vocal}: {conteo[vocal]}')
