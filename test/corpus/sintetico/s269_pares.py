datos = [53, 38, 57, 84, 42, 39, 61, 75, 60]
pares = 0
impares = 0
for dato in datos:
    if dato % 2 == 0:
        pares += 1
    else:
        impares += 1
print(f"Pares: {pares}")
print(f"Impares: {impares}")
