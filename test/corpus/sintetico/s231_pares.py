# Práctica 7 - contar pares e impares
# Programación I

nums = [75, 85, 45, 1, 37, 75, 88, 41, 25]
pares=0
impares = 0
for elemento in nums:
    if elemento % 2 == 0:
        pares += 1
    else:
        impares += 1
print(f"Pares: {pares}")
print(f"Impares: {impares}")
