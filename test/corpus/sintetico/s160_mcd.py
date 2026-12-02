def mcd(a, b):
    while b > 0:
        resto = a % b
        a = b
        b = resto
    return a

x = 172
y = 75
print("MCD: " + str(mcd(x, y)))
print("MCM: " + str(x * y // mcd(x, y)))
