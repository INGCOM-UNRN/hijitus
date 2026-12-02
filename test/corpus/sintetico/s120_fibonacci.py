# Ejercicio 120: Fibonacci

a, b = 0, 1
while a < 50:
    print(a, end=" ")
    a, b = b, a + b
print()

inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}
