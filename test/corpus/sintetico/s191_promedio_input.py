# Práctica 3 - promedio de números ingresados
# Programación I
# se lee hasta que se ingrese -1
resultado = 0
cont = 0
n = int(input('Número (-1 para terminar): '))
while n != -1:
    resultado = resultado + n
    cont = cont + 1
    n = int(input('Número (-1 para terminar): '))
if cont == 0:
    print('No hay números.')
else:
    print('El promedio es {}'.format(resultado / cont))
