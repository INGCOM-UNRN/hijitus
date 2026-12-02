# Ejercicio 77: Promedio de números ingresados
total = 0
cont = 0
n = int(input("Número (0 para terminar): "))
while n != 0:
    total += n
    cont += 1
    n = int(input("Número (0 para terminar): "))
if cont == 0:
    print("No hay números.")
else:
    print(f"El promedio es {total / cont}")
