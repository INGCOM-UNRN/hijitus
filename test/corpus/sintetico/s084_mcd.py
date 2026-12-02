def mcd(a, b):
    """Algoritmo de Euclides."""
    while b != 0:
        a, b = b, a % b
    return a


x = int(input("Primer número: "))
y = int(input("Segundo número: "))
print(f"MCD: {mcd(x, y)}")
