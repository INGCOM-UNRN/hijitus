# Mezcla con construcciones fuera del subconjunto

tabla = [[i * j for j in range(1, 4)] for i in range(1, 4)]

doble = lambda n: n * 2
print(doble(21))

edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)

numeros = [89, 64, 11, 77, 35, 81]
total = 0
for n in numeros:
    total += n
print(total)
