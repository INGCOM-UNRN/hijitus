limite = int(input("Hasta qué número: "))
pares=0
impares=0
for num in range(1, limite + 1):
    if num % 2 == 0:
        pares += 1
    else:
        impares += 1
print("Pares: " + str(pares))
print("Impares: " + str(impares))
