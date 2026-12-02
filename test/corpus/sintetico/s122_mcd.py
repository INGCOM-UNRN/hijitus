def mcd(a, b):
    while b != 0:
        a, b = b, a % b
    return a

x = int(input("Primer número: "))
y = int(input("Segundo número: "))
print("MCD:", mcd(x, y))

nombres = ['b', 'a']
nombres.sort()
print(', '.join(nombres))
