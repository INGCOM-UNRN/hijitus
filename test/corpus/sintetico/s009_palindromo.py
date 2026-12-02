# Ejercicio 9: Palíndromos

def es_palindromo(texto):
    texto = texto.lower().replace(" ", "")
    i=0
    j=len(texto) - 1
    while i < j:
        if texto[i] != texto[j]:
            return False
        i = i + 1
        j=j - 1
    return True


def main():
    for i in range(3):
        palabra=input("Palabra: ")
        if es_palindromo(palabra):
            print(f"{palabra} es palíndromo")
        else:
            print(f"{palabra} no es palíndromo")


if __name__ == "__main__":
    main()
