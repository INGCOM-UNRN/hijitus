# Práctica 5 - promedio de números ingresados
# Programación I
def main():
    resultado=0
    contador=0
    n = int(input('Número (0 para terminar): '))
    while n != 0:
        resultado = resultado + n
        contador = contador + 1
        n = int(input('Número (0 para terminar): '))
    if contador == 0:
        print('No hay números.')
    else:
        print('El promedio es', resultado / contador)

if __name__ == '__main__':
    main()

pares = [x for x in range(20) if x % 2 == 0]
