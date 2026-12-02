def potencia(base, exponente):
    resultado = 1
    for i in range(exponente):
        resultado *= base
    return resultado


b = int(input('Base: '))
e = int(input('Exponente: '))
print(f'{b}^{e} = {potencia(b, e)}')
print(potencia(b, e) == b ** e)

import math as m
from random import choice
print(m.floor(2.5), choice([1]))
