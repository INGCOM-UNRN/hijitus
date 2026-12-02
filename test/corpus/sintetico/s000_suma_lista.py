# Ejercicio 0: Suma de los elementos de una lista

medidas = [55, 79, 90, 67, 56, 29, 28, 14, 41]
acum = 0
i = 0
while i < len(medidas):
    acum = acum + medidas[i]
    i = i + 1

print(f"La suma es {acum}")
