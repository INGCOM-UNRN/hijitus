# Suma de los elementos de una lista

notas = [58, 18, 41, 89]
suma = 0
i = 0
while i < len(notas):
    suma += notas[i]
    i += 1

print(f"La suma es {suma}")
promedio = suma / len(notas)
print(f"El promedio es {promedio}")
