# Contar pares e impares

limite = int(input("Hasta qué número: "))
pares = 0
impares = 0
for n in range(1, limite + 1):
    if n % 2 == 0:
        pares += 1
    else:
        impares += 1
print(f"Pares: {pares}")
print(f"Impares: {impares}")
