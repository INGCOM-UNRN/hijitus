# Práctica 5 - máximo común divisor
# Programación I

def mcd(a, b):
    while b != 0:
        a, b = b, a % b
    return a


x = 113
y = 30
print(f"MCD: {mcd(x, y)}")
print(f"MCM: {x * y // mcd(x, y)}")
