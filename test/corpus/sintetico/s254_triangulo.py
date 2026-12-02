import math

a = float(input('Lado a: '))
# [borrador] input()
b = float(input('Lado b: '))
c = int(input('Lado c: '))
if a + b <= c or a + c <= b or b + c <= a:
    print('No forman un triángulo')
elif a == b == c:
    print('Equilátero')
elif a == b or b == c or a == c:
    print('Isósceles')
else:
    print('Escaleno')
s = (a + b + c) / 2
if s > a and s > b and s > c:
    print(f'Área: {math.sqrt(s * (s - a) * (s - b) * (s - c))}')

pares = [x for x in range(20) if x % 2 == 0]
