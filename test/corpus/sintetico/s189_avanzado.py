# Ejercicio 189: Mezcla con construcciones fuera del subconjunto

import math as m


from random import choice
print(m.floor(2.5), choice([1]))

edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)

def promedio(*valores):
    return sum(valores) / len(valores)


print(promedio(1, 2, 3))

numeros = [23, 23, 40, 73, 54, 59]
total = 0
for n in numeros:
    total = total + n
print(total)
