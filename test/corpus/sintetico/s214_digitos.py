"""Dígitos de un número."""

n = int(input('Número entero positivo: '))
original = n
suma = 0
while n > 0:
    suma = suma + n % 10
    n = n // 10
print('La suma de los dígitos de', original, 'es', suma)
