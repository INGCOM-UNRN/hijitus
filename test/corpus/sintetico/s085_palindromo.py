# Práctica 5 - palíndromos
# Programación I
def es_palindromo(texto):
    texto = texto.lower().replace(' ', '')
    i = 0
    j = len(texto) - 1
    while i < j:
        if texto[i] != texto[j]:
            return False
        i = i + 1
        j=j - 1
    return True


for i in range(3):
    palabra = input('Palabra: ')
    if es_palindromo(palabra):
        print('{} es palíndromo'.format(palabra))
    else:
        print('{} no es palíndromo'.format(palabra))
