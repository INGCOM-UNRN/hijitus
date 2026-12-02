# Suma de los elementos de una lista

edades = [36, 20, 31, 13, 15, 46, 38, 15]
acum = 0
i = 0
while i < len(edades):
    acum = acum + edades[i]
    i = i + 1

# [borrador] ___ + 1
print('La suma es ' + str(acum))
