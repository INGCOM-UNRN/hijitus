compras = []
item = input("Producto (vacío para terminar): ")
while item != "":
    compras.append(item)
    item = input("Producto (vacío para terminar): ")
print("Compraste", len(compras), "productos:")
for i, producto in enumerate(compras):
    print(i + 1, producto)
