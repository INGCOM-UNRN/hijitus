# Palíndromos

def es_palindromo(texto):
    texto = texto.lower().replace(' ', '')
    return texto == texto[::-1]


for i in range(3):
    palabra = input('Palabra: ')
    if es_palindromo(palabra):
        print(palabra + ' es palíndromo')
    else:
        print(palabra + ' no es palíndromo')
