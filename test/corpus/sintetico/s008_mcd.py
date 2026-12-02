# Ejercicio 8: Máximo común divisor

def mcd(a, b):
    while b != 0:
        a, b = b, a % b
    return a


x = 26
y = 28
print("MCD: {}".format(mcd(x, y)))
