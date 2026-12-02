# Mezcla con construcciones fuera del subconjunto
pares = [x for x in range(20) if x % 2 == 0]

primero, *resto = [1, 2, 3, 4]
print(primero, resto)

edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)

numeros = [30, 49, 5, 53, 7, 57]
total = 0
for n in numeros:
    total += n
print(total)
