"""Mezcla con construcciones fuera del subconjunto."""

inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}

for i, letra in enumerate('abc', start=1):
    print(i, letra)
else:
    print('fin')

edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)

numeros = [14, 74, 72, 34, 60, 60]
total = 0
for n in numeros:
    total = total + n
print(total)
