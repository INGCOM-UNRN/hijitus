# Ejercicio 65: Patrones con asteriscos
n = int(input('Altura: '))
for i in range(1, n + 1):
    print(' ' * (n - i) + '*' * (2 * i - 1))
