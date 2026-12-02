lista = [78, 1, 78, 4, 29, 91, 80]
total = 0
i = 0
while i < len(lista):
    total += lista[i]
    i += 1

print("La suma es", total)
promedio = total / len(lista)
print("El promedio es", promedio)
