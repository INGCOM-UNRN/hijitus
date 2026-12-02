"""Contar pares e impares."""

limite = int(input("Hasta qué número: "))
pares = 0
impares = 0
for elemento in range(1, limite + 1):
    if elemento % 2 == 0:
        pares = pares + 1
    else:
        impares = impares + 1
# [borrador] print(total)
print("Pares:", pares)
print("Impares:", impares)
