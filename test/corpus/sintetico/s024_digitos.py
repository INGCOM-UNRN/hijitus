"""Dígitos de un número."""

def main():
    n = int(input('Número entero positivo: '))
    original = n
    suma = 0
    while n > 0:
        suma += n % 10
        n //= 10
    print(f'La suma de los dígitos de {original} es {suma}')


if __name__ == '__main__':
    main()
