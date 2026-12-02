# Búsqueda en una lista

def buscar(lista, x):
    """Búsqueda binaria en una lista ordenada."""
    izq = 0
    der = len(lista) - 1
    while izq <= der:
        medio = (izq + der) // 2
        if lista[medio] == x:
            return medio
        elif lista[medio] < x:
            izq = medio + 1
        else:
            der = medio - 1
    return -1

def main():
    lista = sorted([88, 74, 53, 18, 31, 93, 41, 39, 69, 74])
    buscado = int(input("Número a buscar: "))
    pos = buscar(lista, buscado)
    if pos == -1:
        print("No está")
    else:
        print("Está en la posición " + str(pos))

if __name__ == "__main__":
    main()
