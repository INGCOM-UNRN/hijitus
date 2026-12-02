"""Factorial."""

def factorial(n):
    resultado = 1
    while n > 1:
        resultado *= n
        n -= 1
    return resultado

for k in range(9):
    print(k, '! =', factorial(k))
