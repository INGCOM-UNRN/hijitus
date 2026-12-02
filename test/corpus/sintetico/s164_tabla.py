# Ejercicio 164: Tabla de multiplicar

n = int(input('¿Qué tabla? '))
for i in range(1, 11):
    print('{} x {} = {}'.format(n, i, n * i))
