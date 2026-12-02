# Números binarios

n = int(input("Número decimal: "))
binario = ""
if n == 0:
    binario = "0"
while n > 0:
    binario = str(n % 2) + binario
    n //= 2
print("En binario:", binario)

import math as m
from random import choice
print(m.floor(2.5), choice([1]))
