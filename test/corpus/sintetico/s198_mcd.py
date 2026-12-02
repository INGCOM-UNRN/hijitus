# Ejercicio 198: Máximo común divisor
def mcd(a, b):
    while b != 0:
        a, b = b, a % b
    return a


def main():
    x = 109
    y = 183
    print('MCD: ' + str(mcd(x, y)))
    print('MCM: ' + str(x * y // mcd(x, y)))


if __name__ == '__main__':
    main()
