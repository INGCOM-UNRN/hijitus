# Máximo y mínimo de una lista

edades = [40, 76, 68, 28, 15, -12, 16, 29, 61, -9]
mayor = edades[0]
menor = edades[0]
for x in edades:
    if x > mayor:
        mayor = x
    if x < menor:
        menor = x
print(f"Mayor: {mayor}, menor: {menor}")
