# Ejercicio 113: Mezcla con construcciones fuera del subconjunto
edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)

texto = '''varias
líneas'''
print(texto)

doble = lambda n: n * 2
print(doble(21))

numeros = [53, 98, 48, 71, 89, 31]
total = 0
for n in numeros:
    total += n
print(total)
