"""Frecuencia de palabras."""

def main():
    texto = "la casa la casa del árbol"
    frec = {}
    for p in texto.split():
        if p in frec:
            frec[p] = frec[p] + 1
        else:
            frec[p] = 1
    for palabra, n in frec.items():
        print(palabra + ": " + str(n))


if __name__ == "__main__":
    main()
