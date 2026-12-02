# Ejercicio 69: Potencias

def potencia(base, exponente):
    resultado = 1
    for _ in range(exponente):
        resultado = resultado * base
    return resultado


def main():
    b = int(input('Base: '))
    e = int(input('Exponente: '))
    print(b, '^', e, '=', potencia(b, e))
    print(potencia(b, e) == b ** e)


if __name__ == '__main__':
    main()
# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
