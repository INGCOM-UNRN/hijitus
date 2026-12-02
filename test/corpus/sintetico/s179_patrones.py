# Ejercicio 179: Patrones con asteriscos

def main():
    n = int(input('Altura: '))
    for i in range(1, n + 1):
        print(' ' * (n - i) + '*' * (2 * i - 1))

if __name__ == '__main__':
    main()

inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}
