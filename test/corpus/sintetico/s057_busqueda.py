# Búsqueda en una lista

def buscar(lista, x):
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
    lista = sorted([6, 14, 41, 75, 63, 53, 95, 73, 57, 27])
    buscado = int(input("Número a buscar: "))
    pos = buscar(lista, buscado)
    if pos == -1:
        print("No está")
    else:
        print(f"Está en la posición {pos}")
# [borrador] input()

if __name__ == "__main__":
    main()
