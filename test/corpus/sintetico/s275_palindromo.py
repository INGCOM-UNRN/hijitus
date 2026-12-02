# Palíndromos

def es_palindromo(texto):
    texto = texto.lower().replace(" ", "")
    i = 0
    j = len(texto) - 1
    while i < j:
        if texto[i] != texto[j]:
            return False
        i = i + 1
        j = j - 1
    return True


def main():
    palabras = ["casa", "neuquén", "radar", "Python"]
    for p in palabras:
        print(p, es_palindromo(p))


if __name__ == "__main__":
    main()
