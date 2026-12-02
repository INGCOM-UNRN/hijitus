# Ejercicio 152: Suma de los elementos de una lista
numeros = [86, 72, 23, 46]
acum = 0
for i in range(len(numeros)):
    acum += numeros[i]

print(f"La suma es {acum}")
promedio = acum / len(numeros)
print(f"El promedio es {round(promedio, 2)}")
