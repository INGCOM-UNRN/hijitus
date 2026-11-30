edades = {"ana": 20, "luis": 31}
edades["eva"] = 25
for nombre, edad in edades.items():
    print(nombre, edad, sep=": ", end="\n")
for i, x in enumerate([10, 20, 30]):
    print(i, x)
lista = [1, 2, 3]
lista.insert(0, 99)
ultimo = lista.pop()
lista[0] += 1
print(lista[1:], lista[:2], lista[:], "ana" in edades, 4 not in lista)
claves = list(edades.keys())
a, b = 1, 2
a, b = b, a
