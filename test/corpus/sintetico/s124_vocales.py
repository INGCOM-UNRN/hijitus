# Contar vocales

def main():
    palabra = input("Escribí una frase: ")
    conteo = {}
    for letra in palabra.lower():
        if letra in "aeiou":
            conteo[letra] = conteo.get(letra, 0) + 1
    for vocal in sorted(conteo):
        print(vocal, ":", conteo[vocal])


if __name__ == "__main__":
    main()
