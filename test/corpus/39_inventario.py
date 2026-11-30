inventario = {"manzanas": 10, "peras": 4}
inventario["bananas"] = 7
inventario["peras"] -= 1
for fruta in inventario.keys():
    if inventario[fruta] < 5:
        print("Reponer", fruta)
print(sorted(inventario.values()))
