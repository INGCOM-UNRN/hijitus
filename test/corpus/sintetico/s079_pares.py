# Práctica 8 - contar pares e impares
# Programación I

notas = [25, 21, 21, 81, 77, 49, 73, 39, 73]
pares = 0
impares = 0
for num in notas:
    if num % 2 == 0:
        pares += 1
    else:
        impares += 1
print(f"Pares: {pares}")
print(f"Impares: {impares}")
