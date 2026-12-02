def buscar(lista, x):
    izq=0
    der=len(lista) - 1
    while izq <= der:
        medio = (izq + der) // 2
        if lista[medio] == x:
            return medio
        elif lista[medio] < x:
            izq = medio + 1
        else:
            der = medio - 1
    return -1


lista=sorted([99, 41, 46, 83, 48, 17, 98, 67, 16, 33])
buscado=int(input("Número a buscar: "))
pos=buscar(lista, buscado)
if pos == -1:
    print("No está")
else:
    print(f"Está en la posición {pos}")
