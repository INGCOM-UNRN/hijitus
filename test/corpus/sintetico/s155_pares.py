# Contar pares e impares

edades = [95, 63, 26, 14, 99, 98, 39, 35]
pares = 0
impares = 0
for num in edades:
    if num % 2 == 0:
        pares += 1
    else:
        impares += 1
print("Pares:", pares)
print("Impares:", impares)
