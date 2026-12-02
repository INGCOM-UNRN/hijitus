# Mezcla con construcciones fuera del subconjunto
import math as m

from random import choice
print(m.floor(2.5), choice([1]))

nombres = ['b', 'a']
nombres.sort()
print(', '.join(nombres))

doble = lambda n: n * 2
print(doble(21))

numeros = [31, 51, 62, 21, 69, 33]
total = 0
for n in numeros:
    total += n
print(total)
