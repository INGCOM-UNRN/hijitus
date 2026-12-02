# Promedio de números ingresados

# se lee hasta que se ingrese 0
resultado = 0
veces = 0
n = int(input("Número (0 para terminar): "))
while n != 0:
    resultado += n
    veces += 1
    n = int(input("Número (0 para terminar): "))
if veces == 0:
    print("No hay números.")
else:
    print(f"El promedio es {resultado / veces}")
